import { Injectable, Logger, Optional } from '@nestjs/common';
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
import { isUserCrewOfTrip } from '../drivers/driver_identity';
import { routeEndsOf } from '../trips/route_ends';
import {
  ACTIVE_TRIP_STATUSES,
  STALE_AFTER_SECONDS,
  busStatus,
  decodeRoadLine,
  isActiveTrip,
  isOffRoute,
  minutesUntil,
  routeProgress,
  type BusStatus,
  type StopView,
} from './route_progress';
import { RoadRouteService, type LatLng } from './road_route.service';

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
  /** When the phone took the fix (ISO). Missing means "now". */
  recordedAt?: string;
}

export interface BatchResult {
  accepted: number;
  /** False once the trip is no longer running: the phone stops sharing. */
  tripActive: boolean;
}

type TripDoc = Trip & { _id: Types.ObjectId };

export interface LiveTrackingView {
  tripId: string;
  busRegistration: string;
  route: { from: string; to: string };
  driverName?: string;
  /** Missing when no position has been received: never a placeholder. */
  latitude?: number;
  longitude?: number;
  address?: string;
  speed: number;
  heading: number;
  state: TrackingState;
  status: BusStatus;
  hasPosition: boolean;
  recordedAt: string;
  lastSeenSecondsAgo: number;
  isLive: boolean;
  distanceCoveredKm?: number;
  distanceRemainingKm?: number;
  nextStopName?: string;
  etaMinutes?: number;
  batteryLevel?: number;
  networkStrength?: string;
  stops?: StopView[];
  progressPercent?: number;
  delayMinutes?: number;
  busTypeName?: string;
  checkedInCount?: number;
  totalBooked?: number;
  operatorName?: string;
  operatorPhone?: string;
  driverPhone?: string;
  /** The road through the stops (Google encoded polyline); missing without a Maps key. */
  routePolyline?: string;
  /** The bus has been well away from the planned road for its last few positions. */
  offRoute?: boolean;
  /** Where `etaMinutes` comes from. */
  etaSource?: 'TRAFFIC' | 'SCHEDULE';
}

/** The passenger's own boarding or dropping point. */
export interface PassengerStop {
  name: string;
  address?: string;
  latitude?: number;
  longitude?: number;
  /** Timetable time at this point, without the delay. */
  scheduledAt?: string;
  etaMinutes?: number;
  etaSource?: 'TRAFFIC' | 'SCHEDULE';
  passed: boolean;
}

export interface PassengerTrackingView extends LiveTrackingView {
  boardingStop?: PassengerStop;
  droppingStop?: PassengerStop;
}

const etaKey = (trip: { _id: Types.ObjectId }, target: StopView): string =>
  `${String(trip._id)}:${target.pointId ?? target.name}`;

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
    @Optional() private readonly roads?: RoadRouteService,
  ) {}

  /**
   * C15 contract for Phase 7 (dashboard): Count of currently live trips.
   */
  async getLiveTripCount(): Promise<number> {
    const since = new Date(Date.now() - STALE_AFTER_SECONDS * 1000);
    // A stopped bus (traffic, tea break) is still a live bus
    const recent = await this.tracking.find({ recordedAt: { $gte: since } }).select({ tripId: 1 }).lean<LiveTracking[]>().exec();
    if (recent.length === 0) return 0;
    return this.trips.countDocuments({
      _id: { $in: recent.map((d) => d.tripId) },
      status: { $in: [...ACTIVE_TRIP_STATUSES] },
    });
  }

  /**
   * Driver sends one GPS ping while the trip is running.
   */
  async recordLocation(tripId: string, driverId: string, input: LocationInput): Promise<LiveTrackingView> {
    const trip = await this.findTrip(tripId);
    if (!isActiveTrip(trip.status)) {
      throw new ApiException(
        'VALIDATION_FAILED',
        `GPS location updates are only accepted while the trip is active (boarding, departed, in transit or delayed). Current status is ${trip.status}.`,
      );
    }
    await this.assertCrew(trip, driverId);
    await this.limit(['gps', 'driver', driverId || 'unknown'], 1, 2);
    await this.store(trip, [input]);
    return this.getTripTracking(tripId);
  }

  /**
   * Several pings at once: what the phone kept while it had no network.
   * A finished trip is answered with `tripActive: false`, not an error, so the phone can stop.
   */
  async recordLocations(tripId: string, driverId: string, points: LocationInput[]): Promise<BatchResult> {
    const trip = await this.findTrip(tripId);
    await this.assertCrew(trip, driverId);
    if (!isActiveTrip(trip.status)) {
      return { accepted: 0, tripActive: false };
    }
    await this.limit(['gps-batch', 'driver', driverId || 'unknown'], 40, 60);
    return { accepted: await this.store(trip, points), tripActive: true };
  }

  /** The driver's own view of a trip they are crew of. */
  async getDriverTracking(tripId: string, driverId: string): Promise<LiveTrackingView> {
    await this.assertCrew(await this.findTrip(tripId), driverId);
    return this.getTripTracking(tripId);
  }

  async getTripTracking(tripId: string): Promise<LiveTrackingView> {
    const trip = await this.findTrip(tripId);
    return this.fullView(trip);
  }

  /**
   * What a passenger sees: the trip view plus the time to their own boarding and dropping
   * points. The driver's phone number is given only while the trip is running.
   */
  async getPassengerTracking(
    tripId: string,
    points: { boardingPointId?: string; droppingPointId?: string },
  ): Promise<PassengerTrackingView> {
    const trip = await this.findTrip(tripId);
    const view = await this.fullView(trip);
    if (!isActiveTrip(trip.status)) view.driverPhone = undefined;
    const [boardingStop, droppingStop] = await Promise.all([
      this.passengerStop(trip, view, points.boardingPointId, 'boardingPoints'),
      this.passengerStop(trip, view, points.droppingPointId, 'droppingPoints'),
    ]);
    return { ...view, boardingStop, droppingStop };
  }

  /** One trip with contacts, road line and traffic ETA. */
  private async fullView(trip: TripDoc): Promise<LiveTrackingView> {
    const doc = await this.tracking.findOne({ tripId: trip._id }).lean<LiveTracking>().exec();
    const view = doc ? this.mapToView(doc, trip) : await this.viewWithoutPosition(trip);
    await this.addContacts([view], [trip]);
    await this.addRoadLine(view, trip);

    const last = view.stops?.[view.stops.length - 1];
    if (last && view.isLive && !last.arrived) {
      const minutes = await this.trafficMinutes(trip, view, last);
      if (minutes !== undefined) {
        view.etaMinutes = minutes;
        view.etaSource = 'TRAFFIC';
        last.etaMinutes = minutes;
      }
    }
    return view;
  }

  private async passengerStop(
    trip: TripDoc,
    view: LiveTrackingView,
    pointId: string | undefined,
    list: 'boardingPoints' | 'droppingPoints',
  ): Promise<PassengerStop | undefined> {
    if (!pointId) return undefined;
    const point = (trip[list] ?? []).find((p) => String(p.pointId) === pointId);
    if (!point) return undefined;
    const coordinates = point.location?.coordinates;
    const located = view.stops?.find((s) => s.pointId === pointId);
    const passed = trip.status === 'ARRIVED' || (located?.arrived ?? false);
    const stop: PassengerStop = {
      name: point.name,
      address: point.address,
      ...(coordinates?.length === 2 ? { longitude: coordinates[0], latitude: coordinates[1] } : {}),
      ...(point.time ? { scheduledAt: new Date(point.time).toISOString() } : {}),
      passed,
    };
    if (passed || !isActiveTrip(trip.status)) return stop;

    const traffic = located && view.isLive ? await this.trafficMinutes(trip, view, located) : undefined;
    const minutes = traffic ?? minutesUntil(point.time, trip.delayMinutes ?? 0, new Date());
    if (minutes !== undefined) {
      stop.etaMinutes = minutes;
      stop.etaSource = traffic === undefined ? 'SCHEDULE' : 'TRAFFIC';
    }
    return stop;
  }

  /** By road from the bus, through the stops still ahead, to `target`. */
  private async trafficMinutes(trip: TripDoc, view: LiveTrackingView, target: StopView): Promise<number | undefined> {
    if (!this.roads || view.latitude === undefined || view.longitude === undefined) return undefined;
    const stops = view.stops ?? [];
    const index = stops.indexOf(target);
    // Without progress along the route we cannot tell which stops are still ahead
    if (index < 0 || view.progressPercent === undefined) return undefined;
    const ahead: LatLng[] = stops.slice(0, index + 1).filter((s) => !s.arrived);
    return this.roads.trafficMinutes(etaKey(trip, target), [
      { latitude: view.latitude, longitude: view.longitude },
      ...ahead,
    ]);
  }

  /** Adds the road line; with it, progress and stops follow the road, and a bus off it is flagged. */
  private async addRoadLine(view: LiveTrackingView, trip: TripDoc): Promise<void> {
    if (!this.roads || !view.stops) return;
    view.routePolyline = await this.roads.roadLine(view.stops);
    const road = decodeRoadLine(view.routePolyline);
    if (road.length < 2 || view.latitude === undefined || view.longitude === undefined) return;
    const onRoad = routeProgress(trip, { latitude: view.latitude, longitude: view.longitude }, new Date(), road);
    if (onRoad.progressPercent !== undefined) {
      // The traffic time already put on the last stop is kept
      const lastEta = view.stops[view.stops.length - 1]?.etaMinutes;
      const last = onRoad.stops[onRoad.stops.length - 1];
      if (last && !last.arrived && lastEta !== undefined) last.etaMinutes = lastEta;
      view.stops = onRoad.stops;
      view.progressPercent = onRoad.progressPercent;
      view.nextStopName = onRoad.nextStopName ?? view.nextStopName;
    }
    if (view.isLive && (trip.status === 'IN_TRANSIT' || trip.status === 'DELAYED')) {
      const latest = await this.breadcrumbs
        .find({ tripId: trip._id })
        .sort({ recordedAt: -1 })
        .limit(3)
        .lean<Array<{ latitude: number; longitude: number }>>()
        .exec();
      view.offRoute = isOffRoute(road, latest);
    }
  }

  /** Operator name and phone and the driver's phone, read in one go for all views. */
  private async addContacts(views: LiveTrackingView[], trips: TripDoc[]): Promise<void> {
    type Row = { _id: Types.ObjectId; name?: string; displayName?: string; companyName?: string; phone?: string; contact?: { supportPhone?: string } };
    const read = async (name: string, ids: Types.ObjectId[]): Promise<Map<string, Row>> => {
      if (ids.length === 0) return new Map();
      try {
        const rows = await this.trips.db
          .collection<Row>(name)
          .find({ _id: { $in: ids } }, { projection: { name: 1, displayName: 1, companyName: 1, phone: 1, contact: 1 } })
          .toArray();
        return new Map(rows.map((row) => [String(row._id), row]));
      } catch (error) {
        // Contacts are extra information: tracking still works without them
        this.logger.warn(`Could not read ${name}: ${error instanceof Error ? error.message : 'error'}`);
        return new Map();
      }
    };
    const present = (ids: (Types.ObjectId | undefined)[]) => ids.filter((id): id is Types.ObjectId => Boolean(id));

    const driverIds = present(trips.map((t) => t.driverId));
    const [operators, crew] = await Promise.all([
      read('operators', present(trips.map((t) => t.operatorId))),
      read('operator_crew', driverIds),
    ]);
    // Older trips hold the driver's user id instead of the crew record's id
    const users = await read('users', driverIds.filter((id) => !crew.has(String(id))));

    const byTrip = new Map(trips.map((t) => [String(t._id), t]));
    for (const view of views) {
      const trip = byTrip.get(view.tripId);
      if (!trip) continue;
      const operator = operators.get(String(trip.operatorId));
      view.operatorName = operator?.displayName || operator?.companyName || undefined;
      view.operatorPhone = operator?.contact?.supportPhone || undefined;
      const driver = String(trip.driverId);
      view.driverPhone = crew.get(driver)?.phone || users.get(driver)?.phone || undefined;
      // "Driver" is only the stand-in saved when the trip carries no name
      view.driverName = trip.driverName || crew.get(driver)?.name || users.get(driver)?.name || view.driverName;
    }
  }

  private async viewWithoutPosition(trip: TripDoc): Promise<LiveTrackingView> {
    const now = new Date();
    const route = routeProgress(trip, undefined, now);
    return {
      tripId: String(trip._id),
      busRegistration: trip.bus?.registrationNumber ?? 'Bus',
      route: await routeEndsOf(this.trips.db, trip),
      driverName: trip.driverName,
      speed: 0,
      heading: 0,
      state: 'OFFLINE',
      status: busStatus(trip.status, undefined),
      hasPosition: false,
      // Epoch, so that an older app never reads "no position" as a fresh one
      recordedAt: new Date(0).toISOString(),
      lastSeenSecondsAgo: Math.round(now.getTime() / 1000),
      isLive: false,
      etaMinutes: isActiveTrip(trip.status) ? minutesUntil(trip.arrivalAt, trip.delayMinutes ?? 0, now) : undefined,
      ...this.tripFields(trip),
      stops: route.stops,
      progressPercent: route.progressPercent,
    };
  }

  /** The latest 5000 points (about 11 hours at one every 8 seconds), oldest first. */
  async getTripReplay(tripId: string): Promise<LiveTrackingBreadcrumb[]> {
    if (!Types.ObjectId.isValid(tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    const latest = await this.breadcrumbs
      .find({ tripId: new Types.ObjectId(tripId) })
      .sort({ recordedAt: -1 })
      .limit(5000)
      .lean<LiveTrackingBreadcrumb[]>()
      .exec();
    return latest.reverse();
  }

  async getOperatorLiveBuses(operatorIds: string | readonly string[]): Promise<LiveTrackingView[]> {
    const list = (Array.isArray(operatorIds) ? operatorIds : [operatorIds])
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    if (list.length === 0) return [];
    return this.runningBuses({ operatorId: { $in: list } });
  }

  async getAdminTrackingTrips(filters?: { status?: string; search?: string }): Promise<LiveTrackingView[]> {
    let buses = await this.runningBuses({});
    const text = filters?.search?.trim().toLowerCase();
    if (text) {
      buses = buses.filter((b) =>
        [b.busRegistration, b.route.from, b.route.to].some((v) => v.toLowerCase().includes(text)),
      );
    }
    const wanted = filters?.status?.toUpperCase();
    return wanted ? buses.filter((b) => b.status === wanted || b.state === wanted) : buses;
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

    if (!booking || !['CONFIRMED', 'PARTIALLY_CANCELLED'].includes(booking.status)) {
      return { found: false, message: 'No active trip found for this PNR.' };
    }

    const trip = await this.trips
      .findById(booking.tripId)
      .select({ route: 1, routeId: 1, originCityId: 1, destinationCityId: 1, departureAt: 1, status: 1 })
      .lean<Trip>()
      .exec();

    if (!trip) {
      return { found: false, message: 'No active trip found for this PNR.' };
    }

    // A position is shown only while the bus is running
    const tracking = isActiveTrip(trip.status)
      ? await this.tracking.findOne({ tripId: booking.tripId }).lean<LiveTracking>().exec()
      : null;

    const secondsAgo = tracking
      ? Math.round((Date.now() - new Date(tracking.recordedAt).getTime()) / 1000)
      : 9999;
    const isLive = secondsAgo < STALE_AFTER_SECONDS;

    return {
      found: true,
      route: await routeEndsOf(this.trips.db, trip),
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

  private async findTrip(tripId: string): Promise<TripDoc> {
    if (!Types.ObjectId.isValid(tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    const trip = await this.trips.findById(new Types.ObjectId(tripId)).lean<TripDoc>().exec();
    if (!trip) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    return trip;
  }

  private async assertCrew(trip: TripDoc, driverId: string): Promise<void> {
    if (driverId && Types.ObjectId.isValid(driverId)) {
      if (!(await isUserCrewOfTrip(this.trips.db, trip, driverId))) {
        throw new ApiException('PERMISSION_DENIED', 'You are not assigned to this trip.');
      }
    }
  }

  private async limit(parts: [string, string, string], max: number, seconds: number): Promise<void> {
    if (!this.rateLimiter) return;
    const decision = await this.rateLimiter.hit(this.rateLimiter.key('tracking', ...parts), max, seconds);
    if (!decision.allowed) {
      throw new ApiException('RATE_LIMITED', 'GPS location updates are rate limited. Please slow down.', {
        retryAfterSeconds: decision.retryAfterSeconds,
      });
    }
  }

  /** Saves breadcrumbs, moves the bus to the newest point and tells the live screens. */
  private async store(trip: TripDoc, inputs: LocationInput[]): Promise<number> {
    const now = Date.now();
    const points = inputs
      .map((input) => {
        const taken = input.recordedAt ? Date.parse(input.recordedAt) : now;
        // A phone clock that runs ahead must not freeze the bus in the future
        const at = new Date(Number.isNaN(taken) || taken > now ? now : taken);
        return { ...input, at, speed: input.speed ?? 0, heading: input.heading ?? 0 };
      })
      // Nothing older than a day: that belongs to no running trip
      .filter((p) => now - p.at.getTime() < 24 * 60 * 60 * 1000)
      .sort((a, b) => a.at.getTime() - b.at.getTime());
    const newest = points[points.length - 1];
    if (!newest) return 0;

    // Upsert on (trip, time): a batch sent twice leaves no duplicates
    await this.breadcrumbs.bulkWrite(
      points.map((p) => ({
        updateOne: {
          filter: { tripId: trip._id, recordedAt: p.at },
          update: {
            $setOnInsert: {
              tripId: trip._id,
              latitude: p.latitude,
              longitude: p.longitude,
              speed: p.speed,
              heading: p.heading,
              recordedAt: p.at,
            },
          },
          upsert: true,
        },
      })),
    );

    const current = await this.tracking.findOne({ tripId: trip._id }).select({ recordedAt: 1 }).lean<LiveTracking>().exec();
    // Late points go into the replay but never move the bus backwards
    if (current && new Date(current.recordedAt).getTime() >= newest.at.getTime()) return points.length;

    const state: TrackingState = newest.speed > 5 ? 'MOVING' : newest.speed > 0 ? 'IDLE' : 'STOPPED';
    const { from, to } = await routeEndsOf(this.trips.db, trip);
    const doc = await this.tracking
      .findOneAndUpdate(
        { tripId: trip._id },
        {
          $set: {
            operatorId: trip.operatorId,
            busId: trip.busId,
            busRegistration: trip.bus?.registrationNumber ?? 'Bus',
            route: { from, to },
            driverId: trip.driverId,
            driverName: trip.driverName ?? 'Driver',
            latitude: newest.latitude,
            longitude: newest.longitude,
            address: newest.address,
            speed: newest.speed,
            heading: newest.heading,
            state,
            recordedAt: newest.at,
            distanceCoveredKm: newest.distanceCoveredKm,
            distanceRemainingKm: newest.distanceRemainingKm,
            nextStopName: newest.nextStopName,
            etaMinutes: newest.etaMinutes,
            batteryLevel: newest.batteryLevel,
            networkStrength: newest.networkStrength,
          },
        },
        { upsert: true, new: true },
      )
      .lean<LiveTracking>()
      .exec();

    this.broadcast(trip, this.mapToView(doc!, trip));
    return points.length;
  }

  private broadcast(trip: TripDoc, view: LiveTrackingView): void {
    const payload = {
      tripId: view.tripId,
      latitude: view.latitude,
      longitude: view.longitude,
      speed: view.speed,
      heading: view.heading,
      state: view.state,
      status: view.status,
      recordedAt: view.recordedAt,
      etaMinutes: view.etaMinutes,
      etaSource: view.etaSource,
      nextStopName: view.nextStopName,
      nextStopEtaMinutes: view.stops?.find((s) => s.name === view.nextStopName)?.etaMinutes,
      progressPercent: view.progressPercent,
    };
    try {
      this.livePublisher.toTopic('tracking', view.tripId, 'tracking.location', payload);
      this.livePublisher.toStaff('tracking.location', payload);
      if (trip.operatorId) {
        this.livePublisher.toOperator(trip.operatorId.toHexString(), 'tracking.location', payload);
      }
    } catch (err) {
      this.logger.warn(`Failed to broadcast live tracking: ${String(err)}`);
    }
  }

  /** Every running trip, also one whose phone has sent nothing yet (finished trips drop off). */
  private async runningBuses(tripQuery: Record<string, unknown>): Promise<LiveTrackingView[]> {
    const trips = await this.trips
      .find({ ...tripQuery, status: { $in: [...ACTIVE_TRIP_STATUSES] } })
      .lean<TripDoc[]>()
      .exec();
    if (trips.length === 0) return [];
    const docs = await this.tracking
      .find({ tripId: { $in: trips.map((t) => t._id) } })
      .lean<LiveTracking[]>()
      .exec();
    const byTrip = new Map(docs.map((d) => [String(d.tripId), d]));
    const views = await Promise.all(
      trips.map((trip) => {
        const doc = byTrip.get(String(trip._id));
        return doc ? this.mapToView(doc, trip) : this.viewWithoutPosition(trip);
      }),
    );
    await this.addContacts(views, trips);
    await Promise.all(views.map((view, i) => this.addRoadLine(view, trips[i]!)));
    return views;
  }

  private tripFields(trip: TripDoc): Partial<LiveTrackingView> {
    return {
      // Kept after "Resume": the arrival times include it, so screens must not say "On time"
      delayMinutes: isActiveTrip(trip.status) ? (trip.delayMinutes ?? 0) : 0,
      busTypeName: trip.bus?.busTypeName,
      checkedInCount: trip.checkedInCount ?? 0,
      totalBooked: trip.seatCounts?.booked ?? 0,
    };
  }

  private mapToView(doc: LiveTracking, trip: TripDoc): LiveTrackingView {
    const now = new Date();
    const recordedAt = new Date(doc.recordedAt);
    const secondsAgo = Math.max(0, Math.round((now.getTime() - recordedAt.getTime()) / 1000));
    const status = busStatus(trip.status, secondsAgo);
    const isLive = status === 'LIVE' || status === 'DELAYED';
    const route = routeProgress(trip, { latitude: doc.latitude, longitude: doc.longitude }, now);

    // A recent traffic answer wins over the timetable, so live updates do not jump back and forth
    const last = route.stops[route.stops.length - 1];
    const traffic = isLive && last && !last.arrived ? this.roads?.peekMinutes(etaKey(trip, last)) : undefined;
    const scheduled = isActiveTrip(trip.status)
      ? minutesUntil(trip.arrivalAt, trip.delayMinutes ?? 0, now)
      : undefined;
    if (traffic !== undefined && last) last.etaMinutes = traffic;

    return {
      tripId: String(doc.tripId),
      busRegistration: doc.busRegistration ?? 'Bus',
      route: { from: doc.route?.from ?? '', to: doc.route?.to ?? '' },
      driverName: doc.driverName,
      latitude: doc.latitude,
      longitude: doc.longitude,
      address: doc.address,
      speed: isLive ? (doc.speed ?? 0) : 0,
      heading: doc.heading ?? 0,
      state: isLive ? doc.state : 'OFFLINE',
      status,
      hasPosition: true,
      recordedAt: recordedAt.toISOString(),
      lastSeenSecondsAgo: secondsAgo,
      isLive,
      distanceCoveredKm: doc.distanceCoveredKm,
      distanceRemainingKm: doc.distanceRemainingKm,
      nextStopName: route.nextStopName ?? doc.nextStopName,
      etaMinutes: traffic ?? scheduled,
      etaSource: traffic !== undefined ? 'TRAFFIC' : scheduled !== undefined ? 'SCHEDULE' : undefined,
      batteryLevel: doc.batteryLevel,
      networkStrength: doc.networkStrength,
      stops: route.stops,
      progressPercent: route.progressPercent,
      ...this.tripFields(trip),
    };
  }
}
