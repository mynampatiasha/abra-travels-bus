import { Types } from 'mongoose';
import {
  bookingIdsByPartner,
  partnerBookingsOf,
  recordTripEvent,
  TRIP_WEBHOOK_EVENTS,
  tripWebhookFacts,
} from '../trip_webhook_events';
import { WEBHOOK_EVENTS } from '../partner_webhooks_core.service';

describe('trip webhook events', () => {
  const partnerA = new Types.ObjectId().toHexString();
  const partnerB = new Types.ObjectId().toHexString();
  const b1 = new Types.ObjectId().toHexString();
  const b2 = new Types.ObjectId().toHexString();
  const b3 = new Types.ObjectId().toHexString();

  it('the partner event list keeps the booking events first and adds the trip events', () => {
    expect(WEBHOOK_EVENTS.slice(0, 3)).toEqual(['booking.confirmed', 'booking.cancelled', 'refund.updated']);
    expect(WEBHOOK_EVENTS).toEqual(expect.arrayContaining([...TRIP_WEBHOOK_EVENTS]));
  });

  it('groups booking ids per partner, each once', () => {
    const grouped = bookingIdsByPartner([
      { partnerId: partnerA, bookingId: b1 },
      { partnerId: partnerB, bookingId: b2 },
      { partnerId: partnerA, bookingId: b3 },
      { partnerId: partnerA, bookingId: b1 },
    ]);
    expect(grouped.get(partnerA)).toEqual([b1, b3]);
    expect(grouped.get(partnerB)).toEqual([b2]);
  });

  it('reads partnerBookings from a payload and drops malformed entries; none means read them now', () => {
    expect(partnerBookingsOf({})).toBeNull();
    expect(
      partnerBookingsOf({
        partnerBookings: [{ partnerId: partnerA, bookingId: b1 }, { partnerId: 'x', bookingId: b2 }, 'junk', null],
      }),
    ).toEqual([{ partnerId: partnerA, bookingId: b1 }]);
  });

  it('a delay tells the minutes and the expected arrival, never the reason text', () => {
    const tripId = new Types.ObjectId();
    const facts = tripWebhookFacts(
      'trip.delayed',
      { tripId: tripId.toHexString(), status: 'DELAYED', minutes: 30, reason: 'Driver words', expectedArrivalAt: '2026-11-22T06:00:00.000Z' },
      { _id: tripId, status: 'DELAYED', departureAt: new Date('2026-11-21T21:00:00.000Z') },
    );
    expect(facts).toEqual({
      tripId: tripId.toHexString(),
      status: 'DELAYED',
      departureAt: '2026-11-21T21:00:00.000Z',
      delayMinutes: 30,
      expectedArrivalAt: '2026-11-22T06:00:00.000Z',
    });
  });

  it('a cancellation, departure and arrival carry only their own time', () => {
    const tripId = new Types.ObjectId();
    const payload = { tripId: tripId.toHexString(), cancelledAt: 'c', departedAt: 'd', arrivedAt: 'a', delayMinutes: 5 };
    expect(tripWebhookFacts('trip.cancelled', { ...payload, status: 'CANCELLED' }, null)).toEqual({
      tripId: tripId.toHexString(),
      status: 'CANCELLED',
      cancelledAt: 'c',
    });
    expect(tripWebhookFacts('trip.departed', payload, { _id: tripId, status: 'DEPARTED' })).toEqual({
      tripId: tripId.toHexString(),
      status: 'DEPARTED',
      departedAt: 'd',
    });
    expect(tripWebhookFacts('trip.arrived', payload, null)).toMatchObject({ arrivedAt: 'a' });
  });

  it('records the event in the given transaction with the partner bookings read in it', async () => {
    const tripId = new Types.ObjectId();
    const session = { inTransaction: () => true } as never;
    const find = jest.fn().mockReturnValue({
      toArray: jest.fn().mockResolvedValue([
        { _id: new Types.ObjectId(b1), partnerId: new Types.ObjectId(partnerA) },
        { _id: new Types.ObjectId(b2), partnerId: null },
      ]),
    });
    const connection = { collection: jest.fn().mockReturnValue({ find }) } as never;
    const outbox = { record: jest.fn().mockResolvedValue('evt-1') };
    await recordTripEvent(outbox as never, connection, 'trip.cancelled', tripId, { status: 'CANCELLED' }, session);
    expect(find.mock.calls[0][1]).toMatchObject({ session });
    expect(find.mock.calls[0][0]).toMatchObject({ tripId, status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED', 'COMPLETED'] } });
    expect(outbox.record).toHaveBeenCalledWith(
      {
        type: 'trip.cancelled',
        aggregateType: 'trip',
        aggregateId: tripId.toHexString(),
        payload: { status: 'CANCELLED', tripId: tripId.toHexString(), partnerBookings: [{ partnerId: partnerA, bookingId: b1 }] },
      },
      session,
    );
  });
});
