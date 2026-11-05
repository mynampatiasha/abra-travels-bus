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
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import { NotificationDispatcher } from '../notifications/services/notification-dispatcher.service';
import { MessageSenderService } from '../messages/messages_admin_manage.service';
import { LivePublisher } from '../realtime/live_updates_channel.service';
import {
  ANNOUNCEMENT_MODEL,
  type Announcement,
  type AnnouncementStatus,
} from './schemas/announcement.schema';
import { USER_MODEL, type User } from '../users/schemas/user.schema';
import { OPERATOR_MODEL, type Operator } from '../operators/schemas/operator.schema';
import { BOOKING_MODEL, type BookingRow } from '../bookings/bookings_customer.service';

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
    private readonly dispatcher: NotificationDispatcher,
    private readonly messages: MessageSenderService,
    private readonly live: LivePublisher,
    private readonly rateLimiter: RateLimiterService,
    private readonly changes: AuditedChangeRunner,
    private readonly outbox: OutboxService,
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

    if (status === 'SENT') {
      setImmediate(() => {
        this.deliverBroadcast(created._id.toHexString(), `announce-${created._id}`).catch((err) =>
          this.logger.error(`Broadcast failed: ${String(err)}`),
        );
      });
    }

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
          .findByIdAndUpdate(
            existing._id,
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
            },
            { session, new: true },
          )
          .lean<StoredAnnouncement>()
          .exec();

        if (!item) throw new ApiException('RESOURCE_NOT_FOUND', 'Announcement not found.');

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

    if (status === 'SENT') {
      setImmediate(() => {
        this.deliverBroadcast(updated._id.toHexString(), `announce-${updated._id}`).catch((err) =>
          this.logger.error(`Broadcast failed: ${String(err)}`),
        );
      });
    }

    return toView(updated);
  }

  async send(actor: AuthenticatedUserActor, id: string, info: ClientRequestInfo): Promise<AnnouncementRowView> {
    const existing = await this.find(id);
    if (existing.status === 'SENT') {
      throw new ApiException('VALIDATION_FAILED', 'This announcement has already been sent.');
    }

    await this.checkRateLimit(actor.userId);

    const updated = await this.changes.run<StoredAnnouncement>({
      actor,
      client: info,
      action: 'announcement.sent',
      entityType: 'announcement',
      before: { status: existing.status, title: existing.title },
      apply: async (session: ClientSession) => {
        const item = await this.announcements
          .findByIdAndUpdate(
            existing._id,
            { status: 'SENT', sentAt: new Date() },
            { session, new: true },
          )
          .lean<StoredAnnouncement>()
          .exec();

        if (!item) throw new ApiException('RESOURCE_NOT_FOUND', 'Announcement not found.');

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

    setImmediate(() => {
      this.deliverBroadcast(updated._id.toHexString(), `announce-${updated._id}`).catch((err) =>
        this.logger.error(`Broadcast delivery failed: ${String(err)}`),
      );
    });

    return toView(updated);
  }

  async delete(actor: AuthenticatedUserActor, id: string, info: ClientRequestInfo): Promise<void> {
    const existing = await this.find(id);
    if (existing.status === 'SENT') {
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
          .findByIdAndUpdate(
            existing._id,
            { deletedAt: new Date(), deletedBy: new Types.ObjectId(actor.userId) },
            { session, new: true },
          )
          .lean<StoredAnnouncement>()
          .exec();
        if (!item) throw new ApiException('RESOURCE_NOT_FOUND', 'Announcement not found.');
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

  /** Resolves audience, batches delivery, and counts channel outcomes. */
  async deliverBroadcast(announcementId: string, eventId: string): Promise<void> {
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

    let totalPushDelivered = announcement.deliveryStats?.push?.delivered ?? 0;
    let totalPushFailed = announcement.deliveryStats?.push?.failed ?? 0;
    let totalWaDelivered = announcement.deliveryStats?.whatsapp?.delivered ?? 0;
    let totalWaFailed = announcement.deliveryStats?.whatsapp?.failed ?? 0;

    const BATCH_SIZE = 50;
    for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
      const batch = recipients.slice(i, i + BATCH_SIZE);

      await Promise.all(
        batch.map(async (person) => {
          const personEventId = `${eventId}:${person._id.toHexString()}`;

          // 1. In-app notification & Push (via NotificationDispatcher)
          if (wantsPush || !wantsWhatsApp) {
            try {
              const ok = await this.dispatcher.deliver(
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
              );
              if (ok) totalPushDelivered++;
              else totalPushFailed++;
            } catch (error) {
              totalPushFailed++;
              this.logger.warn(`Push delivery failed for user ${person._id}: ${String(error)}`);
            }
          }

          // 2. WhatsApp & messages log
          if (wantsWhatsApp && person.phone) {
            try {
              const msg = await this.messages.send({
                channel: 'WHATSAPP',
                kind: 'ANNOUNCEMENT',
                userId: person._id,
                recipientName: person.name || 'Customer',
                address: person.phone,
                subject: announcement.title,
                body: announcement.body,
                eventId: personEventId,
              });
              if (msg.status === 'FAILED') totalWaFailed++;
              else totalWaDelivered++;
            } catch (error) {
              totalWaFailed++;
              this.logger.warn(`WhatsApp delivery failed for user ${person._id}: ${String(error)}`);
            }
          }
        }),
      );

      // Save incremental stats
      const totalReach = Math.max(totalPushDelivered, totalWaDelivered);
      await this.announcements.findByIdAndUpdate(announcement._id, {
        reach: totalReach,
        deliveryStats: {
          push: { delivered: totalPushDelivered, failed: totalPushFailed },
          whatsapp: { delivered: totalWaDelivered, failed: totalWaFailed },
        },
      });
    }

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

    // 3. Customers on a route
    if (aud.includes('route') && announcement.targetRouteId) {
      const routeBookings = await this.bookings
        .find({
          route: { $regex: escapeRegExp(announcement.targetRouteId), $options: 'i' },
          status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED', 'COMPLETED'] },
        })
        .select('customerId')
        .lean()
        .exec();
      const customerIds = [...new Set(routeBookings.map((b) => b.customerId?.toHexString()).filter(Boolean))].map(
        (id) => new Types.ObjectId(id),
      );
      return this.users
        .find({ _id: { $in: customerIds }, userType: 'CUSTOMER' as const, status: 'ACTIVE', deletedAt: null })
        .select('_id name phone email')
        .lean<Array<{ _id: Types.ObjectId; name?: string; phone?: string; email?: string }>>()
        .exec();
    }

    // 4. Customers of one trip
    if (aud.includes('trip') && announcement.targetTripId) {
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
      return this.users
        .find({ _id: { $in: customerIds }, userType: 'CUSTOMER' as const, status: 'ACTIVE', deletedAt: null })
        .select('_id name phone email')
        .lean<Array<{ _id: Types.ObjectId; name?: string; phone?: string; email?: string }>>()
        .exec();
    }

    // 5. New users: created in last 30 days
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

    // 6. Women travellers
    if (aud.includes('women')) {
      return this.users
        .find({
          userType: 'CUSTOMER' as const,
          gender: { $in: ['F', 'FEMALE', 'female', 'f'] },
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
  }

  private async checkRateLimit(userId: string): Promise<void> {
    const key = this.rateLimiter.key('rate-limit', 'announcements', 'send', userId);
    const decision = await this.rateLimiter.hit(key, 10, 60);
    if (!decision.allowed) {
      throw new ApiException('RATE_LIMITED', 'Too many announcement sends. Please wait before sending again.');
    }
  }
}
