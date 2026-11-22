import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type HydratedDocument, type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { TransactionRunner } from '../../database/transaction-runner.service';
import { OutboxService } from '../../events/outbox.service';
import { recordTripEvent, type TripWebhookEvent } from '../partner-webhooks/trip_webhook_events';
import { BOOKING_MODEL, type BookingRow } from '../bookings/bookings_customer.service';
import { CheckInCoreService } from '../check-in/check_in_core.service';
import { ProofFilesService } from '../files/files_core.service';
import { EventRouter } from '../notifications/event_router_core.service';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import { LivePublisher } from '../realtime/live_updates_channel.service';
import { TRIP_MODEL, type Trip } from '../trips/schemas/trip.schema';
import { TripStartHookService } from './trip_start_hook.service';

export interface DelayTripInput {
  delayMinutes: number;
  reason: string;
  proofFileIds?: string[];
  proofNote?: string;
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
    @Optional() private readonly auditedChanges?: AuditedChangeRunner,
    @Optional() private readonly transactions?: TransactionRunner,
    @Optional() private readonly outbox?: OutboxService,
  ) {}

  private actorOf(driverOrActor: AuthenticatedUserActor | string): AuthenticatedUserActor {
    if (typeof driverOrActor === 'string') {
      return {
        userId: driverOrActor,
        userType: 'DRIVER',
        dataScope: { type: 'ASSIGNED_RECORDS', operatorIds: [] },
      } as unknown as AuthenticatedUserActor;
    }
    return driverOrActor;
  }

  private driverIdOf(driverOrActor: AuthenticatedUserActor | string): string {
    return typeof driverOrActor === 'string' ? driverOrActor : driverOrActor.userId;
  }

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
   * Lifecycle: SCHEDULED -> BOARDING (DELAYED allowed).
   */
  async boardTrip(tripId: string, driverOrActor: AuthenticatedUserActor | string): Promise<Trip & { _id: Types.ObjectId }> {
    const driverId = this.driverIdOf(driverOrActor);
    const actor = this.actorOf(driverOrActor);
    const trip = await this.assertDriverAssignedTrip(tripId, driverId);

    if (trip.status === 'BOARDING') {
      return trip as any;
    }
    if (trip.status !== 'SCHEDULED' && trip.status !== 'DELAYED') {
      throw new ApiException('VALIDATION_FAILED', `Cannot start boarding for a trip in ${trip.status} status.`);
    }

    const now = new Date();
    const prevStatus = trip.status;
    trip.status = 'BOARDING';
    trip.boardingStartedAt = now;
    await trip.save();

    if (this.auditedChanges) {
      void this.auditedChanges
        .recordAudit({
          actor,
          action: 'trip.boarding-started',
          entityType: 'trip',
          entityId: trip._id,
          operatorId: trip.operatorId,
          before: { status: prevStatus },
          after: { status: 'BOARDING', boardingStartedAt: now.toISOString() },
        })
        .catch((e) => this.logger.warn(`Audit error: ${String(e)}`));
    }

    this.emitTripStatus(trip, 'BOARDING');
    await this.routeDomainEvent('trip.boarding-started', {
      tripId: trip._id.toHexString(),
      operatorId: trip.operatorId?.toHexString(),
      busRegistration: trip.bus?.registrationNumber ?? 'Bus',
      status: 'BOARDING',
      boardingStartedAt: now.toISOString(),
    });

    return trip as any;
  }

  /**
   * Driver departs the station.
   * Lifecycle: BOARDING -> DEPARTED (DELAYED allowed).
   */
  async departTrip(tripId: string, driverOrActor: AuthenticatedUserActor | string): Promise<Trip & { _id: Types.ObjectId }> {
    const driverId = this.driverIdOf(driverOrActor);
    const actor = this.actorOf(driverOrActor);
    const trip = await this.assertDriverAssignedTrip(tripId, driverId);

    if (trip.status === 'DEPARTED' || trip.status === 'IN_TRANSIT') {
      return trip as any;
    }
    if (trip.status !== 'BOARDING' && trip.status !== 'DELAYED') {
      throw new ApiException(
        'VALIDATION_FAILED',
        `Trip must be in BOARDING status before it can depart. Current status: ${trip.status}.`,
      );
    }

    const hookResult = await this.tripStartHook.canStartTrip(tripId, driverId);
    if (!hookResult.allowed) {
      throw new ApiException('VALIDATION_FAILED', hookResult.reason ?? 'Pre-trip checklist required.');
    }

    const now = new Date();
    const prevStatus = trip.status;
    trip.status = 'DEPARTED';
    trip.departedAt = now;
    await this.saveWithEvent(trip, { status: 'DEPARTED', departedAt: now }, 'trip.departed', {
      tripId: trip._id.toHexString(),
      operatorId: trip.operatorId?.toHexString(),
      busRegistration: trip.bus?.registrationNumber ?? 'Bus',
      route: trip.route ?? '',
      status: 'DEPARTED',
      departedAt: now.toISOString(),
    });

    if (this.auditedChanges) {
      void this.auditedChanges
        .recordAudit({
          actor,
          action: 'trip.departed',
          entityType: 'trip',
          entityId: trip._id,
          operatorId: trip.operatorId,
          before: { status: prevStatus },
          after: { status: 'DEPARTED', departedAt: now.toISOString() },
        })
        .catch((e) => this.logger.warn(`Audit error: ${String(e)}`));
    }

    this.emitTripStatus(trip, 'DEPARTED');

    return trip as any;
  }

  /**
   * Driver starts running the trip / enters transit.
   * Lifecycle: BOARDING -> DEPARTED -> IN_TRANSIT
   */
  async startTrip(tripId: string, driverOrActor: AuthenticatedUserActor | string): Promise<Trip & { _id: Types.ObjectId }> {
    const driverId = this.driverIdOf(driverOrActor);
    const actor = this.actorOf(driverOrActor);
    const trip = await this.assertDriverAssignedTrip(tripId, driverId);

    if (trip.status === 'SCHEDULED') {
      throw new ApiException('VALIDATION_FAILED', 'Trip must be in boarding before it can depart.');
    }
    if (trip.status === 'CANCELLED' || trip.status === 'ARRIVED') {
      throw new ApiException('VALIDATION_FAILED', `Cannot start a trip in ${trip.status} status.`);
    }

    if (trip.status === 'BOARDING' || trip.status === 'DELAYED') {
      const hookResult = await this.tripStartHook.canStartTrip(tripId, driverId);
      if (!hookResult.allowed) {
        throw new ApiException('VALIDATION_FAILED', hookResult.reason ?? 'Pre-trip checklist required.');
      }
    }

    const now = new Date();
    const prevStatus = trip.status;
    trip.status = 'IN_TRANSIT';
    if (!trip.departedAt) {
      trip.departedAt = now;
    }
    await trip.save();

    if (this.auditedChanges) {
      void this.auditedChanges
        .recordAudit({
          actor,
          action: 'trip.started',
          entityType: 'trip',
          entityId: trip._id,
          operatorId: trip.operatorId,
          before: { status: prevStatus },
          after: { status: 'IN_TRANSIT', departedAt: trip.departedAt?.toISOString() },
        })
        .catch((e) => this.logger.warn(`Audit error: ${String(e)}`));
    }

    this.emitTripStatus(trip, 'IN_TRANSIT');
    await this.routeDomainEvent('trip.started', {
      tripId: trip._id.toHexString(),
      operatorId: trip.operatorId?.toHexString(),
      route: trip.route ?? '',
      departureText: trip.departureAt ? new Date(trip.departureAt).toISOString() : '',
      status: 'IN_TRANSIT',
    });

    return trip as any;
  }

  /**
   * Driver reports delay with reason plus mandatory proof (file or detailed note).
   */
  async delayTrip(
    tripId: string,
    driverOrActor: AuthenticatedUserActor | string,
    input: DelayTripInput,
  ): Promise<Trip & { _id: Types.ObjectId }> {
    const driverId = this.driverIdOf(driverOrActor);
    const actor = this.actorOf(driverOrActor);
    const trip = await this.assertDriverAssignedTrip(tripId, driverId);

    if (trip.status === 'CANCELLED' || trip.status === 'ARRIVED') {
      throw new ApiException('VALIDATION_FAILED', 'Cannot delay an ended or cancelled trip.');
    }
    if (!['SCHEDULED', 'BOARDING', 'DEPARTED', 'IN_TRANSIT', 'DELAYED'].includes(trip.status)) {
      throw new ApiException('VALIDATION_FAILED', `Cannot delay a trip in ${trip.status} status.`);
    }

    if (!input.delayMinutes || input.delayMinutes <= 0) {
      throw new ApiException('VALIDATION_FAILED', 'Delay minutes must be greater than zero.');
    }
    if (!input.reason || input.reason.trim() === '') {
      throw new ApiException('VALIDATION_FAILED', 'Please provide a reason for the delay.');
    }

    const hasProofFile = Boolean(input.proofFileIds && input.proofFileIds.length > 0);
    const hasProofNote = Boolean(input.proofNote && input.proofNote.trim().length > 0);
    if (!hasProofFile && !hasProofNote) {
      throw new ApiException(
        'VALIDATION_FAILED',
        'A proof (file attachment or proof note) is required when reporting a delay.',
      );
    }

    if (hasProofFile && input.proofFileIds) {
      await this.proofFiles.attach(input.proofFileIds, {
        type: 'trip-delay',
        id: trip._id,
        operatorId: trip.operatorId,
      });
    }

    const now = new Date();
    const prevStatus = trip.status;
    trip.status = 'DELAYED';
    trip.delayMinutes = input.delayMinutes;
    trip.delayReason = input.reason.trim();
    trip.delayedAt = now;
    await this.saveWithEvent(
      trip,
      { status: 'DELAYED', delayMinutes: input.delayMinutes, delayReason: input.reason.trim(), delayedAt: now },
      'trip.delayed',
      {
        tripId: trip._id.toHexString(),
        operatorId: trip.operatorId?.toHexString(),
        route: trip.route ?? '',
        departureText: trip.departureAt ? new Date(trip.departureAt).toISOString() : '',
        minutes: input.delayMinutes,
        delayMinutes: input.delayMinutes,
        reason: input.reason.trim(),
        status: 'DELAYED',
      },
    );

    if (this.auditedChanges) {
      void this.auditedChanges
        .recordAudit({
          actor,
          action: 'trip.delayed',
          entityType: 'trip',
          entityId: trip._id,
          operatorId: trip.operatorId,
          before: { status: prevStatus },
          after: { status: 'DELAYED', delayMinutes: input.delayMinutes, reason: input.reason.trim() },
        })
        .catch((e) => this.logger.warn(`Audit error: ${String(e)}`));
    }

    this.emitTripStatus(trip, 'DELAYED');

    return trip as any;
  }

  /**
   * Driver ends the trip upon arrival.
   * Atomic conditional update in transaction (Item 9, Contract C12):
   * status -> ARRIVED, arrivedAt UTC recorded, outbox event trip.arrived sent once.
   * Bookings CONFIRMED or PARTIALLY_CANCELLED -> COMPLETED.
   * Check-in results finalized (unchecked passengers become NO_SHOW).
   */
  async endTrip(tripId: string, driverOrActor: AuthenticatedUserActor | string): Promise<Trip & { _id: Types.ObjectId }> {
    const driverId = this.driverIdOf(driverOrActor);
    const actor = this.actorOf(driverOrActor);
    const trip = await this.assertDriverAssignedTrip(tripId, driverId);

    if (trip.status === 'CANCELLED') {
      throw new ApiException('VALIDATION_FAILED', 'A cancelled trip cannot be ended.');
    }
    if (trip.status === 'SCHEDULED' || trip.status === 'BOARDING') {
      throw new ApiException('VALIDATION_FAILED', 'Cannot end a trip that has not departed yet.');
    }
    if (trip.status === 'ARRIVED') {
      return trip as any;
    }

    const now = new Date();
    const tripObjectId = trip._id;

    let updatedTrip: Trip & { _id: Types.ObjectId } = trip;
    let shouldSendEvent = false;

    if (this.transactions) {
      const txResult = await this.transactions.run(async (session) => {
        const doc = await this.trips
          .findOneAndUpdate(
            {
              _id: tripObjectId,
              status: { $in: ['DEPARTED', 'IN_TRANSIT', 'DELAYED'] },
            },
            {
              $set: { status: 'ARRIVED', arrivedAt: now },
            },
            { new: true, session },
          )
          .lean<Trip & { _id: Types.ObjectId }>()
          .exec();

        if (!doc) {
          const current = await this.trips
            .findById(tripObjectId)
            .session(session)
            .lean<Trip & { _id: Types.ObjectId }>()
            .exec();
          if (current?.status === 'ARRIVED') {
            return { trip: current, alreadyArrived: true };
          }
          throw new ApiException('VALIDATION_FAILED', `Cannot end a trip in ${current?.status ?? 'unknown'} status.`);
        }

        await this.bookings.updateMany(
          {
            tripId: tripObjectId,
            status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED'] },
          },
          {
            $set: { status: 'COMPLETED' },
          },
          { session },
        );

        if (this.outbox) {
          // The worker routes this one event to the notices and the partner webhooks
          await recordTripEvent(
            this.outbox,
            this.trips.db,
            'trip.arrived',
            tripObjectId,
            {
              operatorId: doc.operatorId?.toHexString(),
              busRegistration: doc.bus?.registrationNumber ?? 'Bus',
              route: doc.route ?? '',
              departureText: doc.departureAt ? new Date(doc.departureAt).toISOString() : '',
              arrivedAt: now.toISOString(),
              status: 'ARRIVED',
            },
            session,
          );
        }

        return { trip: doc, alreadyArrived: false };
      });

      updatedTrip = txResult.trip;
      shouldSendEvent = !txResult.alreadyArrived;
    } else {
      if ((trip.status as string) === 'ARRIVED') {
        return trip as any;
      }
      trip.status = 'ARRIVED';
      trip.arrivedAt = now;
      await trip.save();
      await this.bookings.updateMany(
        {
          tripId: tripObjectId,
          status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED'] },
        },
        { $set: { status: 'COMPLETED' } },
      );
      updatedTrip = trip as any;
      shouldSendEvent = true;
    }

    if (shouldSendEvent) {
      if (this.auditedChanges) {
        void this.auditedChanges
          .recordAudit({
            actor,
            action: 'trip.ended',
            entityType: 'trip',
            entityId: tripObjectId,
            operatorId: updatedTrip.operatorId,
            before: { status: trip.status },
            after: { status: 'ARRIVED', arrivedAt: now.toISOString() },
          })
          .catch((e) => this.logger.warn(`Audit error: ${String(e)}`));
      }

      await this.checkInService.finalizeManifestResults(tripId);
      this.emitTripStatus(updatedTrip, 'ARRIVED');
      // With the outbox the event was recorded in the transaction above: routing it here as well
      // would tell every customer twice (two event ids)
      if (!(this.transactions && this.outbox)) await this.routeDomainEvent('trip.arrived', {
        tripId: tripObjectId.toHexString(),
        operatorId: updatedTrip.operatorId?.toHexString(),
        route: updatedTrip.route ?? '',
        departureText: updatedTrip.departureAt ? new Date(updatedTrip.departureAt).toISOString() : '',
        arrivedAt: now.toISOString(),
        status: 'ARRIVED',
      });
    }

    return updatedTrip;
  }

  /**
   * Writes the change and records its event on the outbox in one transaction, so the event exists
   * if and only if the change committed; the worker hands it to the event router (once) and to
   * the partner webhooks. Without the outbox wiring (unit tests) the change is saved and the
   * router is called directly, as before.
   */
  private async saveWithEvent(
    trip: HydratedDocument<Trip>,
    set: Record<string, unknown>,
    type: TripWebhookEvent,
    payload: Record<string, unknown>,
  ): Promise<void> {
    if (this.transactions && this.outbox) {
      const outbox = this.outbox;
      await this.transactions.run(async (session) => {
        await this.trips.updateOne({ _id: trip._id }, { $set: set }, { session }).exec();
        await recordTripEvent(outbox, this.trips.db, type, trip._id, payload, session);
      });
      return;
    }
    await trip.save();
    await this.routeDomainEvent(type, payload);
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

  /**
   * Hands a trip event to the notification router, with the customers of the trip's live
   * bookings (`customerIds`, the router's passenger audience); partner bookings are told by
   * their partner, not here.
   */
  private async routeDomainEvent(
    eventType: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    if (!this.eventRouter) return;
    const tripId =
      typeof payload.tripId === 'string' && Types.ObjectId.isValid(payload.tripId)
        ? payload.tripId
        : null;
    // The customers to tell (the router's passenger audience); a failed lookup tells staff only
    let customerIds: string[] = [];
    try {
      if (tripId) {
        const ids = await this.bookings
          .distinct('customerId', {
            tripId: new Types.ObjectId(tripId),
            status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED'] },
            channel: { $ne: 'PARTNER_API' },
          })
          .exec();
        customerIds = ids.map((id) => String(id));
      }
    } catch (err) {
      this.logger.warn(`Could not find the customers of trip ${tripId ?? '?'}: ${String(err)}`);
    }
    try {
      // Handed over without waiting: delivery never slows the driver's answer
      void this.eventRouter
        .handle({
          eventId: new Types.ObjectId().toHexString(),
          type: eventType,
          occurredAt: new Date().toISOString(),
          payload: { ...payload, customerIds },
          aggregateType: 'trip',
          aggregateId: tripId ?? '',
        })
        .catch((err: unknown) =>
          this.logger.warn(`Failed to dispatch router event ${eventType}: ${String(err)}`),
        );
    } catch (err) {
      this.logger.warn(`Failed to dispatch router event ${eventType}: ${String(err)}`);
    }
  }
}
