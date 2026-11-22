/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
import { Types } from 'mongoose';
import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  type Tokens,
} from '../../authentication/tests/auth-e2e.harness';
import { seedAndSignIn, type SeededUser } from '../../rbac/tests/rbac-e2e.harness';
import { DomainEventHandlerRegistry } from '../../../events/domain-event-handler.registry';
import { type DomainEventMessage } from '../../../events/domain-event.types';
import { EventRouter } from '../../notifications/event_router_core.service';
import { TripOperationsCoreService } from '../trip_operations_core.service';

/*
 * R-assistant-1: a delay or a cancellation reaches every passenger of the trip, once.
 *
 * The producer (recordTripEvent) puts the customers of the trip's active bookings (CUSTOMER
 * accounts only, never a partner) on the trip event as customerIds, and records one
 * booking.trip-delayed per active customer booking in the same transaction. The worker hands each
 * outbox event to its handlers; here every event is handed over twice (a relay that re-publishes)
 * and everybody is still told once. A partner booking's traveller is told by the partner, never by
 * Abra; the owner is told once.
 */

const API = '/api/v1';

describe('Trip delay and cancellation notices to passengers e2e (abra_trip_passenger_notices_test)', () => {
  let context: AuthTestContext;
  type Who = SeededUser & { tokens: Tokens };
  let owner: Who;
  let anna: Who;
  let ben: Who;
  let partnerUser: Who;

  const operatorId = new Types.ObjectId();
  const driverId = new Types.ObjectId();
  const partnerId = new Types.ObjectId();
  const delayedTrip = new Types.ObjectId();
  const cancelledTrip = new Types.ObjectId();
  const ids = {
    anna1: new Types.ObjectId(),
    anna2: new Types.ObjectId(),
    ben1: new Types.ObjectId(),
    benCancelled: new Types.ObjectId(),
    partner1: new Types.ObjectId(),
    annaOnCancelled: new Types.ObjectId(),
    partnerOnCancelled: new Types.ObjectId(),
  };
  const PARTNER_TRAVELLER_PHONE = '9000000009';
  const PARTNER_TRAVELLER_EMAIL = 'partner.traveller@example.com';

  const db = (name: string) => context.connection.collection(name);

  const tripDoc = (id: Types.ObjectId, hoursAhead: number) => {
    const departureAt = new Date(Date.now() + hoursAhead * 3_600_000);
    return {
      _id: id,
      operatorId,
      routeId: new Types.ObjectId(),
      route: 'Hyderabad to Bengaluru',
      busId: new Types.ObjectId(),
      travelDate: departureAt.toISOString().slice(0, 10),
      timezone: 'Asia/Kolkata',
      departureAt,
      arrivalAt: new Date(departureAt.getTime() + 9 * 3_600_000),
      departureMinuteOfDay: 1260,
      durationMinutes: 540,
      originCityId: new Types.ObjectId(),
      destinationCityId: new Types.ObjectId(),
      stopCityIds: [],
      boardingPoints: [],
      droppingPoints: [],
      bus: {
        name: 'Kaveri Express',
        registrationNumber: 'TS09UB4321',
        busTypeKey: 'AC_SLEEPER',
        busTypeName: 'AC Sleeper',
        isAc: true,
        berthType: 'SLEEPER',
        amenities: [],
      },
      startingFarePaise: 90_000,
      currency: 'INR',
      status: 'SCHEDULED',
      driverId,
      seatCounts: { total: 30, available: 26, locked: 0, booked: 4, blocked: 0 },
    };
  };

  const booking = (
    id: Types.ObjectId,
    tripId: Types.ObjectId,
    customerId: string,
    status: string,
    contact: { mobile: string; email: string },
    name: string,
    partner?: Types.ObjectId,
  ) => ({
    _id: id,
    tripId,
    operatorId,
    status,
    lockId: `lock-${id.toHexString()}`,
    pnr: `PNR${id.toHexString().slice(-6).toUpperCase()}`,
    amountPaise: 90_000,
    currency: 'INR',
    customerId: new Types.ObjectId(customerId),
    ...(partner ? { partnerId: partner, channel: 'PARTNER_API' } : { channel: 'MOBILE_APP' }),
    contact,
    passengers: [{ seatId: '1', name, status: status === 'CANCELLED' ? 'CANCELLED' : 'ACTIVE' }],
  });

  const messageOf = (row: any): DomainEventMessage => ({
    eventId: String(row.eventId),
    type: row.type as string,
    aggregateType: row.aggregateType as string,
    aggregateId: row.aggregateId as string,
    occurredAt: (row.occurredAt as Date).toISOString(),
    payload: row.payload as Record<string, unknown>,
  });

  /** What the worker does with each outbox event of a type: every handler, twice. */
  async function dispatchAll(type: string, filter: Record<string, unknown> = {}): Promise<any[]> {
    const rows = await db('outbox_events').find({ type, ...filter }).toArray();
    const handlers = context.app.get(DomainEventHandlerRegistry).handlersFor(type);
    for (const row of rows) {
      for (let round = 0; round < 2; round++) {
        for (const handler of handlers) await handler.handle(messageOf(row));
      }
    }
    return rows;
  }

  const notices = (who: { id: string }, type: string) =>
    db('notifications').find({ userId: new Types.ObjectId(who.id), type }).toArray();

  beforeAll(async () => {
    context = await createAuthTestApp({
      MONGODB_URI: 'mongodb://localhost:27017/abra_trip_passenger_notices_test?directConnection=true',
    });
    owner = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId } as never);
    anna = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'], userType: 'CUSTOMER' });
    ben = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'], userType: 'CUSTOMER' });
    // The partner's own account: a partner booking's buyer (customerId = the partner)
    partnerUser = await seedAndSignIn(context, {
      roleKeys: [],
      userType: 'PARTNER_USER',
      partnerId,
    } as never);
    await db('trips').insertMany([tripDoc(delayedTrip, 30), tripDoc(cancelledTrip, 54)]);
    const annaContact = { mobile: '9876500001', email: 'anna.trip@example.com' };
    await db('bookings').insertMany([
      // Anna has two bookings (one for her mother): one app notice, one message per booking contact
      booking(ids.anna1, delayedTrip, anna.id, 'CONFIRMED', annaContact, 'Anna R'),
      booking(ids.anna2, delayedTrip, anna.id, 'PARTIALLY_CANCELLED', { mobile: '9876500002', email: 'mother@example.com' }, 'Lakshmi R'),
      booking(ids.ben1, delayedTrip, ben.id, 'CONFIRMED', { mobile: '9876500003', email: 'ben.trip@example.com' }, 'Ben K'),
      // Cancelled before the delay: not told
      booking(ids.benCancelled, delayedTrip, ben.id, 'CANCELLED', { mobile: '9876500004', email: 'old@example.com' }, 'Ben K'),
      booking(
        ids.partner1,
        delayedTrip,
        partnerUser.id,
        'CONFIRMED',
        { mobile: PARTNER_TRAVELLER_PHONE, email: PARTNER_TRAVELLER_EMAIL },
        'Partner Traveller',
        partnerId,
      ),
      booking(ids.annaOnCancelled, cancelledTrip, anna.id, 'CONFIRMED', annaContact, 'Anna R'),
      booking(
        ids.partnerOnCancelled,
        cancelledTrip,
        partnerUser.id,
        'CONFIRMED',
        { mobile: PARTNER_TRAVELLER_PHONE, email: PARTNER_TRAVELLER_EMAIL },
        'Partner Traveller',
        partnerId,
      ),
    ]);
  }, 180_000);

  afterAll(async () => {
    for (const name of ['trips', 'bookings', 'outbox_events', 'notifications', 'messages', 'assistant_inbox']) {
      await context?.connection.collection(name).deleteMany({});
    }
    await context?.close();
  }, 60_000);

  it('a delay records the trip event with the customers and one booking.trip-delayed per active customer booking, in the change', async () => {
    await context.app.get(TripOperationsCoreService).delayTrip(
      delayedTrip.toHexString(),
      driverId.toHexString(),
      { delayMinutes: 40, reason: 'Heavy rain near Kurnool', proofNote: 'Highway police advisory' },
    );
    const tripEvents = await db('outbox_events')
      .find({ type: 'trip.delayed', aggregateId: delayedTrip.toHexString() })
      .toArray();
    expect(tripEvents).toHaveLength(1);
    const payload = tripEvents[0]!.payload as Record<string, unknown>;
    expect([...(payload.customerIds as string[])].sort()).toEqual([anna.id, ben.id].sort());
    // Never a partner's id, and the partner booking still travels to the partner webhook
    expect(payload.customerIds).not.toContain(partnerUser.id);
    expect(payload.partnerBookings).toEqual([
      { partnerId: partnerId.toHexString(), bookingId: ids.partner1.toHexString() },
    ]);

    const perBooking = await db('outbox_events').find({ type: 'booking.trip-delayed' }).toArray();
    expect(perBooking.map((row) => row.aggregateId).sort()).toEqual(
      [ids.anna1, ids.anna2, ids.ben1].map((id) => id.toHexString()).sort(),
    );
    const annaEvent = perBooking.find((row) => row.aggregateId === ids.anna1.toHexString())!;
    expect(annaEvent.payload).toMatchObject({
      bookingId: ids.anna1.toHexString(),
      customerId: anna.id,
      tripId: delayedTrip.toHexString(),
      tripEventId: tripEvents[0]!.eventId,
      route: 'Hyderabad to Bengaluru',
      minutes: 40,
      reason: 'Heavy rain near Kurnool',
      contactName: 'Anna R',
      contactPhone: '+919876500001',
      contactEmail: 'anna.trip@example.com',
    });
    expect(typeof (annaEvent.payload).newDepartureTime).toBe('string');
    expect((annaEvent.payload).newDepartureTime).not.toBe('');
  });

  it('each passenger gets the "Bus running late" app notice once, each booking contact the bus_delayed message once; the owner is told once', async () => {
    await dispatchAll('trip.delayed', { aggregateId: delayedTrip.toHexString() });
    await dispatchAll('booking.trip-delayed');

    for (const who of [anna, ben]) {
      const list = await notices(who, 'trip.delayed');
      expect(list).toHaveLength(1);
      expect(list[0]!.title).toBe('Bus running late');
      expect(list[0]!.body).toContain('40 minutes');
    }
    // The owner: one notice (staff and owners from the trip event; the booking events have none)
    const ownerList = await notices(owner, 'trip.delayed');
    expect(ownerList).toHaveLength(1);
    expect(await db('notifications').countDocuments({ type: 'booking.trip-delayed' })).toBe(0);

    // The message log: one WhatsApp and one e-mail per booking contact, never twice
    const messages = await db('messages').find({ kind: 'TRIP_DELAYED' }).toArray();
    const byBooking = new Map<string, any[]>();
    for (const row of messages) {
      const key = String(row.bookingId);
      byBooking.set(key, [...(byBooking.get(key) ?? []), row]);
    }
    expect([...byBooking.keys()].sort()).toEqual(
      [ids.anna1, ids.anna2, ids.ben1].map((id) => id.toHexString()).sort(),
    );
    for (const rows of byBooking.values()) {
      expect(rows.map((row) => row.channel).sort()).toEqual(['EMAIL', 'WHATSAPP']);
    }
    const mother = byBooking.get(ids.anna2.toHexString())!;
    expect(mother.map((row) => row.address).sort()).toEqual(['+919876500002', 'mother@example.com']);
    expect(mother.find((row) => row.channel === 'WHATSAPP').body).toContain('40 minutes');

    // The assistant inbox: once per person (it reads customerIds of the same event)
    expect(await db('assistant_inbox').countDocuments({ userId: new Types.ObjectId(anna.id) })).toBe(1);
    expect(await db('assistant_inbox').countDocuments({ userId: new Types.ObjectId(ben.id) })).toBe(1);
    // The app opens the trip from the inbox message
    const inbox = dataOf<{ unread: number; items: any[] }>(
      await client(context).get(`${API}/assistant/inbox`).set(...bearer(anna.tokens)).expect(200),
    );
    expect(inbox.unread).toBe(1);
    expect(inbox.items[0]).toMatchObject({
      kind: 'TRIP_DELAYED',
      tripId: delayedTrip.toHexString(),
      bookingId: null,
      read: false,
    });
  });

  it("a partner booking's traveller is not told by Abra (the partner tells them), nor the partner's account", async () => {
    expect(
      await db('messages').countDocuments({
        $or: [
          { bookingId: ids.partner1 },
          { address: { $in: [`+91${PARTNER_TRAVELLER_PHONE}`, PARTNER_TRAVELLER_EMAIL] } },
        ],
      }),
    ).toBe(0);
    expect(await db('notifications').countDocuments({ userId: new Types.ObjectId(partnerUser.id) })).toBe(0);
    expect(
      await db('assistant_inbox').countDocuments({ userId: new Types.ObjectId(partnerUser.id) }),
    ).toBe(0);
    // The cancelled booking's old contact is not told either
    expect(await db('messages').countDocuments({ bookingId: ids.benCancelled })).toBe(0);
  });

  it('a cancelled trip: one "Trip cancelled" notice per passenger and owner; the per-booking cancellation adds no second notice, and the message skips partner travellers', async () => {
    await client(context)
      .post(`${API}/client/trips/${cancelledTrip.toHexString()}/cancel`)
      .set(...bearer(owner.tokens))
      .send({ reason: 'Bus breakdown at the depot' })
      .expect(201);
    const [event] = await dispatchAll('trip.cancelled', { aggregateId: cancelledTrip.toHexString() });
    expect((event!.payload).customerIds).toEqual([anna.id]);
    // No booking.trip-cancelled: the refund worker's booking.cancelled sends that message (C22)
    expect(await db('outbox_events').countDocuments({ type: 'booking.trip-cancelled' })).toBe(0);

    const annaNotices = await notices(anna, 'trip.cancelled');
    expect(annaNotices).toHaveLength(1);
    expect(annaNotices[0]!.title).toBe('Trip cancelled');
    expect(await notices(owner, 'trip.cancelled')).toHaveLength(1);

    // What the refund worker then records for each booking (contract C22)
    const router = context.app.get(EventRouter);
    const cancelledEvent = (bookingId: Types.ObjectId, customerId: string, partner: boolean, phone: string, email: string) => ({
      eventId: new Types.ObjectId().toHexString(),
      type: 'booking.cancelled',
      aggregateType: 'booking',
      aggregateId: bookingId.toHexString(),
      occurredAt: new Date().toISOString(),
      payload: {
        bookingId: bookingId.toHexString(),
        customerId,
        operatorId: operatorId.toHexString(),
        pnr: 'PNRCANCEL',
        route: 'Hyderabad to Bengaluru',
        departureText: '24 Nov, 9:00 pm',
        seatsText: '1',
        contactName: 'Traveller',
        contactPhone: `+91${phone}`,
        contactEmail: email,
        cancelledBy: 'TRIP_CANCELLED',
        refundAmountText: 'Rs 945',
        ...(partner ? { partnerBooking: true } : {}),
      },
    });
    await router.handle(cancelledEvent(ids.annaOnCancelled, anna.id, false, '9876500001', 'anna.trip@example.com'));
    await router.handle(
      cancelledEvent(ids.partnerOnCancelled, partnerUser.id, true, PARTNER_TRAVELLER_PHONE, PARTNER_TRAVELLER_EMAIL),
    );

    // No second app notice for Anna or the owner
    expect(await notices(anna, 'booking.cancelled')).toHaveLength(0);
    expect(await notices(owner, 'booking.cancelled')).toHaveLength(0);
    // Anna's booking contact gets the trip_cancelled message; the partner's traveller does not
    const sent = await db('messages').find({ kind: 'TRIP_CANCELLED' }).toArray();
    expect(sent.map((row) => String(row.bookingId))).toEqual([
      ids.annaOnCancelled.toHexString(),
      ids.annaOnCancelled.toHexString(),
    ]);
    expect(sent.map((row) => row.channel).sort()).toEqual(['EMAIL', 'WHATSAPP']);
  });

  it('a customer who cancelled seats herself still gets her own notice (only TRIP_CANCELLED is folded into the trip notice)', async () => {
    await context.app.get(EventRouter).handle({
      eventId: new Types.ObjectId().toHexString(),
      type: 'booking.cancelled',
      aggregateType: 'booking',
      aggregateId: ids.anna1.toHexString(),
      occurredAt: new Date().toISOString(),
      payload: {
        bookingId: ids.anna1.toHexString(),
        customerId: anna.id,
        operatorId: operatorId.toHexString(),
        pnr: 'PNRSELF',
        route: 'Hyderabad to Bengaluru',
        seatsText: '1',
        contactName: 'Anna R',
        contactPhone: '+919876500001',
        contactEmail: 'anna.trip@example.com',
        cancelledBy: 'CUSTOMER',
        refundAmountText: 'Rs 500',
      },
    });
    expect(await notices(anna, 'booking.cancelled')).toHaveLength(1);
    expect(await notices(owner, 'booking.cancelled')).toHaveLength(1);
  });

  it('the trip delay is still in the owner notifications list of the client portal once', async () => {
    const list = dataOf<any[]>(
      await client(context).get(`${API}/notifications`).set(...bearer(owner.tokens)).expect(200),
    ).filter((notice) => notice.type === 'trip.delayed');
    expect(list).toHaveLength(1);
  });
});
