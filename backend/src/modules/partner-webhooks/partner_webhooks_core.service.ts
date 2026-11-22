import { createHmac, randomBytes } from 'node:crypto';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { type ClientSession, type Connection, Types } from 'mongoose';
import { FieldEncryptionService } from '../../common/crypto/field-encryption.service';
import { ApiException } from '../../common/errors/api-exception';
import {
  type DomainEventHandler,
  DomainEventHandlerRegistry,
} from '../../events/domain-event-handler.registry';
import { type DomainEventMessage } from '../../events/domain-event.types';
import {
  checkWebhookUrl,
  fetchTransport,
  viewOfDelivery,
  viewOfSubscription,
  type WebhookSubscriptionView,
  type WebhookTransport,
} from './partner_webhooks_views';
import {
  bookingIdsByPartner,
  partnerBookingsOf,
  partnerBookingsOnTrip,
  type PartnerBookingRef,
  TRIP_WEBHOOK_EVENTS,
  type TripFacts,
  tripWebhookFacts,
} from './trip_webhook_events';

/*
 * Webhooks out to partners (api-architecture.md "Webhooks out"). When something happens to a
 * partner's booking (confirmed, cancelled, refund changed), one delivery per subscription is
 * written (unique subscription + event, so an event seen twice is sent once) and the worker POSTs
 * it with X-Abra-Event-Id, X-Abra-Event-Type, X-Abra-Timestamp and
 * X-Abra-Signature: sha256=HMAC(secret, timestamp + "." + body). A failure is tried again after
 * 1 minute, 5 minutes, 15 minutes, 1 hour, 4 hours and 12 hours, then shows as FAILED for admin.
 * Trip events: one delivery per subscribed partner with live bookings on the trip, listing only
 * its own booking ids (trip_webhook_events.ts).
 */

export const WEBHOOK_EVENTS = [
  'booking.confirmed',
  'booking.cancelled',
  'refund.updated',
  ...TRIP_WEBHOOK_EVENTS,
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];
/** Minutes to wait after failed try number n (1-based). After the last one the delivery is FAILED. */
export const WEBHOOK_RETRY_MINUTES = [1, 5, 15, 60, 240, 720];

export interface WebhookSubscriptionRow {
  _id: Types.ObjectId;
  partnerId: Types.ObjectId;
  url: string;
  secretEncrypted: string;
  secretHint: string;
  events: WebhookEvent[];
  status: 'ACTIVE' | 'DISABLED';
  createdAt: Date;
  updatedAt: Date;
}

export interface WebhookDeliveryRow {
  _id: Types.ObjectId;
  subscriptionId: Types.ObjectId;
  partnerId: Types.ObjectId;
  eventId: string;
  eventType: string;
  payload: Record<string, unknown>;
  attempts: number;
  status: 'PENDING' | 'DELIVERED' | 'FAILED';
  nextAttemptAt: Date | null;
  responseStatus?: number;
  lastError?: string;
  deliveredAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export {
  WEBHOOK_TIMEOUT_MS,
  checkWebhookUrl,
  fetchTransport,
  viewOfDelivery,
  viewOfSubscription,
  type WebhookDeliveryView,
  type WebhookSubscriptionView,
  type WebhookTransport,
} from './partner_webhooks_views';

interface PartnerBookingRow {
  _id: Types.ObjectId;
  partnerId?: Types.ObjectId;
  pnr: string;
  status: string;
  tripId: Types.ObjectId;
  amountPaise: number;
  currency: string;
  passengers: Array<{ seatId: string; status: string }>;
}

@Injectable()
export class PartnerWebhooksCoreService implements OnModuleInit, DomainEventHandler {
  readonly name = 'partner-webhooks';
  readonly eventTypes: readonly string[] = WEBHOOK_EVENTS;
  private readonly logger = new Logger(PartnerWebhooksCoreService.name);
  /** Replaced in tests; the real one uses fetch with a 10 second timeout. */
  transport: WebhookTransport = fetchTransport;

  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly encryption: FieldEncryptionService,
    private readonly registry: DomainEventHandlerRegistry,
  ) {}

  private subscriptions() {
    return this.connection.collection<WebhookSubscriptionRow>('partner_webhook_subscriptions');
  }

  private deliveries() {
    return this.connection.collection<WebhookDeliveryRow>('partner_webhook_deliveries');
  }

  async onModuleInit(): Promise<void> {
    this.registry.register(this);
    await this.subscriptions().createIndex({ partnerId: 1, status: 1 });
    await this.deliveries().createIndex({ subscriptionId: 1, eventId: 1 }, { unique: true });
    await this.deliveries().createIndex({ status: 1, nextAttemptAt: 1 });
    await this.deliveries().createIndex({ partnerId: 1, createdAt: -1 });
  }

  // ----- subscriptions -----

  async listForPartner(partnerId: Types.ObjectId): Promise<WebhookSubscriptionView[]> {
    const rows = await this.subscriptions()
      .find({ partnerId, status: 'ACTIVE' })
      .sort({ createdAt: -1 })
      .toArray();
    return rows.map(viewOfSubscription);
  }

  async subscriptionById(id: string, partnerId?: Types.ObjectId): Promise<WebhookSubscriptionRow> {
    if (!Types.ObjectId.isValid(id))
      throw new ApiException('RESOURCE_NOT_FOUND', 'Webhook not found.');
    const row = await this.subscriptions().findOne({
      _id: new Types.ObjectId(id),
      status: 'ACTIVE',
      ...(partnerId ? { partnerId } : {}),
    });
    if (!row) throw new ApiException('RESOURCE_NOT_FOUND', 'Webhook not found.');
    return row;
  }

  /** Saves a subscription. The signing secret is returned once (`whsec_...`). */
  async subscribe(
    input: { partnerId: Types.ObjectId; url: string; events: string[] },
    session?: ClientSession,
  ): Promise<WebhookSubscriptionView & { secret: string }> {
    const events = [...new Set(input.events)].filter((e): e is WebhookEvent =>
      (WEBHOOK_EVENTS as readonly string[]).includes(e),
    );
    if (events.length === 0) {
      throw new ApiException(
        'VALIDATION_FAILED',
        `Choose at least one event: ${WEBHOOK_EVENTS.join(', ')}.`,
      );
    }
    const url = checkWebhookUrl(input.url, process.env.NODE_ENV === 'production');
    const active = await this.subscriptions().countDocuments({
      partnerId: input.partnerId,
      status: 'ACTIVE',
    });
    if (active >= 5)
      throw new ApiException('VALIDATION_FAILED', 'A partner can have at most 5 webhooks.');
    const secret = `whsec_${randomBytes(24).toString('base64url')}`;
    const now = new Date();
    const row: WebhookSubscriptionRow = {
      _id: new Types.ObjectId(),
      partnerId: input.partnerId,
      url,
      secretEncrypted: this.encryption.encrypt(secret),
      secretHint: secret.slice(-4),
      events,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    };
    await this.subscriptions().insertOne(row, session ? { session } : {});
    return { ...viewOfSubscription(row), secret };
  }

  async disable(
    row: WebhookSubscriptionRow,
    session?: ClientSession,
  ): Promise<WebhookSubscriptionRow> {
    await this.subscriptions().updateOne(
      { _id: row._id },
      { $set: { status: 'DISABLED', updatedAt: new Date() } },
      session ? { session } : {},
    );
    // Nothing more goes to an address that was removed
    await this.deliveries().updateMany(
      { subscriptionId: row._id, status: 'PENDING' },
      {
        $set: {
          status: 'FAILED',
          nextAttemptAt: null,
          lastError: 'Webhook removed',
          updatedAt: new Date(),
        },
      },
      session ? { session } : {},
    );
    return { ...row, status: 'DISABLED' };
  }

  // ----- deliveries -----

  async listDeliveries(filter: {
    partnerId?: Types.ObjectId;
    status?: string;
    page: number;
    pageSize: number;
  }) {
    const query = {
      ...(filter.partnerId ? { partnerId: filter.partnerId } : {}),
      ...(filter.status ? { status: filter.status as WebhookDeliveryRow['status'] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.deliveries()
        .find(query)
        .sort({ createdAt: -1 })
        .skip((filter.page - 1) * filter.pageSize)
        .limit(filter.pageSize)
        .toArray(),
      this.deliveries().countDocuments(query),
    ]);
    return { items: rows.map(viewOfDelivery), total };
  }

  async deliveryById(id: string): Promise<WebhookDeliveryRow> {
    if (!Types.ObjectId.isValid(id))
      throw new ApiException('RESOURCE_NOT_FOUND', 'Delivery not found.');
    const row = await this.deliveries().findOne({ _id: new Types.ObjectId(id) });
    if (!row) throw new ApiException('RESOURCE_NOT_FOUND', 'Delivery not found.');
    return row;
  }

  /** Admin: send a failed delivery again now (its subscription must still be active). */
  async retry(row: WebhookDeliveryRow, session: ClientSession): Promise<WebhookDeliveryRow> {
    if (row.status === 'DELIVERED')
      throw new ApiException('INVALID_STATE_TRANSITION', 'This delivery already arrived.');
    const subscription = await this.subscriptions().findOne(
      { _id: row.subscriptionId, status: 'ACTIVE' },
      { session },
    );
    if (!subscription)
      throw new ApiException('INVALID_STATE_TRANSITION', 'This webhook was removed.');
    const now = new Date();
    await this.deliveries().updateOne(
      { _id: row._id },
      { $set: { status: 'PENDING', nextAttemptAt: now, updatedAt: now } },
      { session },
    );
    return { ...row, status: 'PENDING', nextAttemptAt: now };
  }

  /** The event handler (worker): one delivery per matching subscription of the booking's partner. */
  async handle(event: DomainEventMessage): Promise<void> {
    if ((TRIP_WEBHOOK_EVENTS as readonly string[]).includes(event.type)) return this.handleTripEvent(event);
    const bookingIdText =
      typeof event.payload.bookingId === 'string' ? event.payload.bookingId : '';
    if (!Types.ObjectId.isValid(bookingIdText)) return;
    const booking = await this.connection
      .collection<PartnerBookingRow>('bookings')
      .findOne({ _id: new Types.ObjectId(bookingIdText) });
    if (!booking?.partnerId) return;
    const subscriptions = await this.subscriptions()
      .find({ partnerId: booking.partnerId, status: 'ACTIVE', events: event.type as WebhookEvent })
      .toArray();
    if (subscriptions.length === 0) return;
    // What the partner gets: its own booking as it is now, never the internal message texts
    const payload: Record<string, unknown> = {
      bookingId: booking._id.toHexString(),
      pnr: booking.pnr,
      status: booking.status,
      tripId: booking.tripId.toHexString(),
      amountPaise: booking.amountPaise,
      currency: booking.currency,
      activeSeatIds: booking.passengers
        .filter((p) => p.status !== 'CANCELLED')
        .map((p) => p.seatId),
      cancelledSeatIds: booking.passengers
        .filter((p) => p.status === 'CANCELLED')
        .map((p) => p.seatId),
      ...(typeof event.payload.refundId === 'string' ? { refundId: event.payload.refundId } : {}),
    };
    await this.queue(event, booking.partnerId, subscriptions, payload);
  }

  /**
   * A trip event: one delivery per subscribed partner that has live bookings on the trip. The
   * partner sees the trip's new state and its own booking ids only.
   */
  private async handleTripEvent(event: DomainEventMessage): Promise<void> {
    const tripIdText = typeof event.payload.tripId === 'string' ? event.payload.tripId : '';
    if (!Types.ObjectId.isValid(tripIdText)) return;
    const tripId = new Types.ObjectId(tripIdText);
    // The bookings read when the change was made; an older event without them reads them now
    const refs: PartnerBookingRef[] =
      partnerBookingsOf(event.payload) ?? (await partnerBookingsOnTrip(this.connection, tripId));
    const byPartner = bookingIdsByPartner(refs);
    if (byPartner.size === 0) return;
    const trip = await this.connection
      .collection<TripFacts>('trips')
      .findOne({ _id: tripId }, { projection: { status: 1, departureAt: 1 } });
    const common = tripWebhookFacts(event.type, event.payload, trip);
    const partnerIds = [...byPartner.keys()].map((id) => new Types.ObjectId(id));
    const subscriptions = await this.subscriptions()
      .find({ partnerId: { $in: partnerIds }, status: 'ACTIVE', events: event.type as WebhookEvent })
      .toArray();
    for (const partnerId of partnerIds) {
      const own = subscriptions.filter((subscription) => subscription.partnerId.equals(partnerId));
      if (own.length === 0) continue;
      await this.queue(event, partnerId, own, {
        ...common,
        bookingIds: byPartner.get(partnerId.toHexString()) ?? [],
      });
    }
  }

  /** One delivery per subscription; an event seen twice is queued once (unique subscription + event). */
  private async queue(
    event: DomainEventMessage,
    partnerId: Types.ObjectId,
    subscriptions: readonly WebhookSubscriptionRow[],
    payload: Record<string, unknown>,
  ): Promise<void> {
    const now = new Date();
    for (const subscription of subscriptions) {
      await this.deliveries().updateOne(
        { subscriptionId: subscription._id, eventId: event.eventId },
        {
          $setOnInsert: {
            _id: new Types.ObjectId(),
            partnerId,
            eventType: event.type,
            payload,
            attempts: 0,
            status: 'PENDING',
            nextAttemptAt: now,
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true },
      );
    }
  }

  /** The worker: sends what is due. Each delivery is claimed first, so two workers never send it twice at once. */
  async sendDue(
    now = new Date(),
  ): Promise<{ delivered: number; failed: number; retrying: number }> {
    const due = await this.deliveries()
      .find({ status: 'PENDING', nextAttemptAt: { $lte: now } })
      .sort({ nextAttemptAt: 1 })
      .limit(50)
      .toArray();
    const result = { delivered: 0, failed: 0, retrying: 0 };
    for (const delivery of due) {
      const claimed = await this.deliveries().updateOne(
        { _id: delivery._id, status: 'PENDING', nextAttemptAt: delivery.nextAttemptAt },
        { $set: { nextAttemptAt: new Date(now.getTime() + 5 * 60_000) } },
      );
      if (claimed.modifiedCount !== 1) continue;
      const subscription = await this.subscriptions().findOne({
        _id: delivery.subscriptionId,
        status: 'ACTIVE',
      });
      const attempts = delivery.attempts + 1;
      let status: number | undefined;
      let error = '';
      if (!subscription) {
        error = 'Webhook removed';
      } else {
        const body = JSON.stringify({
          id: delivery.eventId,
          type: delivery.eventType,
          createdAt: delivery.createdAt.toISOString(),
          data: delivery.payload,
        });
        const timestamp = String(Math.floor(Date.now() / 1000));
        try {
          const secret = this.encryption.decrypt(subscription.secretEncrypted);
          const signature = createHmac('sha256', secret)
            .update(`${timestamp}.${body}`)
            .digest('hex');
          const response = await this.transport(
            subscription.url,
            {
              'content-type': 'application/json',
              'user-agent': 'AbraTravels-Webhooks/1',
              'x-abra-event-id': delivery.eventId,
              'x-abra-event-type': delivery.eventType,
              'x-abra-timestamp': timestamp,
              'x-abra-signature': `sha256=${signature}`,
            },
            body,
          );
          status = response.status;
          if (status < 200 || status >= 300) error = `The partner answered ${status}`;
        } catch (sendError) {
          error = (sendError instanceof Error ? sendError.message : 'unknown').slice(0, 200);
        }
      }
      const giveUp = !subscription || attempts > WEBHOOK_RETRY_MINUTES.length;
      const set: Partial<WebhookDeliveryRow> = {
        attempts,
        updatedAt: new Date(),
        ...(status !== undefined ? { responseStatus: status } : {}),
      };
      if (!error) {
        Object.assign(set, {
          status: 'DELIVERED',
          deliveredAt: new Date(),
          nextAttemptAt: null,
          lastError: '',
        });
        result.delivered++;
      } else if (giveUp) {
        Object.assign(set, { status: 'FAILED', nextAttemptAt: null, lastError: error });
        result.failed++;
        this.logger.warn(
          { deliveryId: delivery._id.toHexString(), attempts },
          'A partner webhook failed for good',
        );
      } else {
        const wait = WEBHOOK_RETRY_MINUTES[attempts - 1] ?? 720;
        Object.assign(set, {
          nextAttemptAt: new Date(now.getTime() + wait * 60_000),
          lastError: error,
        });
        result.retrying++;
      }
      await this.deliveries().updateOne({ _id: delivery._id }, { $set: set });
    }
    return result;
  }
}
