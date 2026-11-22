/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access -- jest mock calls are untyped */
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

  /** A connection whose collections answer like MongoDB would for this trip. */
  function fakeConnection(rows: {
    partnerRows: unknown[];
    customerRows: unknown[];
    users: unknown[];
    trip?: unknown;
  }) {
    const bookingsFind = jest.fn((filter: Record<string, unknown>, _options?: unknown) => ({
      toArray: jest
        .fn()
        .mockResolvedValue('partnerId' in filter ? rows.partnerRows : rows.customerRows),
    }));
    const usersFind = jest.fn().mockReturnValue({ toArray: jest.fn().mockResolvedValue(rows.users) });
    const tripsFindOne = jest.fn().mockResolvedValue(rows.trip ?? null);
    const connection = {
      collection: jest.fn((name: string) =>
        name === 'bookings'
          ? { find: bookingsFind }
          : name === 'users'
            ? { find: usersFind }
            : { findOne: tripsFindOne },
      ),
    } as never;
    return { connection, bookingsFind, usersFind };
  }

  it('records the event in the given transaction with the partner bookings read in it', async () => {
    const tripId = new Types.ObjectId();
    const session = { inTransaction: () => true } as never;
    const { connection, bookingsFind } = fakeConnection({
      partnerRows: [
        { _id: new Types.ObjectId(b1), partnerId: new Types.ObjectId(partnerA) },
        { _id: new Types.ObjectId(b2), partnerId: null },
      ],
      customerRows: [],
      users: [],
    });
    const outbox = { record: jest.fn().mockResolvedValue('evt-1') };
    await recordTripEvent(outbox as never, connection, 'trip.cancelled', tripId, { status: 'CANCELLED' }, session);
    expect(bookingsFind.mock.calls[0]![1]).toMatchObject({ session });
    expect(bookingsFind.mock.calls[0]![0]).toMatchObject({ tripId, status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED', 'COMPLETED'] } });
    expect(outbox.record).toHaveBeenCalledWith(
      {
        type: 'trip.cancelled',
        aggregateType: 'trip',
        aggregateId: tripId.toHexString(),
        payload: {
          status: 'CANCELLED',
          tripId: tripId.toHexString(),
          partnerBookings: [{ partnerId: partnerA, bookingId: b1 }],
          customerIds: [],
        },
      },
      session,
    );
  });

  it('a delay carries the customers (CUSTOMER accounts only) and records one booking.trip-delayed per customer booking', async () => {
    const tripId = new Types.ObjectId();
    const session = { inTransaction: () => true } as never;
    const anna = new Types.ObjectId();
    const notACustomer = new Types.ObjectId();
    const annaBooking = new Types.ObjectId();
    const { connection, bookingsFind, usersFind } = fakeConnection({
      partnerRows: [],
      customerRows: [
        {
          _id: annaBooking,
          customerId: anna,
          pnr: 'ABR123',
          contact: { mobile: '9876500001', email: 'anna@example.com' },
          passengers: [{ name: 'Anna R', status: 'ACTIVE' }],
        },
        // A booking whose buyer is not a customer account (for example a partner): never told
        { _id: new Types.ObjectId(), customerId: notACustomer, passengers: [] },
      ],
      users: [{ _id: anna }],
      trip: { departureAt: new Date('2026-11-24T15:30:00.000Z'), timezone: 'Asia/Kolkata' },
    });
    const outbox = { record: jest.fn().mockResolvedValue('evt-trip') };
    await recordTripEvent(
      outbox as never,
      connection,
      'trip.delayed',
      tripId,
      { route: 'Hyderabad to Bengaluru', minutes: 30, delayMinutes: 30, reason: 'Rain', status: 'DELAYED' },
      session,
    );
    // Active bookings only, no partner booking, read in the transaction
    expect(bookingsFind.mock.calls[1]![0]).toMatchObject({
      tripId,
      status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED'] },
      $and: [
        { $or: [{ partnerId: { $exists: false } }, { partnerId: null }] },
        { channel: { $ne: 'PARTNER_API' } },
      ],
    });
    expect(bookingsFind.mock.calls[1]![1]).toMatchObject({ session });
    expect(usersFind.mock.calls[0]![0]).toMatchObject({ userType: 'CUSTOMER' });
    expect(outbox.record).toHaveBeenCalledTimes(2);
    expect(outbox.record.mock.calls[0]![0].payload.customerIds).toEqual([anna.toHexString()]);
    const perBooking = outbox.record.mock.calls[1]![0];
    expect(perBooking).toMatchObject({
      type: 'booking.trip-delayed',
      aggregateType: 'booking',
      aggregateId: annaBooking.toHexString(),
      payload: {
        bookingId: annaBooking.toHexString(),
        customerId: anna.toHexString(),
        tripEventId: 'evt-trip',
        pnr: 'ABR123',
        minutes: 30,
        reason: 'Rain',
        contactName: 'Anna R',
        contactPhone: '+919876500001',
        contactEmail: 'anna@example.com',
        // 9:00 pm in India plus 30 minutes
        newDepartureTime: '24 Nov, 9:30 pm',
      },
    });
    expect(outbox.record.mock.calls[1]![1]).toBe(session);
  });

  it('departed carries no customerIds and records nothing per booking', async () => {
    const tripId = new Types.ObjectId();
    const session = { inTransaction: () => true } as never;
    const { connection, bookingsFind } = fakeConnection({ partnerRows: [], customerRows: [], users: [] });
    const outbox = { record: jest.fn().mockResolvedValue('evt-2') };
    await recordTripEvent(outbox as never, connection, 'trip.departed', tripId, { status: 'DEPARTED' }, session);
    expect(bookingsFind).toHaveBeenCalledTimes(1);
    expect(outbox.record).toHaveBeenCalledTimes(1);
    expect(outbox.record.mock.calls[0]![0].payload).not.toHaveProperty('customerIds');
  });
});
