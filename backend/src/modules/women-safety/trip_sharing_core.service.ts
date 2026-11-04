import { randomBytes } from 'node:crypto';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { EventRouter } from '../notifications/event_router_core.service';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import { TRIP_MODEL, type Trip } from '../trips/schemas/trip.schema';
import { LIVE_TRACKING_MODEL, type LiveTracking } from '../live-tracking/schemas/live-tracking.schema';
import { TRIP_SHARE_MODEL, type TripShare } from './schemas/trip-share.schema';

export interface CreateTripShareInput {
  tripId: string;
  bookingId?: string;
  sharedWithName: string;
  sharedWithPhone: string;
  relationship?: string;
  message?: string;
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
  ) {}

  async createShare(
    actor: AuthenticatedUserActor,
    input: CreateTripShareInput,
  ): Promise<{ shareId: string; token: string; shareUrl: string }> {
    if (!Types.ObjectId.isValid(input.tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    const tripObjectId = new Types.ObjectId(input.tripId);
    const trip = await this.trips.findById(tripObjectId).lean<Trip>().exec();
    if (!trip) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }

    const token = randomBytes(16).toString('hex');
    const expiresAt = trip.arrivalAt
      ? new Date(new Date(trip.arrivalAt).getTime() + 4 * 60 * 60 * 1000)
      : new Date(Date.now() + 24 * 60 * 60 * 1000);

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

    const shareUrl = `/public/share/${token}`;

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
    };
  }

  /**
   * Public family tracking view:
   * Returns trip progress and live location while trip runs.
   * Immediately stops when trip ends or link is revoked.
   */
  async getShareByToken(token: string): Promise<{
    active: boolean;
    route?: { from: string; to: string };
    status?: string;
    busRegistration?: string;
    latitude?: number;
    longitude?: number;
    speed?: number;
    heading?: number;
    isLive?: boolean;
    message?: string;
  }> {
    const share = await this.shares.findOne({ token }).lean<TripShare>().exec();
    if (!share || share.isRevoked || new Date() > new Date(share.expiresAt)) {
      return { active: false, message: 'This trip sharing link has expired or was revoked.' };
    }

    const trip = await this.trips.findById(share.tripId).lean<Trip>().exec();
    if (!trip || trip.status === 'ARRIVED' || trip.status === 'CANCELLED') {
      return { active: false, message: 'Trip sharing has ended because the bus has arrived at its destination.' };
    }

    const track = await this.tracking.findOne({ tripId: share.tripId }).lean<LiveTracking>().exec();
    const isLive = track ? Math.round((Date.now() - new Date(track.recordedAt).getTime()) / 1000) < 300 : false;

    const routeParts = (trip.route ?? '').split(' to ');
    return {
      active: true,
      route: {
        from: routeParts[0]?.trim() ?? '',
        to: routeParts[1]?.trim() ?? '',
      },
      status: trip.status,
      busRegistration: trip.bus?.registrationNumber ?? 'Bus',
      latitude: track?.latitude,
      longitude: track?.longitude,
      speed: track?.speed ?? 0,
      heading: track?.heading ?? 0,
      isLive,
    };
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
      apply: async () => {
        const doc = await this.shares.findById(id).exec();
        if (!doc) throw new ApiException('RESOURCE_NOT_FOUND', 'Share not found.');
        doc.isRevoked = true;
        doc.revokedAt = new Date();
        doc.revokedBy = new Types.ObjectId(actor.userId);
        await doc.save();
        return doc as any;
      },
      describe: (rec) => ({ shareId, token: rec.token }),
    });

    return { success: true };
  }

  async listCustomerShares(customerId: string): Promise<TripShare[]> {
    if (!Types.ObjectId.isValid(customerId)) return [];
    return this.shares.find({ customerId: new Types.ObjectId(customerId) }).sort({ createdAt: -1 }).lean<TripShare[]>().exec();
  }

  async listAllShares(): Promise<TripShare[]> {
    return this.shares.find().sort({ createdAt: -1 }).limit(100).lean<TripShare[]>().exec();
  }

  private routeDomainEvent(eventType: string, payload: Record<string, unknown>) {
    if (!this.eventRouter) return;
    try {
      void this.eventRouter.handle({
        eventId: new Types.ObjectId().toHexString(),
        type: eventType,
        occurredAt: new Date(),
        payload,
        aggregateType: 'share',
        aggregateId: (payload.trackingUrl as string) ?? '',
      } as any);
    } catch (err) {
      this.logger.warn(`Failed to dispatch router event ${eventType}: ${String(err)}`);
    }
  }
}
