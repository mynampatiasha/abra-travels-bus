import { Injectable, Logger, Module, type OnModuleInit } from '@nestjs/common';
import { InjectConnection, InjectModel, MongooseModule } from '@nestjs/mongoose';
import { type Connection, isValidObjectId, type Model, Schema, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { type DomainEventMessage } from '../../events/domain-event.types';
import { type DomainEventHandler } from '../../events/domain-event-handler.registry';
import { EventRouterModule } from '../notifications/event_router_core';
import { EventRouter } from '../notifications/event_router_core.service';
import { indiaDate, indiaDateTime } from './assistant_registry';

/*
 * Proactive help: short messages the assistant shows in the person's assistant inbox when
 * something happens to them (their bus runs late, seats were cancelled, a refund moved, and for
 * operators a trip in the next 48 hours still has no driver). Each message is written from the
 * event's data by the code below, never by a model, so it is exact. The inbox is in-app only:
 * push, WhatsApp and e-mail stay with the normal notifications (nothing is sent twice). One
 * message per person per event, even when an event is handled again (unique index).
 */

export const ASSISTANT_INBOX_MODEL = 'AssistantInboxItem';

export interface AssistantInboxItem {
  userId: Types.ObjectId;
  /** The event (or check) it came from, unique per person. */
  sourceKey: string;
  kind: 'TRIP_DELAYED' | 'BOOKING_CANCELLED' | 'REFUND_UPDATED' | 'TRIP_WITHOUT_DRIVER';
  text: string;
  /** A question the person can ask next, answered by a tool ("Where is my bus?"). */
  suggestion?: string;
  /** What a tap opens in the app: the trip or the booking the message is about. */
  tripId?: Types.ObjectId;
  bookingId?: Types.ObjectId;
  readAt?: Date;
  expiresAt: Date;
  createdAt?: Date;
}

export const assistantInboxSchema = new Schema<AssistantInboxItem>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    sourceKey: { type: String, required: true, maxlength: 120 },
    kind: { type: String, required: true },
    text: { type: String, required: true, maxlength: 500 },
    suggestion: { type: String, maxlength: 120 },
    tripId: { type: Schema.Types.ObjectId },
    bookingId: { type: Schema.Types.ObjectId },
    readAt: { type: Date },
    expiresAt: { type: Date, required: true },
  },
  {
    collection: 'assistant_inbox',
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);
assistantInboxSchema.index({ userId: 1, sourceKey: 1 }, { unique: true });
assistantInboxSchema.index({ userId: 1, createdAt: -1 });
assistantInboxSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

type StoredItem = AssistantInboxItem & { _id: Types.ObjectId };

export interface InboxItemView {
  id: string;
  kind: AssistantInboxItem['kind'];
  text: string;
  suggestion: string | null;
  /** The trip or booking the message is about (the app opens it on a tap), or null. */
  tripId: string | null;
  bookingId: string | null;
  read: boolean;
  createdAt: string;
}

const KEEP_DAYS = 30;
const LIVE_BOOKINGS = ['CONFIRMED', 'PARTIALLY_CANCELLED'];

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

@Injectable()
export class AssistantInboxService implements DomainEventHandler, OnModuleInit {
  readonly name = 'assistant-inbox';
  readonly eventTypes = ['trip.delayed', 'booking.cancelled', 'refund.updated'] as const;
  private readonly logger = new Logger(AssistantInboxService.name);

  constructor(
    @InjectModel(ASSISTANT_INBOX_MODEL) private readonly items: Model<AssistantInboxItem>,
    @InjectConnection() private readonly connection: Connection,
    private readonly router: EventRouter,
  ) {}

  onModuleInit(): void {
    this.router.observe(this);
  }

  /** Writes one message per person; a message that already exists is left as it is. */
  private async add(
    userIds: readonly Types.ObjectId[],
    sourceKey: string,
    kind: AssistantInboxItem['kind'],
    message: string,
    suggestion?: string,
    related: { tripId?: unknown; bookingId?: unknown } = {},
  ): Promise<number> {
    const tripId = isValidObjectId(related.tripId) ? new Types.ObjectId(text(related.tripId)) : undefined;
    const bookingId = isValidObjectId(related.bookingId)
      ? new Types.ObjectId(text(related.bookingId))
      : undefined;
    if (userIds.length === 0) return 0;
    const expiresAt = new Date(Date.now() + KEEP_DAYS * 86_400_000);
    const result = await this.items.bulkWrite(
      userIds.map((userId) => ({
        updateOne: {
          filter: { userId, sourceKey },
          update: {
            $setOnInsert: {
              userId,
              sourceKey,
              kind,
              text: message.slice(0, 500),
              ...(suggestion ? { suggestion } : {}),
              ...(tripId ? { tripId } : {}),
              ...(bookingId ? { bookingId } : {}),
              expiresAt,
              createdAt: new Date(),
            },
          },
          upsert: true,
        },
      })),
      { ordered: false },
    );
    return result.upsertedCount;
  }

  async handle(event: DomainEventMessage): Promise<void> {
    const payload = event.payload;
    switch (event.type) {
      case 'trip.delayed': {
        if (!isValidObjectId(payload.tripId)) return;
        // The outbox event names its passengers (customerIds, CUSTOMER accounts only); an event
        // without them (handed to the router directly) is looked up here
        const customers = Array.isArray(payload.customerIds)
          ? payload.customerIds
              .map((id) => text(id))
              .filter((id) => isValidObjectId(id))
              .map((id) => new Types.ObjectId(id))
          : await this.connection
              .collection<{ customerId: Types.ObjectId }>('bookings')
              .distinct('customerId', {
                tripId: new Types.ObjectId(text(payload.tripId)),
                status: { $in: LIVE_BOOKINGS },
                channel: { $ne: 'PARTNER_API' },
              });
        const minutes = Number(payload.minutes);
        const reason = text(payload.reason);
        await this.add(
          customers,
          `trip.delayed:${event.eventId}`,
          'TRIP_DELAYED',
          `Your bus ${text(payload.route)} is running about ${Number.isFinite(minutes) ? minutes : '?'} minutes late.` +
            (reason ? ` Reason from the driver: ${reason}.` : ''),
          'Where is my bus?',
          { tripId: payload.tripId },
        );
        return;
      }
      case 'booking.cancelled': {
        if (!isValidObjectId(payload.customerId) || payload.cancelledBy === 'PARTNER') return;
        // A partner booking's buyer is the partner's account, not a traveller
        if (payload.partnerBooking === true) return;
        const refund = text(payload.refundAmountText);
        await this.add(
          [new Types.ObjectId(text(payload.customerId))],
          `booking.cancelled:${event.eventId}`,
          'BOOKING_CANCELLED',
          `Seat${String(payload.seatsText).includes(',') ? 's' : ''} ${text(payload.seatsText)} of booking ${text(payload.pnr)} ` +
            `(${text(payload.route)}) ${String(payload.seatsText).includes(',') ? 'are' : 'is'} cancelled.` +
            (refund && refund !== 'Rs 0' ? ` Refund: ${refund}.` : ''),
          'Refund status',
          { bookingId: payload.bookingId },
        );
        return;
      }
      case 'refund.updated': {
        if (!isValidObjectId(payload.customerId)) return;
        await this.add(
          [new Types.ObjectId(text(payload.customerId))],
          `refund.updated:${event.eventId}`,
          'REFUND_UPDATED',
          `Refund ${text(payload.refundNo)} of ${text(payload.amountText)} for booking ${text(payload.pnr)} is now ${text(payload.statusLabel)}.` +
            (text(payload.reference) ? ` Bank reference: ${text(payload.reference)}.` : ''),
          'Refund status',
          { bookingId: payload.bookingId },
        );
        return;
      }
      default:
        return;
    }
  }

  /**
   * For operator staff: trips on sale in the next 48 hours with no driver yet, at most one
   * message per trip per India day. Run by the scheduled job (or by hand); returns the messages
   * written.
   */
  async remindTripsWithoutDriver(now = new Date()): Promise<number> {
    const trips = await this.connection
      .collection<{
        _id: Types.ObjectId;
        operatorId: Types.ObjectId;
        tripCode?: string;
        route?: string;
        departureAt: Date;
      }>('trips')
      .find({
        status: 'SCHEDULED',
        departureAt: { $gte: now, $lt: new Date(now.getTime() + 48 * 3_600_000) },
        $or: [{ driverId: null }, { driverId: { $exists: false } }],
      })
      .limit(500)
      .toArray();
    let written = 0;
    const day = indiaDate(now);
    for (const trip of trips) {
      const staff = await this.connection
        .collection<{ _id: Types.ObjectId }>('users')
        .find(
          { userType: 'OPERATOR_STAFF', operatorId: trip.operatorId, status: 'ACTIVE' },
          { projection: { _id: 1 } },
        )
        .toArray();
      written += await this.add(
        staff.map((user) => user._id),
        `trip.no-driver:${trip._id.toHexString()}:${day}`,
        'TRIP_WITHOUT_DRIVER',
        `Trip ${trip.tripCode ?? ''} (${trip.route ?? ''}, ${indiaDateTime(trip.departureAt) ?? ''}) has no driver yet.`,
        'Trips without a driver',
        { tripId: trip._id.toHexString() },
      );
    }
    if (written > 0)
      this.logger.log(`Assistant inbox: ${written} reminders about trips without a driver`);
    return written;
  }

  async list(actor: AuthenticatedUserActor): Promise<{ unread: number; items: InboxItemView[] }> {
    const userId = new Types.ObjectId(actor.userId);
    const [rows, unread] = await Promise.all([
      this.items.find({ userId }).sort({ createdAt: -1 }).limit(20).lean<StoredItem[]>().exec(),
      this.items.countDocuments({ userId, readAt: { $exists: false } }),
    ]);
    return {
      unread,
      items: rows.map((row) => ({
        id: row._id.toHexString(),
        kind: row.kind,
        text: row.text,
        suggestion: row.suggestion ?? null,
        tripId: row.tripId ? row.tripId.toHexString() : null,
        bookingId: row.bookingId ? row.bookingId.toHexString() : null,
        read: Boolean(row.readAt),
        createdAt: (row.createdAt ?? new Date()).toISOString(),
      })),
    };
  }

  async markRead(actor: AuthenticatedUserActor, id: string): Promise<{ read: true }> {
    const updated = isValidObjectId(id)
      ? await this.items.updateOne(
          { _id: id, userId: new Types.ObjectId(actor.userId) },
          { $set: { readAt: new Date() } },
        )
      : undefined;
    if (!updated || updated.matchedCount !== 1)
      throw new ApiException('RESOURCE_NOT_FOUND', 'That message was not found.');
    return { read: true };
  }
}

/** The inbox alone, so the worker process (where outbox events are routed) has it too. */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: ASSISTANT_INBOX_MODEL, schema: assistantInboxSchema }]),
    EventRouterModule,
  ],
  providers: [AssistantInboxService],
  exports: [AssistantInboxService],
})
export class AssistantInboxModule {}
