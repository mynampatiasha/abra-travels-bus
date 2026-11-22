import { type ClientSession, type Connection, Types } from 'mongoose';
import { type DomainEvent } from '../../events/domain-event.types';
import { type OutboxService } from '../../events/outbox.service';

/*
 * Trip events on the outbox (api-architecture.md "Webhooks out"). A trip change (delayed,
 * cancelled, departed, arrived) is recorded with OutboxService.record in the same transaction as
 * the change. The worker hands it to every handler registered for its type: the event router
 * (customer, driver and operator notices, exactly once, from this one event) and the partner
 * webhooks (one delivery per partner that has live bookings on the trip and subscribed).
 *
 * The partners' bookings are read inside the same transaction and travel with the event as ids
 * only (`partnerBookings`), so a cancellation still reaches the partner even if the refund
 * worker has already cancelled its bookings by the time the event is handled.
 */

/** Trip events a partner can subscribe to. */
export const TRIP_WEBHOOK_EVENTS = [
  'trip.delayed',
  'trip.cancelled',
  'trip.departed',
  'trip.arrived',
] as const;
export type TripWebhookEvent = (typeof TRIP_WEBHOOK_EVENTS)[number];

/** Booking states that count as "travelling on the trip" for a trip event. */
export const LIVE_BOOKING_STATUSES = ['CONFIRMED', 'PARTIALLY_CANCELLED', 'COMPLETED'] as const;

export interface PartnerBookingRef {
  partnerId: string;
  bookingId: string;
}

interface BookingIdsRow {
  _id: Types.ObjectId;
  partnerId?: Types.ObjectId | null;
}

/** The partner bookings live on a trip right now (read in the caller's transaction). */
export async function partnerBookingsOnTrip(
  connection: Connection,
  tripId: Types.ObjectId,
  session?: ClientSession,
): Promise<PartnerBookingRef[]> {
  const rows = await connection
    .collection<BookingIdsRow>('bookings')
    .find(
      {
        tripId,
        partnerId: { $exists: true, $ne: null },
        status: { $in: [...LIVE_BOOKING_STATUSES] },
      },
      { ...(session ? { session } : {}), projection: { _id: 1, partnerId: 1 } },
    )
    .toArray();
  return rows
    .filter((row) => row.partnerId)
    .map((row) => ({ partnerId: row.partnerId!.toHexString(), bookingId: row._id.toHexString() }));
}

/**
 * Records a trip event on the outbox inside `session` (the transaction of the change), with the
 * partner bookings of the trip attached.
 */
export async function recordTripEvent(
  outbox: OutboxService,
  connection: Connection,
  type: TripWebhookEvent,
  tripId: Types.ObjectId,
  payload: Record<string, unknown>,
  session: ClientSession,
): Promise<string> {
  const partnerBookings = await partnerBookingsOnTrip(connection, tripId, session);
  const event: DomainEvent = {
    type,
    aggregateType: 'trip',
    aggregateId: tripId.toHexString(),
    payload: { ...payload, tripId: tripId.toHexString(), partnerBookings },
  };
  return outbox.record(event, session);
}

/** `partnerBookings` of an event payload, checked (anything malformed is left out). */
export function partnerBookingsOf(payload: Record<string, unknown>): PartnerBookingRef[] | null {
  const list = payload.partnerBookings;
  if (!Array.isArray(list)) return null;
  return list.filter(
    (item): item is PartnerBookingRef =>
      typeof item === 'object' &&
      item !== null &&
      Types.ObjectId.isValid(String((item as PartnerBookingRef).partnerId)) &&
      Types.ObjectId.isValid(String((item as PartnerBookingRef).bookingId)),
  );
}

/** Booking ids per partner, each once. */
export function bookingIdsByPartner(refs: readonly PartnerBookingRef[]): Map<string, string[]> {
  const byPartner = new Map<string, string[]>();
  for (const ref of refs) {
    const list = byPartner.get(ref.partnerId) ?? [];
    if (!list.includes(ref.bookingId)) list.push(ref.bookingId);
    byPartner.set(ref.partnerId, list);
  }
  return byPartner;
}

export interface TripFacts {
  _id: Types.ObjectId;
  status: string;
  departureAt?: Date;
}

/**
 * What every partner of the trip is told about it: the trip, its new status and the facts of
 * the change (minutes late, when it was cancelled, departed or arrived). Never the operator's or
 * driver's own words, never anything about a booking.
 */
export function tripWebhookFacts(
  type: string,
  payload: Record<string, unknown>,
  trip: TripFacts | null,
): Record<string, unknown> {
  const text = (key: string): string | undefined => {
    const value = payload[key];
    return typeof value === 'string' && value !== '' ? value : undefined;
  };
  const number = (key: string): number | undefined => {
    const value = payload[key];
    return typeof value === 'number' ? value : undefined;
  };
  const facts: Record<string, unknown> = {
    tripId: text('tripId') ?? trip?._id.toHexString() ?? '',
    status: text('status') ?? trip?.status ?? '',
  };
  if (trip?.departureAt) facts.departureAt = trip.departureAt.toISOString();
  const add = (key: string, value: unknown) => {
    if (value !== undefined) facts[key] = value;
  };
  if (type === 'trip.delayed') {
    add('delayMinutes', number('delayMinutes') ?? number('minutes'));
    add('expectedArrivalAt', text('expectedArrivalAt'));
  }
  if (type === 'trip.cancelled') add('cancelledAt', text('cancelledAt'));
  if (type === 'trip.departed') add('departedAt', text('departedAt'));
  if (type === 'trip.arrived') add('arrivedAt', text('arrivedAt'));
  return facts;
}
