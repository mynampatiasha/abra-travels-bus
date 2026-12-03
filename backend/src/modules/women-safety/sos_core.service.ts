import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { BOOKING_MODEL, type BookingRow } from '../bookings/bookings_customer.service';
import { ProofFilesService } from '../files/files_core.service';
import { EventRouter } from '../notifications/event_router_core.service';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import { LivePublisher } from '../realtime/live_updates_channel.service';
import { TRIP_MODEL, type Trip } from '../trips/schemas/trip.schema';
import { EMERGENCY_CONTACT_MODEL, type EmergencyContact } from './schemas/emergency-contact.schema';
import { SAFETY_SETTINGS_MODEL, type SafetySettings } from './schemas/safety-settings.schema';
import {
  SOS_MODEL,
  type SosAlert,
  type SosSeverity,
  type SosStatus,
} from './schemas/sos.schema';

import { withSosDetails, type SosDetails } from './sos_details';

export interface RaiseCustomerSosInput {
  bookingId?: string;
  tripId?: string;
  latitude?: number;
  longitude?: number;
  address?: string;
  reason?: string;
  severity?: SosSeverity;
}

export interface RaiseDriverSosInput {
  tripId: string;
  latitude?: number;
  longitude?: number;
  address?: string;
  reason: string;
  severity?: SosSeverity;
}

export interface ResolveSosInput {
  reason: string;
  proofFileIds?: string[];
}

export interface EmergencyContactInput {
  name: string;
  phone: string;
  relationship: string;
  isPrimary?: boolean;
}

@Injectable()
export class SosCoreService {
  private readonly logger = new Logger(SosCoreService.name);

  constructor(
    @InjectModel(SOS_MODEL) private readonly sosAlerts: Model<SosAlert>,
    @InjectModel(EMERGENCY_CONTACT_MODEL) private readonly contacts: Model<EmergencyContact>,
    @InjectModel(TRIP_MODEL) private readonly trips: Model<Trip>,
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
    private readonly auditedChanges: AuditedChangeRunner,
    private readonly proofFiles: ProofFilesService,
    private readonly livePublisher: LivePublisher,
    @Optional() private readonly eventRouter?: EventRouter,
    @Optional() @InjectModel(SAFETY_SETTINGS_MODEL) private readonly safetySettings?: Model<SafetySettings>,
  ) {}

  /**
   * C15 contract for Phase 7 (dashboard): Count of open SOS cases.
   */
  async getOpenSosCount(): Promise<number> {
    return this.sosAlerts.countDocuments({
      status: { $in: ['TRIGGERED', 'ACKNOWLEDGED', 'ESCALATED'] },
    });
  }

  private generateAlertNumber(): string {
    const year = new Date().getFullYear();
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `SOS-${year}-${rand}`;
  }

  /** The real name and phone of who raised the alert; empty rather than made up. */
  private async raiserOf(userId: Types.ObjectId, fallbackName: string): Promise<{ raisedByName: string; contactPhone: string }> {
    try {
      const user = await this.trips.db
        .collection<{ name?: string; phone?: string }>('users')
        .findOne({ _id: userId }, { projection: { name: 1, phone: 1 } });
      return { raisedByName: user?.name || fallbackName, contactPhone: user?.phone ?? '' };
    } catch (error) {
      // An SOS is never held back because the profile could not be read
      this.logger.warn(`Could not read the SOS raiser: ${error instanceof Error ? error.message : 'error'}`);
      return { raisedByName: fallbackName, contactPhone: '' };
    }
  }

  /** The board's list, with route, operator, driver and bus position. */
  async listWithDetails(filters?: { status?: SosStatus | string; severity?: SosSeverity; search?: string }): Promise<(SosAlert & SosDetails)[]> {
    return withSosDetails(this.trips.db, await this.listSos(filters));
  }

  /** The operator's own alerts, newest first, without the passenger's phone number. */
  async listOperatorSos(operatorIds: readonly string[]): Promise<Array<Record<string, unknown>>> {
    const ids = operatorIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
    if (ids.length === 0) return [];
    const alerts = await this.sosAlerts
      .find({ operatorId: { $in: ids } })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean<SosAlert[]>()
      .exec();
    return (await withSosDetails(this.trips.db, alerts)).map((a) => ({
      id: a.id,
      alertNumber: a.alertNumber,
      status: a.status,
      severity: a.severity,
      raisedBy: a.raisedBy,
      customer: a.raisedByName,
      trip: a.busRegistration,
      route: a.route,
      note: a.reason,
      at: a.createdAt ? new Date(a.createdAt).toISOString() : undefined,
      latitude: a.latitude ?? a.busLatitude,
      longitude: a.longitude ?? a.busLongitude,
      driverName: a.driverName,
      driverPhone: a.driverPhone,
    }));
  }

  // ===== CUSTOMER SOS =====

  async raiseCustomerSos(
    actor: AuthenticatedUserActor,
    input: RaiseCustomerSosInput,
  ): Promise<SosAlert> {
    const customerId = new Types.ObjectId(actor.userId);
    let tripObjectId: Types.ObjectId | undefined;
    let bookingObjectId: Types.ObjectId | undefined;
    let pnr: string | undefined;
    let operatorId: Types.ObjectId | undefined;
    let busReg: string | undefined;

    if (input.bookingId && Types.ObjectId.isValid(input.bookingId)) {
      bookingObjectId = new Types.ObjectId(input.bookingId);
      const booking = await this.bookings.findById(bookingObjectId).lean<BookingRow>().exec();
      if (!booking) {
        throw new ApiException('RESOURCE_NOT_FOUND', 'Booking not found.');
      }
      if (actor.userType !== 'STAFF' && booking.customerId.toHexString() !== actor.userId) {
        throw new ApiException('PERMISSION_DENIED', 'This booking does not belong to you.');
      }
      tripObjectId = booking.tripId;
      pnr = booking.pnr;
    }

    if (!tripObjectId && input.tripId && Types.ObjectId.isValid(input.tripId)) {
      tripObjectId = new Types.ObjectId(input.tripId);
      if (actor.userType !== 'STAFF') {
        const customerBooking = await this.bookings
          .findOne({
            customerId,
            tripId: tripObjectId,
            status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED'] },
          })
          .lean<BookingRow & { _id: Types.ObjectId }>()
          .exec();
        if (customerBooking) {
          bookingObjectId = customerBooking._id;
          pnr = customerBooking.pnr;
        } else {
          throw new ApiException('PERMISSION_DENIED', 'You do not have an active booking on this trip.');
        }
      }
    }

    if (tripObjectId) {
      const trip = await this.trips.findById(tripObjectId).lean<Trip>().exec();
      if (trip) {
        operatorId = trip.operatorId;
        busReg = trip.bus?.registrationNumber;
      }
    }

    const alertNumber = this.generateAlertNumber();
    const alert = await this.sosAlerts.create({
      alertNumber,
      tripId: tripObjectId,
      bookingId: bookingObjectId,
      pnr,
      operatorId,
      busRegistration: busReg,
      raisedBy: 'CUSTOMER',
      raisedById: customerId,
      ...(await this.raiserOf(customerId, 'Customer')),
      latitude: input.latitude,
      longitude: input.longitude,
      address: input.address,
      reason: input.reason ?? 'Emergency SOS raised by passenger',
      severity: input.severity ?? 'CRITICAL',
      status: 'TRIGGERED',
    });

    // Realtime live notify staff and operator
    const payload = {
      alertId: alert._id.toHexString(),
      alertNumber,
      tripId: tripObjectId?.toHexString(),
      raisedBy: 'CUSTOMER',
      severity: alert.severity,
      status: 'TRIGGERED',
      createdAt: alert.createdAt?.toISOString(),
    };
    this.livePublisher.toStaff('sos.triggered', payload);
    if (operatorId) {
      this.livePublisher.toOperator(operatorId.toHexString(), 'sos.triggered', payload);
    }

    // One alert, one notice for staff, owner and driver; one message for each saved contact
    const findContacts = this.contacts.find({ customerId });
    const allContacts: EmergencyContact[] = findContacts?.lean
      ? await findContacts.lean<EmergencyContact[]>().exec()
      : ((await findContacts) ?? []);
    const raised = { ...(await this.eventDetails(alert)), customerId: actor.userId };
    (allContacts.length > 0 ? allContacts : [undefined]).forEach((contact, index) => {
      this.routeDomainEvent('sos.raised', {
        ...raised,
        ...(contact ? { emergencyContactName: contact.name, emergencyContactPhone: contact.phone } : {}),
        ...(index > 0 ? { extraContact: true } : {}),
      });
    });

    if (this.auditedChanges) {
      void this.auditedChanges
        .recordAudit({
          actor,
          action: 'safety.sos.raised',
          entityType: 'sos_alert',
          entityId: alert._id,
          operatorId,
          before: {},
          after: {
            alertId: alert._id.toHexString(),
            alertNumber,
            tripId: tripObjectId?.toHexString(),
            raisedBy: 'CUSTOMER',
            severity: alert.severity,
            status: 'TRIGGERED',
          },
        })
        .catch(() => {});
    }

    const docObj = (alert as any).toObject ? (alert as any).toObject() : alert;
    return {
      ...docObj,
      id: alert._id.toHexString(),
      alertId: alert._id.toHexString(),
      // Saved contacts a message was asked for above. Not proof that it arrived.
      emergencyContactCount: allContacts?.length ?? 0,
    } as any;
  }

  // ===== DRIVER SOS =====

  async raiseDriverSos(
    actor: AuthenticatedUserActor,
    input: RaiseDriverSosInput,
  ): Promise<SosAlert> {
    if (!Types.ObjectId.isValid(input.tripId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }
    const tripObjectId = new Types.ObjectId(input.tripId);
    const trip = await this.trips.findById(tripObjectId).lean<Trip>().exec();
    if (!trip) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip not found.');
    }

    const alertNumber = this.generateAlertNumber();
    const alert = await this.sosAlerts.create({
      alertNumber,
      tripId: tripObjectId,
      operatorId: trip.operatorId,
      busRegistration: trip.bus?.registrationNumber ?? 'Bus',
      raisedBy: 'DRIVER',
      raisedById: new Types.ObjectId(actor.userId),
      ...(await this.raiserOf(new Types.ObjectId(actor.userId), trip.driverName ?? 'Driver')),
      latitude: input.latitude,
      longitude: input.longitude,
      address: input.address,
      reason: input.reason,
      severity: input.severity ?? 'CRITICAL',
      status: 'TRIGGERED',
    });

    const payload = {
      alertId: alert._id.toHexString(),
      alertNumber,
      tripId: input.tripId,
      raisedBy: 'DRIVER',
      severity: alert.severity,
      status: 'TRIGGERED',
      createdAt: alert.createdAt?.toISOString(),
    };
    this.livePublisher.toStaff('sos.triggered', payload);
    if (trip.operatorId) {
      this.livePublisher.toOperator(trip.operatorId.toHexString(), 'sos.triggered', payload);
    }

    this.routeDomainEvent('sos.raised', await this.eventDetails(alert));

    if (this.auditedChanges) {
      void this.auditedChanges
        .recordAudit({
          actor,
          action: 'safety.sos.raised',
          entityType: 'sos_alert',
          entityId: alert._id,
          operatorId: trip.operatorId,
          before: {},
          after: {
            alertId: alert._id.toHexString(),
            alertNumber,
            tripId: input.tripId,
            raisedBy: 'DRIVER',
            severity: alert.severity,
            status: 'TRIGGERED',
          },
        })
        .catch(() => {});
    }

    const docObj = (alert as any).toObject ? (alert as any).toObject() : alert;
    return {
      ...docObj,
      id: alert._id.toHexString(),
      alertId: alert._id.toHexString(),
    } as any;
  }

  // ===== "I AM SAFE" / CANCEL SOS =====

  async cancelSos(sosId: string, actor: AuthenticatedUserActor): Promise<SosAlert> {
    if (!Types.ObjectId.isValid(sosId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }
    const alert = await this.sosAlerts.findById(new Types.ObjectId(sosId)).exec();
    if (!alert) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }

    if (actor.userType !== 'STAFF' && alert.raisedById.toHexString() !== actor.userId) {
      throw new ApiException('PERMISSION_DENIED', 'Only the user who raised the SOS can cancel it.');
    }

    const prevStatus = alert.status;
    alert.status = 'CANCELLED';
    alert.resolvedAt = new Date();
    alert.resolutionReason = 'Marked safe by user';
    await alert.save();

    this.livePublisher.toStaff('sos.updated', {
      alertId: sosId,
      status: 'CANCELLED',
    });

    if (this.auditedChanges) {
      void this.auditedChanges
        .recordAudit({
          actor,
          action: 'safety.sos.safe',
          entityType: 'sos_alert',
          entityId: alert._id,
          operatorId: alert.operatorId,
          before: { status: prevStatus },
          after: { status: 'CANCELLED', resolutionReason: 'Marked safe by user' },
        })
        .catch(() => {});
    }

    const docObj = (alert as any).toObject ? (alert as any).toObject() : alert;
    return {
      ...docObj,
      id: alert._id.toHexString(),
      alertId: alert._id.toHexString(),
    } as any;
  }

  // ===== ADMIN SOS ACTIONS (AUDITED) =====

  async acknowledgeSos(
    sosId: string,
    actor: AuthenticatedUserActor,
    client?: ClientRequestInfo,
  ): Promise<SosAlert> {
    if (!Types.ObjectId.isValid(sosId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }
    const id = new Types.ObjectId(sosId);
    const existing = await this.getSosById(sosId);

    const now = new Date();
    const updated = await this.auditedChanges.run<SosAlert & { _id: Types.ObjectId }>({
      actor,
      client: client ?? { ip: '127.0.0.1', userAgent: '' },
      action: 'safety.sos.acknowledged',
      entityType: 'sos_alert',
      operatorIdOf: (r) => existing.operatorId,
      before: { status: existing.status },
      describe: () => ({ status: 'ACKNOWLEDGED', acknowledgedAt: now.toISOString() }),
      apply: async (session) => {
        const doc = await this.sosAlerts.findOneAndUpdate(
          { _id: id, status: 'TRIGGERED' },
          {
            $set: {
              status: 'ACKNOWLEDGED',
              acknowledgedAt: now,
              acknowledgedBy: new Types.ObjectId(actor.userId),
              acknowledgedByName: 'Staff Member',
            },
          },
          { new: true, session },
        ).exec();
        if (!doc) {
          throw new ApiException('INVALID_STATE_TRANSITION', 'This SOS alert was already closed or not found.');
        }
        return doc as any;
      },
    });

    this.livePublisher.toStaff('sos.updated', {
      alertId: sosId,
      status: 'ACKNOWLEDGED',
      acknowledgedAt: now.toISOString(),
    });

    await this.tellRaiser(updated, 'ACKNOWLEDGED');

    return updated;
  }

  async escalateSos(
    sosId: string,
    actor: AuthenticatedUserActor,
    clientOrTarget: any,
    targetOrClient?: any,
  ): Promise<SosAlert> {
    if (!Types.ObjectId.isValid(sosId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }
    const id = new Types.ObjectId(sosId);
    const existing = await this.getSosById(sosId);

    const escalatedTo: string = typeof clientOrTarget === 'string' ? clientOrTarget : (targetOrClient ?? 'Safety Team');
    const client: ClientRequestInfo = typeof clientOrTarget === 'object' ? clientOrTarget : (targetOrClient ?? { ip: '127.0.0.1', userAgent: '' });

    const now = new Date();
    const updated = await this.auditedChanges.run<SosAlert & { _id: Types.ObjectId }>({
      actor,
      client,
      action: 'safety.sos.escalated',
      entityType: 'sos_alert',
      operatorIdOf: () => existing.operatorId,
      before: { status: existing.status },
      describe: () => ({ status: 'ESCALATED', escalatedTo, escalatedAt: now.toISOString() }),
      apply: async (session) => {
        const doc = await this.sosAlerts.findOneAndUpdate(
          { _id: id, status: { $in: ['TRIGGERED', 'ACKNOWLEDGED'] } },
          {
            $set: {
              status: 'ESCALATED',
              escalatedAt: now,
              escalatedTo: escalatedTo.trim(),
            },
          },
          { new: true, session },
        ).exec();
        if (!doc) {
          throw new ApiException('INVALID_STATE_TRANSITION', 'This SOS alert was already closed or not found.');
        }
        return doc as any;
      },
    });
    await this.tellRaiser(updated, 'ESCALATED');
    return updated;
  }

  async resolveSos(
    sosId: string,
    actor: AuthenticatedUserActor,
    input: ResolveSosInput,
    client: ClientRequestInfo,
  ): Promise<SosAlert> {
    if (!Types.ObjectId.isValid(sosId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }
    const id = new Types.ObjectId(sosId);
    const existing = await this.getSosById(sosId);

    const now = new Date();
    const updated = await this.auditedChanges.run<SosAlert & { _id: Types.ObjectId }>({
      actor,
      client,
      action: 'safety.sos.resolved',
      entityType: 'sos_alert',
      operatorIdOf: () => existing.operatorId,
      before: { status: existing.status },
      describe: () => ({ status: 'RESOLVED', resolutionReason: (input.reason ?? '').trim(), resolvedAt: now.toISOString() }),
      apply: async (session) => {
        if (input.proofFileIds && input.proofFileIds.length > 0) {
          await this.proofFiles.attach(
            input.proofFileIds,
            {
              type: 'sos-resolve',
              id,
              operatorId: existing.operatorId,
            },
            session,
          );
        }

        const doc = await this.sosAlerts.findOneAndUpdate(
          { _id: id, status: { $in: ['TRIGGERED', 'ACKNOWLEDGED', 'ESCALATED'] } },
          {
            $set: {
              status: 'RESOLVED',
              resolvedAt: now,
              resolvedById: new Types.ObjectId(actor.userId),
              resolutionReason: (input.reason ?? '').trim(),
              proofFileIds: input.proofFileIds ?? [],
            },
          },
          { new: true, session },
        ).exec();
        if (!doc) {
          throw new ApiException('INVALID_STATE_TRANSITION', 'This SOS alert was already closed or not found.');
        }
        return doc as any;
      },
    });

    this.livePublisher.toStaff('sos.updated', {
      alertId: sosId,
      status: 'RESOLVED',
      resolvedAt: now.toISOString(),
    });

    await this.tellRaiser(updated, 'RESOLVED');

    return updated;
  }

  async markFalseAlarm(
    sosId: string,
    actor: AuthenticatedUserActor,
    input: ResolveSosInput,
    client: ClientRequestInfo,
  ): Promise<SosAlert> {
    if (!Types.ObjectId.isValid(sosId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }
    const id = new Types.ObjectId(sosId);
    const existing = await this.getSosById(sosId);

    const now = new Date();
    const updated = await this.auditedChanges.run<SosAlert & { _id: Types.ObjectId }>({
      actor,
      client,
      action: 'safety.sos.false-alarm',
      entityType: 'sos_alert',
      operatorIdOf: () => existing.operatorId,
      before: { status: existing.status },
      describe: () => ({ status: 'FALSE_ALARM', resolutionReason: (input.reason ?? '').trim(), resolvedAt: now.toISOString() }),
      apply: async (session) => {
        if (input.proofFileIds && input.proofFileIds.length > 0) {
          await this.proofFiles.attach(
            input.proofFileIds,
            {
              type: 'sos-false-alarm',
              id,
              operatorId: existing.operatorId,
            },
            session,
          );
        }

        const doc = await this.sosAlerts.findOneAndUpdate(
          { _id: id, status: { $in: ['TRIGGERED', 'ACKNOWLEDGED', 'ESCALATED'] } },
          {
            $set: {
              status: 'FALSE_ALARM',
              resolvedAt: now,
              resolvedById: new Types.ObjectId(actor.userId),
              resolutionReason: (input.reason ?? '').trim(),
              proofFileIds: input.proofFileIds ?? [],
            },
          },
          { new: true, session },
        ).exec();
        if (!doc) {
          throw new ApiException('INVALID_STATE_TRANSITION', 'This SOS alert was already closed or not found.');
        }
        return doc as any;
      },
    });

    this.livePublisher.toStaff('sos.updated', {
      alertId: sosId,
      status: 'FALSE_ALARM',
    });

    await this.tellRaiser(updated, 'FALSE_ALARM');

    return updated;
  }

  async addNote(
    sosId: string,
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    noteText: string,
  ): Promise<SosAlert> {
    if (!Types.ObjectId.isValid(sosId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }
    const id = new Types.ObjectId(sosId);
    const existing = await this.getSosById(sosId);

    const newNote = {
      id: new Types.ObjectId().toHexString(),
      authorId: new Types.ObjectId(actor.userId),
      authorName: 'Safety Officer',
      note: noteText.trim(),
      createdAt: new Date(),
    };

    return this.auditedChanges.run<SosAlert & { _id: Types.ObjectId }>({
      actor,
      client,
      action: 'safety.sos.note',
      entityType: 'sos_alert',
      operatorIdOf: () => existing.operatorId,
      before: { notesCount: existing.notes?.length ?? 0 },
      describe: () => ({ notesCount: (existing.notes?.length ?? 0) + 1, note: noteText.trim() }),
      apply: async () => {
        const doc = await this.sosAlerts.findByIdAndUpdate(
          id,
          {
            $push: { notes: newNote },
          },
          { new: true },
        ).exec();
        if (!doc) throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
        return doc as any;
      },
    });
  }

  async listSos(filters?: {
    status?: SosStatus | string;
    severity?: SosSeverity;
    search?: string;
  }): Promise<SosAlert[]> {
    return this.listAdminSos(filters as any);
  }

  async addSosNote(
    sosId: string,
    actor: AuthenticatedUserActor,
    noteText: string,
    client: ClientRequestInfo,
  ): Promise<SosAlert> {
    return this.addNote(sosId, actor, client, noteText);
  }

  async falseAlarmSos(
    sosId: string,
    actor: AuthenticatedUserActor,
    body: { reason: string; proofFileIds?: string[] },
    client: ClientRequestInfo,
  ): Promise<SosAlert> {
    return this.markFalseAlarm(sosId, actor, body, client);
  }

  async listAdminSos(filters?: {
    status?: SosStatus;
    severity?: SosSeverity;
    search?: string;
  }): Promise<SosAlert[]> {
    const query: Record<string, unknown> = {};
    if (filters?.status) {
      query.status = filters.status;
    }
    if (filters?.severity) {
      query.severity = filters.severity;
    }
    if (filters?.search) {
      query.$or = [
        { alertNumber: { $regex: filters.search, $options: 'i' } },
        { busRegistration: { $regex: filters.search, $options: 'i' } },
        { pnr: { $regex: filters.search, $options: 'i' } },
        { raisedByName: { $regex: filters.search, $options: 'i' } },
      ];
    }
    return this.sosAlerts.find(query).sort({ createdAt: -1 }).limit(100).lean<SosAlert[]>().exec();
  }

  async getSosById(sosId: string): Promise<SosAlert> {
    if (!Types.ObjectId.isValid(sosId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }
    const alert = await this.sosAlerts.findById(new Types.ObjectId(sosId)).exec();
    if (!alert) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }
    if ((alert as any)._id) {
      (alert as any).id = typeof (alert as any)._id.toHexString === 'function' ? (alert as any)._id.toHexString() : (alert as any)._id;
      (alert as any).alertId = typeof (alert as any)._id.toHexString === 'function' ? (alert as any)._id.toHexString() : (alert as any)._id;
    }
    return alert as any;
  }

  // ===== BACKGROUND OVERDUE & ESCALATION WORKER CHECK (Item 19) =====

  async escalateOverdueSos(now = new Date()): Promise<{ checked: number; overdue: number; escalated: number }> {
    let acknowledgeMinutes = 2;
    let escalateMinutes = 5;
    let policeNum = '112';
    let safetyTeamContacts: string[] = [];

    if (this.safetySettings) {
      const doc = await this.safetySettings.findOne({ key: 'global_safety_settings' }).lean<SafetySettings>().exec();
      if (doc) {
        acknowledgeMinutes = doc.acknowledgeWithinMinutes ?? 2;
        escalateMinutes = doc.escalateAfterMinutes ?? 5;
        policeNum = doc.policeNumber ?? '112';
        safetyTeamContacts = (doc.safetyTeam ?? []).filter((m) => m.active).map((m) => m.phone);
      }
    }

    const ackDeadline = new Date(now.getTime() - acknowledgeMinutes * 60 * 1000);
    const escDeadline = new Date(now.getTime() - escalateMinutes * 60 * 1000);

    const toEscalate = await this.sosAlerts.find({
      status: { $in: ['TRIGGERED', 'ACKNOWLEDGED'] },
      createdAt: { $lte: escDeadline },
    }).exec();

    let escalatedCount = 0;
    for (const alert of toEscalate) {
      if (alert.status !== 'ESCALATED') {
        alert.status = 'ESCALATED';
        alert.escalatedAt = now;
        alert.escalatedTo = `Police (${policeNum}) & Safety Team`;
        await alert.save();
        escalatedCount++;

        const payload = {
          alertId: alert._id.toHexString(),
          alertNumber: alert.alertNumber,
          status: 'ESCALATED',
          policeNumber: policeNum,
          safetyTeamContacts,
        };
        this.livePublisher.toStaff('sos.updated', payload);
        this.routeDomainEvent('sos.escalated', { ...(await this.eventDetails(alert)), ...payload });
      }
    }

    const toOverdue = await this.sosAlerts.find({
      status: 'TRIGGERED',
      createdAt: { $lte: ackDeadline },
    }).exec();

    let overdueCount = 0;
    for (const alert of toOverdue) {
      overdueCount++;
      this.livePublisher.toStaff('sos.overdue', {
        alertId: alert._id.toHexString(),
        alertNumber: alert.alertNumber,
      });
    }

    return {
      checked: toEscalate.length + toOverdue.length,
      overdue: overdueCount,
      escalated: escalatedCount,
    };
  }

  // ===== EMERGENCY CONTACTS =====

  async getContacts(customerId: string): Promise<EmergencyContact[]> {
    if (!Types.ObjectId.isValid(customerId)) return [];
    return this.contacts.find({ customerId: new Types.ObjectId(customerId) }).lean<EmergencyContact[]>().exec();
  }

  async addContact(
    customerId: string,
    input: EmergencyContactInput,
    actor?: AuthenticatedUserActor,
  ): Promise<EmergencyContact> {
    const cOid = new Types.ObjectId(customerId);
    const count = await this.contacts.countDocuments({ customerId: cOid });
    if (count >= 5) {
      throw new ApiException('VALIDATION_FAILED', 'You can save at most 5 emergency contacts.');
    }

    const contact = await this.contacts.create({
      customerId: cOid,
      name: input.name.trim(),
      phone: input.phone.trim(),
      relationship: input.relationship.trim(),
      isPrimary: input.isPrimary ?? (count === 0),
    });

    if (this.auditedChanges && actor) {
      void this.auditedChanges
        .recordAudit({
          actor,
          action: 'safety.contact.added',
          entityType: 'emergency_contact',
          entityId: contact._id,
          before: {},
          after: {
            customerId,
            contactName: contact.name,
            contactPhone: contact.phone,
          },
        })
        .catch(() => {});
    }

    return contact;
  }

  async deleteContact(
    customerId: string,
    contactId: string,
    actor?: AuthenticatedUserActor,
  ): Promise<{ success: boolean }> {
    if (!Types.ObjectId.isValid(contactId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Contact not found.');
    }
    const cId = new Types.ObjectId(contactId);
    const existing = await this.contacts
      .findOne({
        _id: cId,
        customerId: new Types.ObjectId(customerId),
      })
      .lean<EmergencyContact>()
      .exec();
    if (!existing) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Contact not found.');
    }

    await this.contacts.deleteOne({ _id: cId });

    if (this.auditedChanges && actor) {
      void this.auditedChanges
        .recordAudit({
          actor,
          action: 'safety.contact.deleted',
          entityType: 'emergency_contact',
          entityId: cId,
          before: { name: existing.name, phone: existing.phone },
          after: {},
        })
        .catch(() => {});
    }

    return { success: true };
  }

  /** What the notification rules read. Never fails: an SOS is told even with parts missing. */
  private async eventDetails(alert: SosAlert & { _id?: Types.ObjectId }): Promise<Record<string, unknown>> {
    let route = '';
    let driverId: string | undefined;
    try {
      const trip = alert.tripId ? await this.trips.findById(alert.tripId).lean<Trip>().exec() : null;
      route = trip?.route ?? '';
      driverId = trip?.driverId?.toString();
    } catch (error) {
      this.logger.warn(`Could not read the SOS trip: ${error instanceof Error ? error.message : 'error'}`);
    }
    const located = alert.latitude !== undefined && alert.longitude !== undefined;
    const id = alert._id?.toString();
    return {
      sosId: id,
      alertNumber: alert.alertNumber,
      raisedBy: alert.raisedBy,
      raisedById: alert.raisedById?.toString(),
      raisedByName: alert.raisedByName,
      customerName: alert.raisedByName,
      contactName: alert.raisedByName,
      contactPhone: alert.contactPhone,
      operatorId: alert.operatorId?.toString(),
      driverId,
      tripId: alert.tripId?.toString(),
      route,
      busRegistration: alert.busRegistration ?? '',
      note: alert.reason ?? '',
      // The place the phone reported; no link is made up when it reported none
      trackingUrl: located
        ? `https://maps.google.com/?q=${alert.latitude},${alert.longitude}`
        : 'not available',
    };
  }

  private async tellRaiser(alert: SosAlert & { _id?: Types.ObjectId }, status: SosStatus): Promise<void> {
    const labels: Partial<Record<SosStatus, string>> = {
      ACKNOWLEDGED: 'acknowledged',
      ESCALATED: 'escalated',
      RESOLVED: 'resolved',
      FALSE_ALARM: 'closed as a false alarm',
    };
    this.routeDomainEvent('sos.updated', {
      ...(await this.eventDetails(alert)),
      status,
      statusLabel: labels[status] ?? status.toLowerCase(),
    });
  }

  private routeDomainEvent(eventType: string, payload: Record<string, unknown>) {
    if (!this.eventRouter) {
      this.logger.error(`No event router: nobody was told about ${eventType}`);
      return;
    }
    const failed = (err: unknown) =>
      this.logger.warn(`Failed to dispatch router event ${eventType}: ${String(err)}`);
    try {
      void Promise.resolve(
        this.eventRouter.handle({
          eventId: new Types.ObjectId().toHexString(),
          type: eventType,
          occurredAt: new Date(),
          payload,
          aggregateType: 'sos',
          aggregateId: (payload.sosId as string) ?? '',
        } as any),
      ).catch(failed);
    } catch (err) {
      failed(err);
    }
  }
}
