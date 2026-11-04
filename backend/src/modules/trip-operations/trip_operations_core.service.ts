import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type HydratedDocument, type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { BOOKING_MODEL, type BookingRow } from '../bookings/bookings_customer.service';
import { CheckInCoreService } from '../check-in/check_in_core.service';
import { ProofFilesService } from '../files/files_core.service';
import { EventRouter } from '../notifications/event_router_core.service';
import { LivePublisher } from '../realtime/live_updates_channel.service';
import { TRIP_MODEL, type Trip } from '../trips/schemas/trip.schema';
import { TripStartHookService } from './trip_start_hook.service';

export interface DelayTripInput {
  delayMinutes: number;
  reason: string;
  proofFileIds?: string[];
}

@Injectable()
export class TripOperationsCoreService {
  private readonly logger = new Logger(TripOperationsCoreService.name);

  constructor(
    @InjectModel(TRIP_MODEL) private readonly trips: Model<Trip>,
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
    private readonly checkInService: CheckInCoreService,
    private readonly tripStartHook: TripStartHookService,
    private readonly livePublisher: LivePublisher,
    private readonly proofFiles: ProofFilesService,
    @Optional() private readonly eventRouter?: EventRouter,
  ) {}

  private async assertDriverAssignedTrip(tripId: string, driverId: string): Promise<HydratedDocument<Trip>> {
    if (!Types.ObjectId.isValid(tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    const trip = await this.trips.findById(new Types.ObjectId(tripId)).exec();
    if (!trip) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }

    if (driverId && Types.ObjectId.isValid(driverId)) {
      const dOid = new Types.ObjectId(driverId);
      const isDriver = trip.driverId && trip.driverId.equals(dOid);
      const isConductor = trip.conductorId && trip.conductorId.equals(dOid);
      if (!isDriver && !isConductor) {
        throw new ApiException('PERMISSION_DENIED', 'You are not assigned to this trip.');
      }
    }

    return trip;
  }

  /**
   * Driver starts boarding passengers.
   * SCHEDULED -> BOARDING
   */
  async boardTrip(tripId: string, driverId: string): Promise<Trip & { _id: Types.ObjectId }> {
    const trip = await this.assertDriverAssignedTrip(tripId, driverId);

    if (trip.status === 'CANCELLED' || trip.status === 'ARRIVED') {
      throw new ApiException('VALIDATION_FAILED', `Cannot board a trip in ${trip.status} status.`);
    }

    const now = new Date();
    trip.status = 'BOARDING';
    trip.boardingStartedAt = now;
    await trip.save();

    // Realtime live updates
    this.emitTripStatus(trip, 'BOARDING');

    // Notification event router
    this.routeDomainEvent('trip.boarding-started', {
      tripId: trip._id.toHexString(),
      operatorId: trip.operatorId?.toHexString(),
      busRegistration: trip.bus?.registrationNumber ?? 'Bus',
      status: 'BOARDING',
    });

    return trip as any;
  }

  /**
   * Driver starts the trip.
   * Calls C14 canStartTrip first.
   * BOARDING / SCHEDULED -> IN_TRANSIT
   */
  async startTrip(tripId: string, driverId: string): Promise<Trip & { _id: Types.ObjectId }> {
    const trip = await this.assertDriverAssignedTrip(tripId, driverId);

    if (trip.status === 'CANCELLED' || trip.status === 'ARRIVED') {
      throw new ApiException('VALIDATION_FAILED', `Cannot start a trip in ${trip.status} status.`);
    }

    const hookResult = await this.tripStartHook.canStartTrip(tripId, driverId);
    if (!hookResult.allowed) {
      throw new ApiException('VALIDATION_FAILED', hookResult.reason ?? 'Pre-trip checklist required.');
    }

    const now = new Date();
    trip.status = 'IN_TRANSIT';
    trip.departedAt = now;
    await trip.save();

    // Realtime live updates
    this.emitTripStatus(trip, 'IN_TRANSIT');

    // Notification event router
    this.routeDomainEvent('trip.started', {
      tripId: trip._id.toHexString(),
      operatorId: trip.operatorId?.toHexString(),
      route: trip.route ?? '',
      departureText: trip.departureAt ? new Date(trip.departureAt).toISOString() : '',
      status: 'IN_TRANSIT',
    });

    return trip as any;
  }

  /**
   * Driver reports delay with reason (and optional proof files).
   */
  async delayTrip(tripId: string, driverId: string, input: DelayTripInput): Promise<Trip & { _id: Types.ObjectId }> {
    const trip = await this.assertDriverAssignedTrip(tripId, driverId);

    if (trip.status === 'CANCELLED' || trip.status === 'ARRIVED') {
      throw new ApiException('VALIDATION_FAILED', `Cannot delay an ended or cancelled trip.`);
    }

    if (!input.delayMinutes || input.delayMinutes <= 0) {
      throw new ApiException('VALIDATION_FAILED', 'Delay minutes must be greater than zero.');
    }
    if (!input.reason || input.reason.trim() === '') {
      throw new ApiException('VALIDATION_FAILED', 'Please provide a reason for the delay.');
    }

    if (input.proofFileIds && input.proofFileIds.length > 0) {
      await this.proofFiles.attach(input.proofFileIds, {
        type: 'trip-delay',
        id: trip._id,
        operatorId: trip.operatorId,
      });
    }

    const now = new Date();
    trip.status = 'DELAYED';
    trip.delayMinutes = input.delayMinutes;
    trip.delayReason = input.reason.trim();
    trip.delayedAt = now;
    await trip.save();

    // Realtime live updates
    this.emitTripStatus(trip, 'DELAYED');

    // Notification event router
    this.routeDomainEvent('trip.delayed', {
      tripId: trip._id.toHexString(),
      operatorId: trip.operatorId?.toHexString(),
      route: trip.route ?? '',
      departureText: trip.departureAt ? new Date(trip.departureAt).toISOString() : '',
      minutes: input.delayMinutes,
      reason: input.reason.trim(),
      status: 'DELAYED',
    });

    return trip as any;
  }

  /**
   * Driver ends the trip.
   * Contract C12: status -> ARRIVED, arrivedAt UTC recorded, router event sent once.
   * Bookings CONFIRMED or PARTIALLY_CANCELLED -> COMPLETED.
   * Contract C13: Check-in results finalized (unchecked passengers become NO_SHOW).
   */
  async endTrip(tripId: string, driverId: string): Promise<Trip & { _id: Types.ObjectId }> {
    const trip = await this.assertDriverAssignedTrip(tripId, driverId);

    if (trip.status === 'CANCELLED') {
      throw new ApiException('VALIDATION_FAILED', 'A cancelled trip cannot be ended.');
    }
    if (trip.status === 'ARRIVED') {
      return trip as any; // Idempotent
    }

    const now = new Date();
    trip.status = 'ARRIVED';
    trip.arrivedAt = now;
    await trip.save();

    // Finalize passenger manifest check-ins
    await this.checkInService.finalizeManifestResults(tripId);

    // Complete confirmed / partially cancelled bookings
    await this.bookings.updateMany(
      {
        tripId: trip._id,
        status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED'] },
      },
      {
        $set: { status: 'COMPLETED' },
      },
    );

    // Realtime live updates
    this.emitTripStatus(trip, 'ARRIVED');

    // Notification event router
    this.routeDomainEvent('trip.arrived', {
      tripId: trip._id.toHexString(),
      operatorId: trip.operatorId?.toHexString(),
      route: trip.route ?? '',
      departureText: trip.departureAt ? new Date(trip.departureAt).toISOString() : '',
      status: 'ARRIVED',
    });

    return trip as any;
  }

  private emitTripStatus(trip: Trip & { _id: Types.ObjectId }, status: string) {
    const tripId = trip._id.toHexString();
    const payload = { tripId, status };
    try {
      this.livePublisher.toTopic('trip', tripId, 'trip.status-changed', payload);
      this.livePublisher.toStaff('trip.status-changed', payload);
      if (trip.operatorId) {
        this.livePublisher.toOperator(trip.operatorId.toHexString(), 'trip.status-changed', payload);
      }
    } catch (err) {
      this.logger.warn(`Failed to emit realtime status change: ${String(err)}`);
    }
  }

  private routeDomainEvent(eventType: string, payload: Record<string, unknown>) {
    if (!this.eventRouter) return;
    try {
      void this.eventRouter.handle({
        eventId: new Types.ObjectId().toHexString(),
        type: eventType,
        occurredAt: new Date(),
        payload,
        aggregateType: 'trip',
        aggregateId: (payload.tripId as string) ?? '',
      } as any);
    } catch (err) {
      this.logger.warn(`Failed to dispatch router event ${eventType}: ${String(err)}`);
    }
  }
}
