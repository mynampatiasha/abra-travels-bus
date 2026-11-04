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
import {
  SOS_MODEL,
  type SosAlert,
  type SosSeverity,
  type SosStatus,
} from './schemas/sos.schema';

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
      if (booking) {
        tripObjectId = booking.tripId;
        pnr = booking.pnr;
      }
    }

    if (!tripObjectId && input.tripId && Types.ObjectId.isValid(input.tripId)) {
      tripObjectId = new Types.ObjectId(input.tripId);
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
      raisedByName: 'Customer',
      contactPhone: '',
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

    // Trigger router event to notify emergency contacts via WhatsApp
    const primaryContact = await this.contacts.findOne({ customerId }).lean<EmergencyContact>().exec();
    this.routeDomainEvent('sos.raised', {
      sosId: alert._id.toHexString(),
      raisedBy: 'CUSTOMER',
      customerId: actor.userId,
      contactName: primaryContact?.name,
      contactPhone: primaryContact?.phone,
      emergencyContactName: primaryContact?.name,
      emergencyContactPhone: primaryContact?.phone,
      tripId: tripObjectId?.toHexString(),
    });

    return alert;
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
      raisedByName: trip.driverName ?? 'Driver',
      contactPhone: '',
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

    this.routeDomainEvent('sos.raised', {
      sosId: alert._id.toHexString(),
      raisedBy: 'DRIVER',
      driverId: actor.userId,
      driverName: trip.driverName ?? 'Driver',
      tripId: input.tripId,
      operatorId: trip.operatorId?.toHexString(),
    });

    return alert;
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

    alert.status = 'CANCELLED';
    alert.resolvedAt = new Date();
    alert.resolutionReason = 'Marked safe by user';
    await alert.save();

    this.livePublisher.toStaff('sos.updated', {
      alertId: sosId,
      status: 'CANCELLED',
    });

    return alert;
  }

  // ===== ADMIN SOS ACTIONS (AUDITED) =====

  async acknowledgeSos(
    sosId: string,
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
  ): Promise<SosAlert> {
    if (!Types.ObjectId.isValid(sosId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }
    const id = new Types.ObjectId(sosId);
    const existing = await this.sosAlerts.findById(id).lean<SosAlert & { _id: Types.ObjectId }>().exec();
    if (!existing) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }

    const updated = await this.auditedChanges.run<SosAlert & { _id: Types.ObjectId }>({
      actor,
      client,
      action: 'safety.sos.acknowledged',
      entityType: 'sos_alert',
      before: { status: existing.status },
      apply: async () => {
        const doc = await this.sosAlerts.findById(id).exec();
        if (!doc) throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
        doc.status = 'ACKNOWLEDGED';
        doc.acknowledgedAt = new Date();
        doc.acknowledgedBy = new Types.ObjectId(actor.userId);
        doc.acknowledgedByName = 'Staff';
        await doc.save();
        return doc as any;
      },
      describe: (rec) => ({ status: rec.status, alertNumber: rec.alertNumber }),
    });

    this.livePublisher.toStaff('sos.updated', { alertId: sosId, status: 'ACKNOWLEDGED' });
    return updated;
  }

  async addSosNote(
    sosId: string,
    actor: AuthenticatedUserActor,
    noteText: string,
    client: ClientRequestInfo,
  ): Promise<SosAlert> {
    if (!Types.ObjectId.isValid(sosId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }
    const id = new Types.ObjectId(sosId);
    const existing = await this.sosAlerts.findById(id).lean<SosAlert & { _id: Types.ObjectId }>().exec();
    if (!existing) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }

    return this.auditedChanges.run<SosAlert & { _id: Types.ObjectId }>({
      actor,
      client,
      action: 'safety.sos.note',
      entityType: 'sos_alert',
      before: { notesCount: existing.notes?.length ?? 0 },
      apply: async () => {
        const doc = await this.sosAlerts.findById(id).exec();
        if (!doc) throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
        doc.notes = doc.notes ?? [];
        doc.notes.push({
          authorId: new Types.ObjectId(actor.userId),
          authorName: 'Staff',
          note: noteText.trim(),
          createdAt: new Date(),
        });
        await doc.save();
        return doc as any;
      },
      describe: (rec) => ({ alertNumber: rec.alertNumber, note: noteText.trim() }),
    });
  }

  async escalateSos(
    sosId: string,
    actor: AuthenticatedUserActor,
    escalatedTo: string,
    client: ClientRequestInfo,
  ): Promise<SosAlert> {
    if (!Types.ObjectId.isValid(sosId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }
    const id = new Types.ObjectId(sosId);
    const existing = await this.sosAlerts.findById(id).lean<SosAlert & { _id: Types.ObjectId }>().exec();
    if (!existing) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }

    const updated = await this.auditedChanges.run<SosAlert & { _id: Types.ObjectId }>({
      actor,
      client,
      action: 'safety.sos.escalated',
      entityType: 'sos_alert',
      before: { status: existing.status },
      apply: async () => {
        const doc = await this.sosAlerts.findById(id).exec();
        if (!doc) throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
        doc.status = 'ESCALATED';
        doc.escalatedAt = new Date();
        doc.escalatedBy = new Types.ObjectId(actor.userId);
        doc.escalatedTo = escalatedTo.trim();
        await doc.save();
        return doc as any;
      },
      describe: (rec) => ({ status: rec.status, alertNumber: rec.alertNumber, escalatedTo }),
    });

    this.livePublisher.toStaff('sos.updated', { alertId: sosId, status: 'ESCALATED', escalatedTo });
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
    const existing = await this.sosAlerts.findById(id).lean<SosAlert & { _id: Types.ObjectId }>().exec();
    if (!existing) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }

    if (input.proofFileIds && input.proofFileIds.length > 0) {
      await this.proofFiles.attach(input.proofFileIds, {
        type: 'sos-resolve',
        id,
      });
    }

    const updated = await this.auditedChanges.run<SosAlert & { _id: Types.ObjectId }>({
      actor,
      client,
      action: 'safety.sos.resolved',
      entityType: 'sos_alert',
      before: { status: existing.status },
      apply: async () => {
        const doc = await this.sosAlerts.findById(id).exec();
        if (!doc) throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
        doc.status = 'RESOLVED';
        doc.resolvedAt = new Date();
        doc.resolvedBy = new Types.ObjectId(actor.userId);
        doc.resolvedByName = 'Staff';
        doc.resolutionReason = input.reason.trim();
        if (input.proofFileIds) doc.proofFileIds = input.proofFileIds;
        await doc.save();
        return doc as any;
      },
      describe: (rec) => ({ status: rec.status, alertNumber: rec.alertNumber, reason: input.reason }),
    });

    this.livePublisher.toStaff('sos.updated', { alertId: sosId, status: 'RESOLVED' });
    return updated;
  }

  async falseAlarmSos(
    sosId: string,
    actor: AuthenticatedUserActor,
    input: ResolveSosInput,
    client: ClientRequestInfo,
  ): Promise<SosAlert> {
    if (!Types.ObjectId.isValid(sosId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }
    const id = new Types.ObjectId(sosId);
    const existing = await this.sosAlerts.findById(id).lean<SosAlert & { _id: Types.ObjectId }>().exec();
    if (!existing) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }

    if (input.proofFileIds && input.proofFileIds.length > 0) {
      await this.proofFiles.attach(input.proofFileIds, {
        type: 'sos-false-alarm',
        id,
      });
    }

    const updated = await this.auditedChanges.run<SosAlert & { _id: Types.ObjectId }>({
      actor,
      client,
      action: 'safety.sos.false-alarm',
      entityType: 'sos_alert',
      before: { status: existing.status },
      apply: async () => {
        const doc = await this.sosAlerts.findById(id).exec();
        if (!doc) throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
        doc.status = 'FALSE_ALARM';
        doc.resolvedAt = new Date();
        doc.resolvedBy = new Types.ObjectId(actor.userId);
        doc.resolvedByName = 'Staff';
        doc.resolutionReason = input.reason.trim();
        if (input.proofFileIds) doc.proofFileIds = input.proofFileIds;
        await doc.save();
        return doc as any;
      },
      describe: (rec) => ({ status: rec.status, alertNumber: rec.alertNumber, reason: input.reason }),
    });

    this.livePublisher.toStaff('sos.updated', { alertId: sosId, status: 'FALSE_ALARM' });
    return updated;
  }

  async listSos(filters?: { status?: string; search?: string }): Promise<SosAlert[]> {
    const query: Record<string, unknown> = {};
    if (filters?.status) {
      query.status = filters.status.toUpperCase();
    }
    if (filters?.search) {
      query.$or = [
        { alertNumber: { $regex: filters.search, $options: 'i' } },
        { raisedByName: { $regex: filters.search, $options: 'i' } },
        { busRegistration: { $regex: filters.search, $options: 'i' } },
        { pnr: { $regex: filters.search, $options: 'i' } },
      ];
    }
    return this.sosAlerts.find(query).sort({ createdAt: -1 }).limit(100).lean<SosAlert[]>().exec();
  }

  async getSosById(sosId: string): Promise<SosAlert> {
    if (!Types.ObjectId.isValid(sosId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }
    const alert = await this.sosAlerts.findById(new Types.ObjectId(sosId)).lean<SosAlert>().exec();
    if (!alert) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'SOS alert not found.');
    }
    return alert;
  }

  // ===== EMERGENCY CONTACTS =====

  async getContacts(customerId: string): Promise<EmergencyContact[]> {
    if (!Types.ObjectId.isValid(customerId)) return [];
    return this.contacts.find({ customerId: new Types.ObjectId(customerId) }).lean<EmergencyContact[]>().exec();
  }

  async addContact(customerId: string, input: EmergencyContactInput): Promise<EmergencyContact> {
    const cOid = new Types.ObjectId(customerId);
    const count = await this.contacts.countDocuments({ customerId: cOid });
    if (count >= 5) {
      throw new ApiException('VALIDATION_FAILED', 'You can save at most 5 emergency contacts.');
    }

    return this.contacts.create({
      customerId: cOid,
      name: input.name.trim(),
      phone: input.phone.trim(),
      relationship: input.relationship.trim(),
      isPrimary: input.isPrimary ?? (count === 0),
    });
  }

  async deleteContact(customerId: string, contactId: string): Promise<{ success: boolean }> {
    if (!Types.ObjectId.isValid(contactId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Contact not found.');
    }
    await this.contacts.deleteOne({
      _id: new Types.ObjectId(contactId),
      customerId: new Types.ObjectId(customerId),
    });
    return { success: true };
  }

  private routeDomainEvent(eventType: string, payload: Record<string, unknown>) {
    if (!this.eventRouter) return;
    try {
      void this.eventRouter.handle({
        eventId: new Types.ObjectId().toHexString(),
        type: eventType,
        occurredAt: new Date(),
        payload,
        aggregateType: 'sos',
        aggregateId: (payload.sosId as string) ?? '',
      } as any);
    } catch (err) {
      this.logger.warn(`Failed to dispatch router event ${eventType}: ${String(err)}`);
    }
  }
}
