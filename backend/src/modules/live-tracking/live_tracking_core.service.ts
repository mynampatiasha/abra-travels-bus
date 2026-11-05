import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { BOOKING_MODEL, type BookingRow } from '../bookings/bookings_customer.service';
import { LivePublisher } from '../realtime/live_updates_channel.service';
import { TRIP_MODEL, type Trip } from '../trips/schemas/trip.schema';
import {
  LIVE_BREADCRUMB_MODEL,
  LIVE_TRACKING_MODEL,
  type LiveTracking,
  type LiveTrackingBreadcrumb,
  type TrackingState,
} from './schemas/live-tracking.schema';

export interface LocationInput {
  latitude: number;
  longitude: number;
  address?: string;
  speed?: number;
  heading?: number;
  distanceCoveredKm?: number;
  distanceRemainingKm?: number;
  nextStopName?: string;
  etaMinutes?: number;
  batteryLevel?: number;
  networkStrength?: string;
}

export interface LiveTrackingView {
  tripId: string;
  busRegistration: string;
  route: { from: string; to: string };
  driverName?: string;
  latitude: number;
  longitude: number;
  address?: string;
  speed: number;
  heading: number;
  state: TrackingState;
  recordedAt: string;
  lastSeenSecondsAgo: number;
  isLive: boolean;
  distanceCoveredKm?: number;
  distanceRemainingKm?: number;
  nextStopName?: string;
  etaMinutes?: number;
  batteryLevel?: number;
  networkStrength?: string;
  stops?: Array<{ name: string; arrived: boolean; etaMinutes?: number; arrivedAt?: string }>;
}

@Injectable()
export class LiveTrackingCoreService {
  private readonly logger = new Logger(LiveTrackingCoreService.name);

  constructor(
    @InjectModel(LIVE_TRACKING_MODEL) private readonly tracking: Model<LiveTracking>,
    @InjectModel(LIVE_BREADCRUMB_MODEL) private readonly breadcrumbs: Model<LiveTrackingBreadcrumb>,
    @InjectModel(TRIP_MODEL) private readonly trips: Model<Trip>,
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
    private readonly livePublisher: LivePublisher,
    private readonly rateLimiter: RateLimiterService,
  ) {}

  /**
   * C15 contract for Phase 7 (dashboard): Count of currently live trips.
   */
  async getLiveTripCount(): Promise<number> {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    return this.tracking.countDocuments({
      recordedAt: { $gte: fiveMinutesAgo },
      state: { $in: ['MOVING', 'IDLE'] },
    });
  }

  /**
   * Driver sends GPS ping every few seconds while trip is running.
   */
  async recordLocation(tripId: string, driverId: string, input: LocationInput): Promise<LiveTrackingView> {
    if (!Types.ObjectId.isValid(tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    const tripObjectId = new Types.ObjectId(tripId);
    const trip = await this.trips.findById(tripObjectId).lean<Trip & { _id: Types.ObjectId }>().exec();
    if (!trip) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }

    const activeStatuses = ['BOARDING', 'DEPARTED', 'IN_TRANSIT', 'DELAYED'];
    if (!activeStatuses.includes(trip.status)) {
      throw new ApiException(
        'VALIDATION_FAILED',
        `GPS location updates are only accepted while the trip is active (boarding, departed, in transit or delayed). Current status is ${trip.status}.`,
      );
    }

    if (this.rateLimiter) {
      const decision = await this.rateLimiter.hit(
        this.rateLimiter.key('tracking', 'gps', 'driver', driverId || 'unknown'),
        1,
        2,
      );
      if (!decision.allowed) {
        throw new ApiException('RATE_LIMITED', 'GPS location updates are rate limited to one per 2 seconds.', {
          retryAfterSeconds: decision.retryAfterSeconds,
        });
      }
    }

    if (driverId && Types.ObjectId.isValid(driverId)) {
      const dOid = new Types.ObjectId(driverId);
      const isDriver = trip.driverId && trip.driverId.equals(dOid);
      const isConductor = trip.conductorId && trip.conductorId.equals(dOid);
      if (!isDriver && !isConductor) {
        throw new ApiException('PERMISSION_DENIED', 'You are not assigned to this trip.');
      }
    }

    const now = new Date();
    const speed = input.speed ?? 0;
    const heading = input.heading ?? 0;
    const state: TrackingState = speed > 5 ? 'MOVING' : speed > 0 ? 'IDLE' : 'STOPPED';

    const routeParts = (trip.route ?? '').split(' to ');
    const routeFrom = routeParts[0]?.trim() ?? '';
    const routeTo = routeParts[1]?.trim() ?? '';
    const busReg = trip.bus?.registrationNumber ?? 'Bus';

    const doc = await this.tracking.findOneAndUpdate(
      { tripId: tripObjectId },
      {
        $set: {
          operatorId: trip.operatorId,
          busId: trip.busId,
          busRegistration: busReg,
          route: { from: routeFrom, to: routeTo },
          driverId: trip.driverId,
          driverName: trip.driverName ?? 'Driver',
          latitude: input.latitude,
          longitude: input.longitude,
          address: input.address,
          speed,
          heading,
          state,
          recordedAt: now,
          distanceCoveredKm: input.distanceCoveredKm,
          distanceRemainingKm: input.distanceRemainingKm,
          nextStopName: input.nextStopName,
          etaMinutes: input.etaMinutes,
          batteryLevel: input.batteryLevel,
          networkStrength: input.networkStrength,
        },
      },
      { upsert: true, new: true },
    ).exec();

    // Record breadcrumb for trip replay
    void this.breadcrumbs.create({
      tripId: tripObjectId,
      latitude: input.latitude,
      longitude: input.longitude,
      speed,
      heading,
      recordedAt: now,
    });

    const view = this.mapToView(doc);

    // Broadcast live updates
    const topicPayload = {
      tripId,
      latitude: input.latitude,
      longitude: input.longitude,
      speed,
      heading,
      state,
      recordedAt: now.toISOString(),
      etaMinutes: input.etaMinutes,
      nextStopName: input.nextStopName,
    };

    try {
      this.livePublisher.toTopic('tracking', tripId, 'tracking.location', topicPayload);
      this.livePublisher.toTopic('trip', tripId, 'tracking.location', topicPayload);
      this.livePublisher.toStaff('tracking.location', topicPayload);
      if (trip.operatorId) {
        this.livePublisher.toOperator(trip.operatorId.toHexString(), 'tracking.location', topicPayload);
      }
    } catch (err) {
      this.logger.warn(`Failed to broadcast live tracking: ${String(err)}`);
    }

    return view;
  }

  async getTripTracking(tripId: string): Promise<LiveTrackingView> {
    if (!Types.ObjectId.isValid(tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    const doc = await this.tracking.findOne({ tripId: new Types.ObjectId(tripId) }).lean<LiveTracking>().exec();
    if (!doc) {
      // Fallback: check if trip exists
      const trip = await this.trips.findById(new Types.ObjectId(tripId)).lean<Trip>().exec();
      if (!trip) {
        throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
      }
      const routeParts = (trip.route ?? '').split(' to ');
      return {
        tripId,
        busRegistration: trip.bus?.registrationNumber ?? 'Bus',
        route: {
          from: routeParts[0]?.trim() ?? '',
          to: routeParts[1]?.trim() ?? '',
        },
        driverName: trip.driverName,
        latitude: trip.boardingPoints?.[0]?.location?.coordinates?.[1] ?? 17.385,
        longitude: trip.boardingPoints?.[0]?.location?.coordinates?.[0] ?? 78.4867,
        speed: 0,
        heading: 0,
        state: 'OFFLINE',
        recordedAt: new Date().toISOString(),
        lastSeenSecondsAgo: 9999,
        isLive: false,
      };
    }

    return this.mapToView(doc);
  }

  async getTripReplay(tripId: string): Promise<LiveTrackingBreadcrumb[]> {
    if (!Types.ObjectId.isValid(tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    return this.breadcrumbs
      .find({ tripId: new Types.ObjectId(tripId) })
      .sort({ recordedAt: 1 })
      .limit(1000)
      .lean<LiveTrackingBreadcrumb[]>()
      .exec();
  }

  async getOperatorLiveBuses(operatorIds: string | readonly string[]): Promise<LiveTrackingView[]> {
    const list = (Array.isArray(operatorIds) ? operatorIds : [operatorIds])
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    if (list.length === 0) return [];
    const docs = await this.tracking
      .find({ operatorId: { $in: list } })
      .sort({ recordedAt: -1 })
      .lean<LiveTracking[]>()
      .exec();
    return docs.map((d) => this.mapToView(d));
  }

  async getAdminTrackingTrips(filters?: { status?: string; search?: string }): Promise<LiveTrackingView[]> {
    const query: Record<string, unknown> = {};
    if (filters?.status) {
      query.state = filters.status.toUpperCase();
    }
    if (filters?.search) {
      query.$or = [
        { busRegistration: { $regex: filters.search, $options: 'i' } },
        { 'route.from': { $regex: filters.search, $options: 'i' } },
        { 'route.to': { $regex: filters.search, $options: 'i' } },
      ];
    }
    const docs = await this.tracking.find(query).sort({ recordedAt: -1 }).limit(100).lean<LiveTracking[]>().exec();
    return docs.map((d) => this.mapToView(d));
  }

  /**
   * Public tracking by PNR: Rate-limited, strictly anonymized.
   * Never returns names, phone numbers, emails, or personal seats.
   * Same not-found answer for invalid or non-existent PNR.
   */
  async getPublicTrackingByPnr(pnr: string, clientIp: string): Promise<{
    found: boolean;
    route?: { from: string; to: string };
    departureAt?: string;
    status?: string;
    latitude?: number;
    longitude?: number;
    speed?: number;
    heading?: number;
    lastSeenSecondsAgo?: number;
    isLive?: boolean;
    etaMinutes?: number;
    message?: string;
  }> {
    // Rate limit: 20 requests per minute per IP
    const rlKey = this.rateLimiter.key('public-tracking', clientIp);
    const decision = await this.rateLimiter.hit(rlKey, 20, 60);
    if (!decision.allowed) {
      throw new ApiException('RATE_LIMITED', 'Too many requests. Please try again shortly.');
    }

    const cleanPnr = (pnr ?? '').trim().toUpperCase();
    if (!cleanPnr || cleanPnr.length < 4) {
      return { found: false, message: 'No active trip found for this PNR.' };
    }

    const booking = await this.bookings
      .findOne({ pnr: cleanPnr })
      .select({ tripId: 1, status: 1 })
      .lean<BookingRow>()
      .exec();

    if (!booking) {
      return { found: false, message: 'No active trip found for this PNR.' };
    }

    const trip = await this.trips
      .findById(booking.tripId)
      .select({ route: 1, departureAt: 1, status: 1 })
      .lean<Trip>()
      .exec();

    if (!trip) {
      return { found: false, message: 'No active trip found for this PNR.' };
    }

    const tracking = await this.tracking
      .findOne({ tripId: booking.tripId })
      .lean<LiveTracking>()
      .exec();

    const secondsAgo = tracking
      ? Math.round((Date.now() - new Date(tracking.recordedAt).getTime()) / 1000)
      : 9999;
    const isLive = secondsAgo < 300;

    const routeParts = (trip.route ?? '').split(' to ');

    return {
      found: true,
      route: {
        from: routeParts[0]?.trim() ?? '',
        to: routeParts[1]?.trim() ?? '',
      },
      departureAt: trip.departureAt ? new Date(trip.departureAt).toISOString() : undefined,
      status: trip.status,
      latitude: tracking?.latitude,
      longitude: tracking?.longitude,
      speed: tracking?.speed ?? 0,
      heading: tracking?.heading ?? 0,
      lastSeenSecondsAgo: secondsAgo,
      isLive,
      etaMinutes: tracking?.etaMinutes,
    };
  }

  private mapToView(doc: LiveTracking): LiveTrackingView {
    const recordedAtDate = new Date(doc.recordedAt);
    const secondsAgo = Math.max(0, Math.round((Date.now() - recordedAtDate.getTime()) / 1000));
    const isLive = secondsAgo < 300; // Under 5 minutes is live

    const tid = doc.tripId?.toHexString ? doc.tripId.toHexString() : String(doc.tripId ?? '');
    return {
      tripId: tid,
      busRegistration: doc.busRegistration ?? 'Bus',
      route: {
        from: doc.route?.from ?? '',
        to: doc.route?.to ?? '',
      },
      driverName: doc.driverName,
      latitude: doc.latitude,
      longitude: doc.longitude,
      address: doc.address,
      speed: doc.speed ?? 0,
      heading: doc.heading ?? 0,
      state: isLive ? doc.state : 'OFFLINE',
      recordedAt: recordedAtDate.toISOString(),
      lastSeenSecondsAgo: secondsAgo,
      isLive,
      distanceCoveredKm: doc.distanceCoveredKm,
      distanceRemainingKm: doc.distanceRemainingKm,
      nextStopName: doc.nextStopName,
      etaMinutes: doc.etaMinutes,
      batteryLevel: doc.batteryLevel,
      networkStrength: doc.networkStrength,
      stops: (doc.stops ?? []).map((s) => ({
        name: s.name,
        arrived: s.arrived,
        etaMinutes: s.etaMinutes,
        arrivedAt: s.arrivedAt ? new Date(s.arrivedAt).toISOString() : undefined,
      })),
    };
  }
}
