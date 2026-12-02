import { randomBytes } from 'node:crypto';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { BOOKING_MODEL, type BookingRow } from '../bookings/bookings_customer.service';
import { LIVE_TRACKING_MODEL, type LiveTracking } from '../live-tracking/schemas/live-tracking.schema';
import { EventRouter } from '../notifications/event_router_core.service';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import { TRIP_MODEL, type Trip } from '../trips/schemas/trip.schema';
import { TRIP_SHARE_MODEL, type TripShare } from './schemas/trip-share.schema';
import { routeEndsOf } from '../trips/route_ends';
import { AppConfigService } from '../../config/app-config.service';
import {
  decodeRoadLine,
  STALE_AFTER_SECONDS,
  busStatus,
  isActiveTrip,
  minutesUntil,
  routeProgress,
  type BusStatus,
  type StopView,
} from '../live-tracking/route_progress';
import { RoadRouteService } from '../live-tracking/road_route.service';

export interface CreateTripShareInput {
  tripId: string;
  bookingId?: string;
  sharedWithName: string;
  sharedWithPhone: string;
  relationship?: string;
  message?: string;
}

/** How long a family link works after the bus is due. */
export const SHARE_AFTER_ARRIVAL_MS = 4 * 60 * 60 * 1000;

/**
 * Four hours past the time the bus is now due, delay included. A bus already later than that is
 * still on the road, so a link made then works four hours from now: never one that is born expired.
 */
export function shareEndsAt(trip: { arrivalAt?: Date; delayMinutes?: number }, now: Date): Date {
  if (!trip.arrivalAt) return new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const due = new Date(trip.arrivalAt).getTime() + (trip.delayMinutes ?? 0) * 60_000;
  return new Date(Math.max(due, now.getTime()) + SHARE_AFTER_ARRIVAL_MS);
}

@Injectable()
export class TripSharingCoreService {
  private readonly logger = new Logger(TripSharingCoreService.name);

  constructor(
    @InjectModel(TRIP_SHARE_MODEL) private readonly shares: Model<TripShare>,
    @InjectModel(TRIP_MODEL) private readonly trips: Model<Trip>,
    @InjectModel(LIVE_TRACKING_MODEL) private readonly tracking: Model<LiveTracking>,
    private readonly auditedChanges: AuditedChangeRunner,
    @Optional() private readonly eventRouter?: EventRouter,
    @Optional() @InjectModel(BOOKING_MODEL) private readonly bookings?: Model<BookingRow>,
    @Optional() private readonly rateLimiter?: RateLimiterService,
    @Optional() private readonly config?: AppConfigService,
    @Optional() private readonly roads?: RoadRouteService,
  ) {}

  /** The full web address family members open. */
  private linkFor(token: string): string {
    const site = (this.config?.get('PUBLIC_WEBSITE_URL') ?? 'https://abratravels.in').replace(/\/+$/, '');
    return `${site}/track/share/${token}`;
  }

  async createShare(
    actor: AuthenticatedUserActor,
    input: CreateTripShareInput,
  ): Promise<{ shareId: string; token: string; shareUrl: string; expiresAt: string }> {
    if (!Types.ObjectId.isValid(input.tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    const tripObjectId = new Types.ObjectId(input.tripId);
    const trip = await this.trips.findById(tripObjectId).lean<Trip>().exec();
    if (!trip) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }

    if (this.rateLimiter) {
      const decision = await this.rateLimiter.hit(
        this.rateLimiter.key('shares', 'create', 'customer', actor.userId),
        10,
        60,
      );
      if (!decision.allowed) {
        throw new ApiException('RATE_LIMITED', 'Too many share requests. Please wait a moment.');
      }
    }

    if (this.bookings && actor.userType !== 'STAFF') {
      const bookingQuery: Record<string, unknown> = {
        customerId: new Types.ObjectId(actor.userId),
        tripId: tripObjectId,
        status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED'] },
      };
      if (input.bookingId && Types.ObjectId.isValid(input.bookingId)) {
        bookingQuery._id = new Types.ObjectId(input.bookingId);
      }
      const booking = await this.bookings.findOne(bookingQuery).lean<BookingRow>().exec();
      if (!booking) {
        throw new ApiException('PERMISSION_DENIED', 'You do not have an active booking on this trip to share.');
      }
    }

    const token = randomBytes(16).toString('hex');
    const expiresAt = shareEndsAt(trip, new Date());

    const share = await this.shares.create({
      token,
      tripId: tripObjectId,
      bookingId: input.bookingId && Types.ObjectId.isValid(input.bookingId) ? new Types.ObjectId(input.bookingId) : undefined,
      customerId: new Types.ObjectId(actor.userId),
      sharedWithName: input.sharedWithName.trim(),
      sharedWithPhone: input.sharedWithPhone.trim(),
      relationship: input.relationship?.trim(),
      message: input.message?.trim(),
      expiresAt,
      isRevoked: false,
    });

    const shareUrl = this.linkFor(token);

    if (this.auditedChanges) {
      void this.auditedChanges
        .recordAudit({
          actor,
          action: 'safety.share.created',
          entityType: 'trip_share',
          entityId: share._id,
          operatorId: trip.operatorId,
          before: {},
          after: {
            shareId: share._id.toHexString(),
            tripId: tripObjectId.toHexString(),
            sharedWithName: input.sharedWithName.trim(),
            sharedWithPhone: input.sharedWithPhone.trim(),
          },
        })
        .catch(() => {});
    }

    // Route event for WhatsApp delivery to family
    this.routeDomainEvent('trip.shared', {
      sharedWithName: input.sharedWithName.trim(),
      sharedWithPhone: input.sharedWithPhone.trim(),
      customerName: 'A passenger',
      route: trip.route ?? '',
      trackingUrl: shareUrl,
    });

    return {
      shareId: share._id.toHexString(),
      token,
      shareUrl,
      expiresAt: expiresAt.toISOString(),
    };
  }

  /**
   * Public family tracking view:
   * Returns trip progress and live location while trip runs.
   * Immediately stops when trip ends or link is revoked.
   * Rate limited per IP.
   */
  async getShareByToken(
    token: string,
    clientIp?: string,
  ): Promise<{
    active: boolean;
    route?: { from: string; to: string };
    status?: string;
    busRegistration?: string;
    operatorName?: string;
    latitude?: number;
    longitude?: number;
    speed?: number;
    heading?: number;
    isLive?: boolean;
    busStatus?: BusStatus;
    lastSeenSecondsAgo?: number;
    etaMinutes?: number;
    delayMinutes?: number;
    nextStopName?: string;
    progressPercent?: number;
    stops?: StopView[];
    routePolyline?: string;
    message?: string;
  }> {
    if (clientIp && this.rateLimiter) {
      const decision = await this.rateLimiter.hit(
        this.rateLimiter.key('shares', 'public', 'ip', clientIp),
        60,
        60,
      );
      if (!decision.allowed) {
        throw new ApiException('RATE_LIMITED', 'Too many requests. Please wait a moment.');
      }
    }

    const share = await this.shares.findOne({ token }).lean<TripShare>().exec();
    if (!share || share.isRevoked || new Date() > new Date(share.expiresAt)) {
      return { active: false, message: 'This trip sharing link has expired or was revoked.' };
    }

    const trip = await this.trips.findById(share.tripId).lean<Trip>().exec();
    if (!trip || trip.status === 'ARRIVED' || trip.status === 'CANCELLED') {
      return { active: false, message: 'Trip sharing has ended because the bus has arrived at its destination.' };
    }

    // A position is shown only while the bus is running, never an old one from before
    const track = isActiveTrip(trip.status)
      ? await this.tracking.findOne({ tripId: share.tripId }).lean<LiveTracking>().exec()
      : null;
    const now = new Date();
    const secondsAgo = track ? Math.max(0, Math.round((now.getTime() - new Date(track.recordedAt).getTime()) / 1000)) : undefined;
    const isLive = secondsAgo !== undefined && secondsAgo < STALE_AFTER_SECONDS;
    const delayMinutes = isActiveTrip(trip.status) ? (trip.delayMinutes ?? 0) : 0;
    const straight = routeProgress(trip, track ?? undefined, now);
    // The family sees the same road, and progress along it, as the passenger and the driver
    const routePolyline = await this.roads?.roadLine(straight.stops);
    const road = decodeRoadLine(routePolyline);
    const progress = road.length > 1 ? routeProgress(trip, track ?? undefined, now, road) : straight;

    return {
      active: true,
      route: await routeEndsOf(this.trips.db, trip),
      status: trip.status,
      busRegistration: trip.bus?.registrationNumber ?? 'Bus',
      operatorName: await this.operatorName(trip.operatorId),
      latitude: track?.latitude,
      longitude: track?.longitude,
      speed: isLive ? (track?.speed ?? 0) : 0,
      heading: track?.heading ?? 0,
      isLive,
      busStatus: busStatus(trip.status, secondsAgo),
      lastSeenSecondsAgo: secondsAgo,
      etaMinutes: isActiveTrip(trip.status) ? minutesUntil(trip.arrivalAt, delayMinutes, now) : undefined,
      delayMinutes,
      nextStopName: progress.nextStopName,
      progressPercent: progress.progressPercent,
      stops: progress.stops,
      ...(routePolyline ? { routePolyline } : {}),
    };
  }

  private async operatorName(operatorId?: Types.ObjectId): Promise<string | undefined> {
    if (!operatorId) return undefined;
    try {
      const operator = await this.trips.db
        .collection<{ displayName?: string; companyName?: string }>('operators')
        .findOne({ _id: operatorId }, { projection: { displayName: 1, companyName: 1 } });
      return operator?.displayName || operator?.companyName;
    } catch {
      return undefined;
    }
  }

  async revokeShare(
    shareId: string,
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
  ): Promise<{ success: boolean }> {
    if (!Types.ObjectId.isValid(shareId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Share not found.');
    }
    const id = new Types.ObjectId(shareId);
    const existing = await this.shares.findById(id).lean<TripShare & { _id: Types.ObjectId }>().exec();
    if (!existing) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Share not found.');
    }

    await this.auditedChanges.run<TripShare & { _id: Types.ObjectId }>({
      actor,
      client,
      action: 'safety.share.revoked',
      entityType: 'trip_share',
      before: { isRevoked: existing.isRevoked },
      describe: () => ({ isRevoked: true }),
      apply: async (session) => {
        const doc = await this.shares.findOneAndUpdate(
          { _id: id, isRevoked: false },
          { $set: { isRevoked: true } },
          { new: true, session },
        ).exec();
        if (!doc) {
          throw new ApiException('INVALID_STATE_TRANSITION', 'This share was already revoked or not found.');
        }
        return doc as any;
      },
    });

    return { success: true };
  }

  async listAllShares(): Promise<TripShare[]> {
    return this.shares
      .find({})
      .sort({ createdAt: -1 })
      .lean<TripShare[]>()
      .exec();
  }

  async listCustomerShares(customerId: string): Promise<TripShare[]> {
    if (!Types.ObjectId.isValid(customerId)) return [];
    const shares = await this.shares
      .find({
        customerId: new Types.ObjectId(customerId),
        isRevoked: false,
        expiresAt: { $gt: new Date() },
      })
      .sort({ createdAt: -1 })
      .lean<TripShare[]>()
      .exec();
    return shares.map((share) => ({ ...share, shareUrl: this.linkFor(share.token) }));
  }

  private routeDomainEvent(eventType: string, payload: Record<string, unknown>) {
    if (!this.eventRouter) return;
    try {
      void this.eventRouter.handle({
        eventId: new Types.ObjectId().toHexString(),
        type: eventType,
        occurredAt: new Date(),
        payload,
        aggregateType: 'trip_share',
        aggregateId: (payload.trackingUrl as string) ?? '',
      } as any);
    } catch (err) {
      this.logger.warn(`Failed to dispatch router event ${eventType}: ${String(err)}`);
    }
  }
}
