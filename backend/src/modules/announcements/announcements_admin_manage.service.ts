import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type ClientSession, type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { escapeRegExp, skipOf } from '../../common/pipes/list-query';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { DomainEventHandlerRegistry, type DomainEventHandler } from '../../events/domain-event-handler.registry';
import { type DomainEventMessage } from '../../events/domain-event.types';
import { OutboxService } from '../../events/outbox.service';
import { TransactionRunner } from '../../database/transaction-runner.service';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import { NotificationDispatcher } from '../notifications/services/notification-dispatcher.service';
import {
  MESSAGE_MODEL,
  MessageSenderService,
  type Message,
  type MessageStatus,
} from '../messages/messages_admin_manage.service';
import {
  NOTIFICATION_MODEL,
  type Notification,
  type DeliveryChannel,
} from '../notifications/schemas/notification.schema';
import { LivePublisher } from '../realtime/live_updates_channel.service';
import {
  ANNOUNCEMENT_MODEL,
  type Announcement,
  type AnnouncementStatus,
} from './schemas/announcement.schema';
import { USER_MODEL, type User } from '../users/schemas/user.schema';
import { OPERATOR_MODEL, type Operator } from '../operators/schemas/operator.schema';
import { BOOKING_MODEL, type BookingRow } from '../bookings/bookings_customer.service';
import { ROUTE_MODEL, type Route } from '../routes/schemas/route.schema';
import { TRIP_MODEL, type Trip } from '../trips/schemas/trip.schema';

export interface AnnouncementRowView {
  id: string;
  title: string;
  body: string;
  audience: string;
  channel: string;
  status: AnnouncementStatus;
  reach: number;
  deliveryStats: {
    push: { delivered: number; failed: number };
    whatsapp: { delivered: number; failed: number };
  };
  scheduledAt?: string | null;
  sentAt?: string | null;
  createdAt: string;
}

export interface AnnouncementListFilters {
  search?: string | undefined;
  status?: string | undefined;
  page: number;
  pageSize: number;
}

export interface SaveAnnouncementInput {
  title: string;
  body: string;
  audience: string;
  channel: string;
  sendTime?: 'now' | 'later' | undefined;
  scheduledAt?: string | undefined;
  targetRouteId?: string | undefined;
  targetTripId?: string | undefined;
  action?: 'DRAFT' | 'SEND' | undefined;
}

export const ANNOUNCEMENT_EVENT = 'announcement.broadcast';

type StoredAnnouncement = Announcement & { _id: Types.ObjectId };

function toView(item: StoredAnnouncement): AnnouncementRowView {
  return {
    id: item._id.toHexString(),
    title: item.title,
    body: item.body,
    audience: item.audience,
    channel: item.channel,
    status: item.status,
    reach: item.reach ?? 0,
    deliveryStats: {
      push: {
        delivered: item.deliveryStats?.push?.delivered ?? 0,
        failed: item.deliveryStats?.push?.failed ?? 0,
      },
      whatsapp: {
        delivered: item.deliveryStats?.whatsapp?.delivered ?? 0,
        failed: item.deliveryStats?.whatsapp?.failed ?? 0,
      },
    },
    scheduledAt: item.scheduledAt ? item.scheduledAt.toISOString() : null,
    sentAt: item.sentAt ? item.sentAt.toISOString() : null,
    createdAt: (item.createdAt ?? new Date()).toISOString(),
  };
}

@Injectable()
export class AnnouncementsAdminManageService implements DomainEventHandler, OnModuleInit {
  readonly name = 'announcements-admin-manage-service';
  readonly eventTypes = [ANNOUNCEMENT_EVENT];
  private readonly logger = new Logger(AnnouncementsAdminManageService.name);

  constructor(
    @InjectModel(ANNOUNCEMENT_MODEL) private readonly announcements: Model<Announcement>,
    @InjectModel(USER_MODEL) private readonly users: Model<User>,
    @InjectModel(OPERATOR_MODEL) private readonly operators: Model<Operator>,
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
    @InjectModel(TRIP_MODEL) private readonly trips: Model<Trip>,
    @InjectModel(ROUTE_MODEL) private readonly routes: Model<Route>,
    @InjectModel(NOTIFICATION_MODEL) private readonly notificationsModel: Model<Notification>,
    @InjectModel(MESSAGE_MODEL) private readonly messagesModel: Model<Message>,
    private readonly dispatcher: NotificationDispatcher,
    private readonly messages: MessageSenderService,
    private readonly live: LivePublisher,
    private readonly rateLimiter: RateLimiterService,
    private readonly changes: AuditedChangeRunner,
    private readonly outbox: OutboxService,
    private readonly transactions: TransactionRunner,
    private readonly handlerRegistry: DomainEventHandlerRegistry,
  ) {}

  onModuleInit(): void {
    this.handlerRegistry.register(this);
  }

  async handle(event: DomainEventMessage): Promise<void> {
    if (event.type === ANNOUNCEMENT_EVENT) {
      await this.deliverBroadcast(event.aggregateId, event.eventId);
    }
  }

  async list(
    actor: AuthenticatedUserActor,
    filters: AnnouncementListFilters,
  ): Promise<PaginatedResult<AnnouncementRowView>> {
    const match: Record<string, unknown> = { deletedAt: null };

    if (filters.status && filters.status !== 'ALL') {
      match.status = filters.status.toUpperCase();
    }

    const text = filters.search?.trim();
    if (text) {
      const pattern = { $regex: escapeRegExp(text), $options: 'i' };
      match.$or = [{ title: pattern }, { body: pattern }, { audience: pattern }];
    }

    const [items, total] = await Promise.all([
      this.announcements
        .find(match)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skipOf(filters))
        .limit(filters.pageSize)
        .lean<StoredAnnouncement[]>()
        .exec(),
      this.announcements.countDocuments(match).exec(),
    ]);

    return new PaginatedResult(items.map(toView), filters.page, filters.pageSize, total);
  }

  async get(actor: AuthenticatedUserActor, id: string): Promise<AnnouncementRowView> {
    const item = await this.find(id);
    return toView(item);
  }

  async create(
    actor: AuthenticatedUserActor,
    input: SaveAnnouncementInput,
    info: ClientRequestInfo,
  ): Promise<AnnouncementRowView> {
    this.validateInput(input);
    await this.assertTargetExists(input.audience, input.targetRouteId, input.targetTripId);

    const isSend = input.action === 'SEND';
    const isLater = input.sendTime === 'later';
    let status: AnnouncementStatus = 'DRAFT';
    let scheduledAt: Date | null = null;
    let sentAt: Date | null = null;

    if (isSend) {
      await this.checkRateLimit(actor.userId);
      if (isLater) {
        if (!input.scheduledAt) {
          throw new ApiException('VALIDATION_FAILED', 'Pick a date and time for the scheduled announcement.');
        }
        status = 'SCHEDULED';
        scheduledAt = new Date(input.scheduledAt);
      } else {
        status = 'SENT';
        sentAt = new Date();
      }
    }

    const auditAction = status === 'SENT' ? 'announcement.sent' : 'announcement.saved';
    const created = await this.changes.run<StoredAnnouncement>({
      actor,
      client: info,
      action: auditAction,
      entityType: 'announcement',
      before: {},
      apply: async (session: ClientSession) => {
        const [doc] = await this.announcements.create(
          [
            {
              title: input.title.trim(),
              body: input.body.trim(),
              audience: input.audience.trim(),
              channel: input.channel.trim(),
              targetRouteId: input.targetRouteId?.trim() || undefined,
              targetTripId: input.targetTripId?.trim() || undefined,
              status,
              scheduledAt,
              sentAt,
              createdBy: new Types.ObjectId(actor.userId),
              createdByName: 'Staff Admin',
              reach: 0,
              deliveryStats: {
                push: { delivered: 0, failed: 0 },
                whatsapp: { delivered: 0, failed: 0 },
              },
              deletedAt: null,
              deletedBy: null,
            },
          ],
          { session },
        );

        if (!doc) throw new ApiException('INTERNAL_ERROR', 'Failed to create announcement record.');

        if (status === 'SENT') {
          await this.outbox.record(
            {
              type: ANNOUNCEMENT_EVENT,
              aggregateType: 'announcement',
              aggregateId: doc._id.toHexString(),
              payload: {
                announcementId: doc._id.toHexString(),
                title: doc.title,
                body: doc.body,
                audience: doc.audience,
                channel: doc.channel,
              },
            },
            session,
          );
        }

        return doc.toObject() as StoredAnnouncement;
      },
      describe: (record) => ({ status: record.status, title: record.title }),
    });

    return toView(created);
  }

  async update(
    actor: AuthenticatedUserActor,
    id: string,
    input: SaveAnnouncementInput,
    info: ClientRequestInfo,
  ): Promise<AnnouncementRowView> {
    const existing = await this.find(id);
    if (existing.status === 'SENT') {
      throw new ApiException('VALIDATION_FAILED', 'A sent announcement cannot be edited, only viewed.');
    }

    this.validateInput(input);
    await this.assertTargetExists(input.audience, input.targetRouteId, input.targetTripId);

    const isSend = input.action === 'SEND';
    const isLater = input.sendTime === 'later';
    let status: AnnouncementStatus = existing.status;
    let scheduledAt = existing.scheduledAt;
    let sentAt = existing.sentAt;

    if (isSend) {
      await this.checkRateLimit(actor.userId);
      if (isLater) {
        if (!input.scheduledAt) {
          throw new ApiException('VALIDATION_FAILED', 'Pick a date and time for the scheduled announcement.');
        }
        status = 'SCHEDULED';
        scheduledAt = new Date(input.scheduledAt);
      } else {
        status = 'SENT';
        sentAt = new Date();
      }
    }

    const auditAction = status === 'SENT' ? 'announcement.sent' : 'announcement.saved';
    const updated = await this.changes.run<StoredAnnouncement>({
      actor,
      client: info,
      action: auditAction,
      entityType: 'announcement',
      before: { status: existing.status, title: existing.title },
      apply: async (session: ClientSession) => {
        const item = await this.announcements
          .findOneAndUpdate(
            {
              _id: existing._id,
              status: { $in: ['DRAFT', 'SCHEDULED'] },
              deletedAt: null,
            },
            {
              $set: {
                title: input.title.trim(),
                body: input.body.trim(),
                audience: input.audience.trim(),
                channel: input.channel.trim(),
                targetRouteId: input.targetRouteId?.trim() || undefined,
                targetTripId: input.targetTripId?.trim() || undefined,
                status,
                scheduledAt,
                sentAt,
              },
            },
            { session, new: true },
          )
          .lean<StoredAnnouncement>()
          .exec();

        if (!item) throw new ApiException('RESOURCE_NOT_FOUND', 'Announcement not found or already sent.');

        if (status === 'SENT') {
          await this.outbox.record(
            {
              type: ANNOUNCEMENT_EVENT,
              aggregateType: 'announcement',
              aggregateId: item._id.toHexString(),
              payload: {
                announcementId: item._id.toHexString(),
                title: item.title,
                body: item.body,
                audience: item.audience,
                channel: item.channel,
              },
            },
            session,
          );
        }

        return item;
      },
      describe: (record) => ({ status: record.status, title: record.title }),
    });

    return toView(updated);
  }

  async send(actor: AuthenticatedUserActor, id: string, info: ClientRequestInfo): Promise<AnnouncementRowView> {
    const existing = await this.find(id);
    if (existing.status === 'SENT') {
      throw new ApiException('VALIDATION_FAILED', 'This announcement has already been sent.');
    }

    const aud = (existing.audience || '').toLowerCase().trim();
    if (aud.includes('route') && (!existing.targetRouteId || existing.targetRouteId.trim().length === 0)) {
      throw new ApiException('VALIDATION_FAILED', 'Select a route for route-specific announcements.');
    }
    if (aud.includes('trip') && (!existing.targetTripId || existing.targetTripId.trim().length === 0)) {
      throw new ApiException('VALIDATION_FAILED', 'Select a trip for trip-specific announcements.');
    }

    await this.assertTargetExists(existing.audience, existing.targetRouteId, existing.targetTripId);

    await this.checkRateLimit(actor.userId);

    const updated = await this.changes.run<StoredAnnouncement>({
      actor,
      client: info,
      action: 'announcement.sent',
      entityType: 'announcement',
      before: { status: existing.status, title: existing.title },
      apply: async (session: ClientSession) => {
        const item = await this.announcements
          .findOneAndUpdate(
            {
              _id: existing._id,
              status: { $in: ['DRAFT', 'SCHEDULED'] },
              deletedAt: null,
            },
            {
              $set: {
                status: 'SENT',
                sentAt: new Date(),
              },
            },
            { session, new: true },
          )
          .lean<StoredAnnouncement>()
          .exec();

        if (!item) {
          throw new ApiException('VALIDATION_FAILED', 'This announcement has already been sent.');
        }

        await this.outbox.record(
          {
            type: ANNOUNCEMENT_EVENT,
            aggregateType: 'announcement',
            aggregateId: item._id.toHexString(),
            payload: {
              announcementId: item._id.toHexString(),
              title: item.title,
              body: item.body,
              audience: item.audience,
              channel: item.channel,
            },
          },
          session,
        );

        return item;
      },
      describe: (record) => ({ status: record.status, title: record.title }),
    });

    return toView(updated);
  }

  async delete(actor: AuthenticatedUserActor, id: string, info: ClientRequestInfo): Promise<void> {
    const existing = await this.find(id);
    if (existing.status !== 'DRAFT') {
      throw new ApiException('VALIDATION_FAILED', 'Only draft announcements can be deleted.');
    }

    await this.changes.run<StoredAnnouncement>({
      actor,
      client: info,
      action: 'announcement.deleted',
      entityType: 'announcement',
      before: { status: existing.status, title: existing.title },
      apply: async (session: ClientSession) => {
        const item = await this.announcements
          .findOneAndUpdate(
            { _id: existing._id, status: 'DRAFT', deletedAt: null },
            { $set: { deletedAt: new Date(), deletedBy: new Types.ObjectId(actor.userId) } },
            { session, new: true },
          )
          .lean<StoredAnnouncement>()
          .exec();
        if (!item) throw new ApiException('VALIDATION_FAILED', 'Only draft announcements can be deleted.');
        return item;
      },
      describe: (record) => ({ status: record.status, title: record.title }),
    });
  }

  async restore(actor: AuthenticatedUserActor, id: string, info: ClientRequestInfo): Promise<AnnouncementRowView> {
    const existing = await this.announcements.findById(new Types.ObjectId(id)).lean<StoredAnnouncement>().exec();
    if (!existing) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Announcement not found.');
    }

    const updated = await this.changes.run<StoredAnnouncement>({
      actor,
      client: info,
      action: 'announcement.saved',
      entityType: 'announcement',
      before: { deletedAt: existing.deletedAt },
      apply: async (session: ClientSession) => {
        const item = await this.announcements
          .findByIdAndUpdate(existing._id, { deletedAt: null, deletedBy: null }, { session, new: true })
          .lean<StoredAnnouncement>()
          .exec();
        if (!item) throw new ApiException('RESOURCE_NOT_FOUND', 'Announcement not found.');
        return item;
      },
      describe: (record) => ({ status: record.status, title: record.title }),
    });

    return toView(updated);
  }

  /**
   * Processes due scheduled announcements, transitioning them to SENT and recording
   * the outbox broadcast event.
   */
  async processScheduled(): Promise<number> {
    const now = new Date();
    const due = await this.announcements
      .find({
        status: 'SCHEDULED',
        scheduledAt: { $lte: now },
        deletedAt: null,
      })
      .lean<StoredAnnouncement[]>()
      .exec();

    let processed = 0;
    for (const item of due) {
      const aud = (item.audience || '').toLowerCase().trim();
      if (aud.includes('route')) {
        if (!item.targetRouteId || item.targetRouteId.trim().length === 0 || !Types.ObjectId.isValid(item.targetRouteId)) {
          this.logger.warn(`Skipping scheduled announcement ${item._id}: route not specified or invalid`);
          continue;
        }
        const exists = await this.routes.exists({
          _id: new Types.ObjectId(item.targetRouteId),
          isDeleted: { $ne: true },
        });
        if (!exists) {
          this.logger.warn(`Skipping scheduled announcement ${item._id}: route ${item.targetRouteId} does not exist`);
          continue;
        }
      }
      if (aud.includes('trip')) {
        if (!item.targetTripId || item.targetTripId.trim().length === 0 || !Types.ObjectId.isValid(item.targetTripId)) {
          this.logger.warn(`Skipping scheduled announcement ${item._id}: trip not specified or invalid`);
          continue;
        }
        const exists = await this.trips.exists({
          _id: new Types.ObjectId(item.targetTripId),
        });
        if (!exists) {
          this.logger.warn(`Skipping scheduled announcement ${item._id}: trip ${item.targetTripId} does not exist`);
          continue;
        }
      }

      const updated = await this.transactions.run(async (session) => {
        const doc = await this.announcements
          .findOneAndUpdate(
            { _id: item._id, status: 'SCHEDULED', deletedAt: null },
            { $set: { status: 'SENT', sentAt: now } },
            { session, new: true },
          )
          .lean<StoredAnnouncement>()
          .exec();

        if (doc) {
          await this.outbox.record(
            {
              type: ANNOUNCEMENT_EVENT,
              aggregateType: 'announcement',
              aggregateId: doc._id.toHexString(),
              payload: {
                announcementId: doc._id.toHexString(),
                title: doc.title,
                body: doc.body,
                audience: doc.audience,
                channel: doc.channel,
              },
            },
            session,
          );
        }
        return doc;
      });

      if (updated) processed++;
    }
    return processed;
  }

  /** Resolves audience, batches delivery, and counts channel outcomes. */
  async deliverBroadcast(announcementId: string, _eventId: string): Promise<void> {
    const announcement = await this.announcements.findById(new Types.ObjectId(announcementId)).lean<StoredAnnouncement>().exec();
    if (!announcement || announcement.deletedAt) return;

    const recipients = await this.resolveAudience(announcement);
    if (recipients.length === 0) {
      this.logger.log(`No recipients for announcement ${announcementId} (${announcement.audience})`);
      return;
    }

    const channelStr = announcement.channel.toUpperCase();
    const wantsPush = channelStr.includes('PUSH');
    const wantsWhatsApp = channelStr.includes('WHATSAPP');

    // Build the set of channels to turn off in NotificationDispatcher.
    // In-app (REALTIME) is always delivered.
    // Email is always OFF for announcements.
    // WhatsApp in dispatcher is turned OFF because announcements send WhatsApp via MessageSenderService.
    const offChannels = new Set<DeliveryChannel>(['EMAIL', 'WHATSAPP']);
    if (!wantsPush) {
      offChannels.add('PUSH');
    }

    const BATCH_SIZE = 50;
    for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
      const batch = recipients.slice(i, i + BATCH_SIZE);

      await Promise.all(
        batch.map(async (person) => {
          // Idempotent person event ID is deterministic across retries
          const personEventId = `announcement:${announcementId}:${person._id.toHexString()}`;

          // 1. In-app notification & Push (via NotificationDispatcher with EMAIL & WHATSAPP off)
          let pushStatus: MessageStatus = 'SKIPPED';
          let pushDetail: string | null = wantsPush ? 'No device registered.' : 'Push is turned off.';
          try {
            await this.dispatcher.deliver(
              {
                userId: person._id,
                email: person.email,
                phone: person.phone,
              },
              {
                eventId: personEventId,
                type: 'announcement',
                title: announcement.title,
                body: announcement.body,
                data: {
                  route: '/announcements',
                  announcementId: announcement._id.toHexString(),
                },
              },
              { off: offChannels },
            );

            if (wantsPush) {
              const notif = await this.notificationsModel
                .findOne({ 'data.announcementId': announcementId, userId: person._id })
                .lean()
                .exec();
              const pushDelivery = notif?.deliveries?.find((d) => d.channel === 'PUSH');
              if (pushDelivery) {
                pushStatus = pushDelivery.status as MessageStatus;
                pushDetail = pushDelivery.detail ?? null;
              }
            }
          } catch (error) {
            pushStatus = 'FAILED';
            pushDetail = String(error);
            this.logger.warn(`Notification delivery failed for user ${person._id}: ${String(error)}`);
          }

          // 2. Messages log entry for Push
          if (wantsPush) {
            try {
              await this.messages.send({
                channel: 'PUSH',
                kind: 'ANNOUNCEMENT',
                userId: person._id,
                recipientName: person.name || 'Customer',
                address: person.phone || person.email || person._id.toHexString(),
                subject: announcement.title,
                body: announcement.body,
                eventId: personEventId,
                status: pushStatus,
                detail: pushDetail,
              });
            } catch (error) {
              this.logger.warn(`Push message logging failed for user ${person._id}: ${String(error)}`);
            }
          }

          // 3. WhatsApp delivery & messages log entry (exactly once per person)
          if (wantsWhatsApp && person.phone) {
            try {
              await this.messages.send({
                channel: 'WHATSAPP',
                kind: 'ANNOUNCEMENT',
                userId: person._id,
                recipientName: person.name || 'Customer',
                address: person.phone,
                subject: announcement.title,
                body: announcement.body,
                eventId: personEventId,
              });
            } catch (error) {
              this.logger.warn(`WhatsApp delivery failed for user ${person._id}: ${String(error)}`);
            }
          }
        }),
      );
    }

    // Accurate stats calculation from stored records (idempotent across runs/retries)
    const [pushDelivered, pushFailed, waDelivered, waFailed, reach] = await Promise.all([
      this.notificationsModel.countDocuments({
        'data.announcementId': announcementId,
        deliveries: { $elemMatch: { channel: 'PUSH', status: 'SENT' } },
      }),
      this.notificationsModel.countDocuments({
        'data.announcementId': announcementId,
        deliveries: { $elemMatch: { channel: 'PUSH', status: 'FAILED' } },
      }),
      this.messagesModel.countDocuments({
        eventId: { $regex: `^announcement:${escapeRegExp(announcementId)}:` },
        channel: 'WHATSAPP',
        status: 'SENT',
      }),
      this.messagesModel.countDocuments({
        eventId: { $regex: `^announcement:${escapeRegExp(announcementId)}:` },
        channel: 'WHATSAPP',
        status: 'FAILED',
      }),
      this.notificationsModel.countDocuments({
        'data.announcementId': announcementId,
      }),
    ]);

    await this.announcements.findByIdAndUpdate(announcement._id, {
      reach,
      deliveryStats: {
        push: { delivered: pushDelivered, failed: pushFailed },
        whatsapp: { delivered: waDelivered, failed: waFailed },
      },
    });

    // Emit live bell update
    this.live.toStaff('announcement.sent', {
      type: 'announcement',
      title: announcement.title,
      at: new Date().toISOString(),
    });
  }

  async resolveAudience(
    announcement: StoredAnnouncement,
  ): Promise<Array<{ _id: Types.ObjectId; name?: string; phone?: string; email?: string }>> {
    const aud = announcement.audience.toLowerCase().trim();

    // 1. Operators: active companies only
    if (aud.includes('operator')) {
      const activeOps = await this.operators
        .find({ status: 'ACTIVE', deletedAt: null })
        .select('_id')
        .lean()
        .exec();
      const opIds = activeOps.map((op) => op._id);
      return this.users
        .find({
          userType: 'OPERATOR_STAFF' as const,
          operatorId: { $in: opIds },
          status: 'ACTIVE',
          deletedAt: null,
        })
        .select('_id name phone email')
        .lean<Array<{ _id: Types.ObjectId; name?: string; phone?: string; email?: string }>>()
        .exec();
    }

    // 2. Drivers: active companies only
    if (aud.includes('driver')) {
      const activeOps = await this.operators
        .find({ status: 'ACTIVE', deletedAt: null })
        .select('_id')
        .lean()
        .exec();
      const opIds = activeOps.map((op) => op._id);
      return this.users
        .find({
          userType: 'DRIVER' as const,
          operatorId: { $in: opIds },
          status: 'ACTIVE',
          deletedAt: null,
        })
        .select('_id name phone email')
        .lean<Array<{ _id: Types.ObjectId; name?: string; phone?: string; email?: string }>>()
        .exec();
    }

    // 3. Customers on a route: must specify route by id, never fall back to all customers
    if (aud.includes('route')) {
      if (!announcement.targetRouteId || announcement.targetRouteId.trim().length === 0) {
        throw new ApiException('VALIDATION_FAILED', 'Select a route for route-specific announcements.');
      }
      const routeQuery: Record<string, unknown> = Types.ObjectId.isValid(announcement.targetRouteId)
        ? { routeId: new Types.ObjectId(announcement.targetRouteId) }
        : { route: announcement.targetRouteId };
      const matchedTrips = await this.trips.find(routeQuery).select('_id').lean().exec();
      const tripIds = matchedTrips.map((t) => t._id);
      if (tripIds.length === 0) return [];
      const routeBookings = await this.bookings
        .find({
          tripId: { $in: tripIds },
          status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED', 'COMPLETED'] },
        })
        .select('customerId')
        .lean()
        .exec();
      const customerIds = [...new Set(routeBookings.map((b) => b.customerId?.toHexString()).filter(Boolean))].map(
        (id) => new Types.ObjectId(id),
      );
      if (customerIds.length === 0) return [];
      return this.users
        .find({ _id: { $in: customerIds }, userType: 'CUSTOMER' as const, status: 'ACTIVE', deletedAt: null })
        .select('_id name phone email')
        .lean<Array<{ _id: Types.ObjectId; name?: string; phone?: string; email?: string }>>()
        .exec();
    }

    // 4. Customers of one trip: must specify trip, never fall back to all customers
    if (aud.includes('trip')) {
      if (!announcement.targetTripId || announcement.targetTripId.trim().length === 0) {
        throw new ApiException('VALIDATION_FAILED', 'Select a trip for trip-specific announcements.');
      }
      const tripBookings = await this.bookings
        .find({
          tripId: Types.ObjectId.isValid(announcement.targetTripId)
            ? new Types.ObjectId(announcement.targetTripId)
            : announcement.targetTripId,
          status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED', 'COMPLETED'] },
        })
        .select('customerId')
        .lean()
        .exec();
      const customerIds = [...new Set(tripBookings.map((b) => b.customerId?.toHexString()).filter(Boolean))].map(
        (id) => new Types.ObjectId(id),
      );
      if (customerIds.length === 0) return [];
      return this.users
        .find({ _id: { $in: customerIds }, userType: 'CUSTOMER' as const, status: 'ACTIVE', deletedAt: null })
        .select('_id name phone email')
        .lean<Array<{ _id: Types.ObjectId; name?: string; phone?: string; email?: string }>>()
        .exec();
    }

    // 5. Customers with bookings
    if (aud.includes('customers with booking') || aud.includes('with bookings')) {
      const bookingsWithCust = await this.bookings
        .find({
          status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED', 'COMPLETED'] },
        })
        .select('customerId')
        .lean()
        .exec();
      const customerIds = [...new Set(bookingsWithCust.map((b) => b.customerId?.toHexString()).filter(Boolean))].map(
        (id) => new Types.ObjectId(id),
      );
      if (customerIds.length === 0) return [];
      return this.users
        .find({ _id: { $in: customerIds }, userType: 'CUSTOMER' as const, status: 'ACTIVE', deletedAt: null })
        .select('_id name phone email')
        .lean<Array<{ _id: Types.ObjectId; name?: string; phone?: string; email?: string }>>()
        .exec();
    }

    // 6. New users: created in last 30 days
    if (aud.includes('new user')) {
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      return this.users
        .find({
          userType: 'CUSTOMER' as const,
          createdAt: { $gte: thirtyDaysAgo },
          status: 'ACTIVE',
          deletedAt: null,
        })
        .select('_id name phone email')
        .lean<Array<{ _id: Types.ObjectId; name?: string; phone?: string; email?: string }>>()
        .exec();
    }

    // 7. Women travellers: customers who booked with female passengers
    if (aud.includes('women')) {
      const womenBookings = await this.bookings
        .find({
          'passengers.gender': 'FEMALE',
          status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED', 'COMPLETED'] },
        })
        .select('customerId')
        .lean()
        .exec();
      const customerIds = [...new Set(womenBookings.map((b) => b.customerId?.toHexString()).filter(Boolean))].map(
        (id) => new Types.ObjectId(id),
      );
      if (customerIds.length === 0) return [];
      return this.users
        .find({
          _id: { $in: customerIds },
          userType: 'CUSTOMER' as const,
          status: 'ACTIVE',
          deletedAt: null,
        })
        .select('_id name phone email')
        .lean<Array<{ _id: Types.ObjectId; name?: string; phone?: string; email?: string }>>()
        .exec();
    }

    // Default / All customers
    return this.users
      .find({
        userType: 'CUSTOMER' as const,
        status: 'ACTIVE',
        deletedAt: null,
      })
      .select('_id name phone email')
      .lean<Array<{ _id: Types.ObjectId; name?: string; phone?: string; email?: string }>>()
      .exec();
  }

  private async find(id: string): Promise<StoredAnnouncement> {
    if (!Types.ObjectId.isValid(id)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'That announcement was not found.');
    }
    const item = await this.announcements
      .findOne({ _id: new Types.ObjectId(id), deletedAt: null })
      .lean<StoredAnnouncement>()
      .exec();
    if (!item) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'That announcement was not found.');
    }
    return item;
  }

  private validateInput(input: SaveAnnouncementInput): void {
    if (!input.title || input.title.trim().length === 0) {
      throw new ApiException('VALIDATION_FAILED', 'Title is required.');
    }
    if (input.title.trim().length > 200) {
      throw new ApiException('VALIDATION_FAILED', 'Title must be 200 characters or fewer.');
    }
    if (!input.body || input.body.trim().length === 0) {
      throw new ApiException('VALIDATION_FAILED', 'Message is required.');
    }
    if (input.body.trim().length > 240) {
      throw new ApiException('VALIDATION_FAILED', 'Keep it under 240 characters');
    }
    if (!input.audience || input.audience.trim().length === 0) {
      throw new ApiException('VALIDATION_FAILED', 'Audience is required.');
    }
    if (!input.channel || input.channel.trim().length === 0) {
      throw new ApiException('VALIDATION_FAILED', 'Channel is required.');
    }

    const aud = input.audience.toLowerCase().trim();
    if (aud.includes('route') && (!input.targetRouteId || input.targetRouteId.trim().length === 0)) {
      throw new ApiException('VALIDATION_FAILED', 'Select a route for route-specific announcements.');
    }
    if (aud.includes('trip') && (!input.targetTripId || input.targetTripId.trim().length === 0)) {
      throw new ApiException('VALIDATION_FAILED', 'Select a trip for trip-specific announcements.');
    }
  }

  private async assertTargetExists(
    audience?: string | null,
    targetRouteId?: string | null,
    targetTripId?: string | null,
  ): Promise<void> {
    const aud = (audience ?? '').toLowerCase().trim();
    const hasRouteTarget = aud.includes('route') || Boolean(targetRouteId && targetRouteId.trim().length > 0);
    if (hasRouteTarget) {
      const routeId = targetRouteId?.trim();
      if (!routeId || !Types.ObjectId.isValid(routeId)) {
        throw new ApiException('VALIDATION_FAILED', 'The selected route was not found.');
      }
      const exists = await this.routes.exists({
        _id: new Types.ObjectId(routeId),
        isDeleted: { $ne: true },
      });
      if (!exists) {
        throw new ApiException('VALIDATION_FAILED', 'The selected route was not found.');
      }
    }

    const hasTripTarget = aud.includes('trip') || Boolean(targetTripId && targetTripId.trim().length > 0);
    if (hasTripTarget) {
      const tripId = targetTripId?.trim();
      if (!tripId || !Types.ObjectId.isValid(tripId)) {
        throw new ApiException('VALIDATION_FAILED', 'The selected trip was not found.');
      }
      const exists = await this.trips.exists({
        _id: new Types.ObjectId(tripId),
      });
      if (!exists) {
        throw new ApiException('VALIDATION_FAILED', 'The selected trip was not found.');
      }
    }
  }

  private async checkRateLimit(userId: string): Promise<void> {
    const key = this.rateLimiter.key('rate-limit', 'announcements', 'send', userId);
    const decision = await this.rateLimiter.hit(key, 10, 60);
    if (!decision.allowed) {
      throw new ApiException('RATE_LIMITED', 'Too many announcement sends. Please wait before sending again.');
    }
  }
}
