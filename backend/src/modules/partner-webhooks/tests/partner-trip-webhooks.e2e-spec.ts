/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { Types } from 'mongoose';
import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  type Tokens,
} from '../../authentication/tests/auth-e2e.harness';
import { seedAndSignIn } from '../../rbac/tests/rbac-e2e.harness';
import { DomainEventHandlerRegistry } from '../../../events/domain-event-handler.registry';
import { type DomainEventMessage } from '../../../events/domain-event.types';
import { TripOperationsCoreService } from '../../trip-operations/trip_operations_core.service';
import { PartnerWebhooksCoreService } from '../partner_webhooks_core.service';

/*
 * Trip events to partner webhooks (api-architecture.md "Webhooks out"): a delay and a
 * cancellation are recorded on the outbox once, in the transaction of the change; the worker
 * hands each event to the event router (owner notices, once) and to the partner webhooks, which
 * send one signed delivery to the partner that subscribed AND has live bookings on the trip, with
 * only that partner's booking ids.
 */

const API = '/api/v1';

describe('Trip events to partner webhooks e2e (abra_trip_webhooks_test)', () => {
  let context: AuthTestContext;
  let owner: { tokens: Tokens };
  let server: Server;
  let base = '';
  let received: Array<{
    path: string;
    headers: Record<string, string | string[] | undefined>;
    body: string;
  }> = [];

  const operatorId = new Types.ObjectId();
  const driverId = new Types.ObjectId();
  /** A: subscribed to the trip events, has bookings. B: subscribed, no bookings. C: bookings, not subscribed. */
  const partnerA = new Types.ObjectId();
  const partnerB = new Types.ObjectId();
  const partnerC = new Types.ObjectId();
  const delayedTrip = new Types.ObjectId();
  const cancelledTrip = new Types.ObjectId();
  const ids = {
    a1: new Types.ObjectId(),
    aCancelled: new Types.ObjectId(),
    c1: new Types.ObjectId(),
    customer1: new Types.ObjectId(),
    a3: new Types.ObjectId(),
    c3: new Types.ObjectId(),
  };
  const secrets: Record<string, string> = {};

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
    status: string,
    partnerId?: Types.ObjectId,
  ) => ({
    _id: id,
    tripId,
    operatorId,
    status,
    // bookings.lockId is unique: every booking has its own hold id
    lockId: `lock-${id.toHexString()}`,
    pnr: `PNR${id.toHexString().slice(-6).toUpperCase()}`,
    amountPaise: 90_000,
    currency: 'INR',
    customerId: partnerId ?? new Types.ObjectId(),
    ...(partnerId ? { partnerId, channel: 'PARTNER_API' } : { channel: 'MOBILE_APP' }),
    contact: { mobile: '9876512345', email: 'rider@example.com' },
    passengers: [{ seatId: '1', status: status === 'CANCELLED' ? 'CANCELLED' : 'ACTIVE' }],
  });

  /** What the worker does with each outbox event of the trip (dispatch processor). */
  async function dispatch(tripId: Types.ObjectId, type: string): Promise<DomainEventMessage> {
    const rows = await context.connection
      .collection('outbox_events')
      .find({ aggregateType: 'trip', aggregateId: tripId.toHexString(), type })
      .toArray();
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    const message: DomainEventMessage = {
      eventId: String(row.eventId),
      type: row.type as string,
      aggregateType: 'trip',
      aggregateId: tripId.toHexString(),
      occurredAt: (row.occurredAt as Date).toISOString(),
      payload: row.payload as Record<string, unknown>,
    };
    const handlers = context.app.get(DomainEventHandlerRegistry).handlersFor(type);
    expect(handlers.map((handler) => handler.name)).toEqual(
      expect.arrayContaining(['event-router', 'partner-webhooks']),
    );
    // Delivered twice (a relay crash re-publishes): everything happens once
    for (let round = 0; round < 2; round++) {
      for (const handler of handlers) await handler.handle(message);
    }
    return message;
  }

  const ownerNotices = async (type: string): Promise<any[]> =>
    dataOf<any[]>(
      await client(context)
        .get(`${API}/notifications`)
        .set(...bearer(owner.tokens))
        .expect(200),
    ).filter((notice) => notice.type === type);

  function verifySigned(entry: (typeof received)[number], partner: string): any {
    const expected = createHmac('sha256', secrets[partner]!)
      .update(`${String(entry.headers['x-abra-timestamp'])}.${entry.body}`)
      .digest('hex');
    expect(entry.headers['x-abra-signature']).toBe(`sha256=${expected}`);
    return JSON.parse(entry.body);
  }

  beforeAll(async () => {
    context = await createAuthTestApp({
      MONGODB_URI: 'mongodb://localhost:27017/abra_trip_webhooks_test?directConnection=true',
    });
    owner = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId } as never);
    await context.connection
      .collection('trips')
      .insertMany([tripDoc(delayedTrip, 30), tripDoc(cancelledTrip, 54)]);
    await context.connection.collection('bookings').insertMany([
      booking(ids.a1, delayedTrip, 'CONFIRMED', partnerA),
      booking(ids.aCancelled, delayedTrip, 'CANCELLED', partnerA),
      booking(ids.c1, delayedTrip, 'CONFIRMED', partnerC),
      booking(ids.customer1, delayedTrip, 'CONFIRMED'),
      booking(ids.a3, cancelledTrip, 'CONFIRMED', partnerA),
      booking(ids.c3, cancelledTrip, 'CONFIRMED', partnerC),
    ]);

    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')));
      req.on('end', () => {
        received.push({ path: req.url ?? '', headers: req.headers, body });
        res.statusCode = 200;
        res.end('ok');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const webhooks = context.app.get(PartnerWebhooksCoreService);
    const subscribe = async (name: string, partnerId: Types.ObjectId, events: string[]) => {
      const made = await webhooks.subscribe({ partnerId, url: `${base}/${name}`, events });
      secrets[name] = made.secret;
    };
    await subscribe('a', partnerA, ['trip.delayed', 'trip.cancelled']);
    await subscribe('b', partnerB, ['trip.delayed', 'trip.cancelled']);
    await subscribe('c', partnerC, ['booking.confirmed']);
  }, 180_000);

  afterAll(async () => {
    server?.close();
    for (const name of [
      'trips',
      'bookings',
      'outbox_events',
      'notifications',
      'partner_webhook_subscriptions',
      'partner_webhook_deliveries',
    ]) {
      await context?.connection.collection(name).deleteMany({});
    }
    await context?.close();
  }, 60_000);

  it('the trip events can be subscribed to; an unknown event is still refused', async () => {
    const webhooks = context.app.get(PartnerWebhooksCoreService);
    await expect(
      webhooks.subscribe({ partnerId: partnerB, url: `${base}/x`, events: ['trip.teleported'] }),
    ).rejects.toThrow(/Choose at least one event/);
  });

  it('a delay reported by the driver: one outbox event in the change, owner told once, only partner A gets one signed webhook', async () => {
    await context.app.get(TripOperationsCoreService).delayTrip(
      delayedTrip.toHexString(),
      driverId.toHexString(),
      { delayMinutes: 25, reason: 'Heavy rain near Kurnool', proofNote: 'Highway police advisory' },
    );
    const trip = await context.connection.collection('trips').findOne({ _id: delayedTrip });
    expect(trip?.status).toBe('DELAYED');
    expect(trip?.delayMinutes).toBe(25);

    // Not routed straight away any more: the notices come from the outbox event only
    expect(await ownerNotices('trip.delayed')).toHaveLength(0);
    const message = await dispatch(delayedTrip, 'trip.delayed');
    // The partners' live bookings were read in the same transaction; ids only
    expect(message.payload.partnerBookings).toEqual(
      expect.arrayContaining([
        { partnerId: partnerA.toHexString(), bookingId: ids.a1.toHexString() },
        { partnerId: partnerC.toHexString(), bookingId: ids.c1.toHexString() },
      ]),
    );
    expect(message.payload.partnerBookings).toHaveLength(2);

    const notices = await ownerNotices('trip.delayed');
    expect(notices).toHaveLength(1);
    expect(notices[0].body).toContain('25 minutes');

    received = [];
    const sent = await context.app.get(PartnerWebhooksCoreService).sendDue(new Date(Date.now() + 1_000));
    expect(sent).toEqual({ delivered: 1, failed: 0, retrying: 0 });
    expect(received.map((entry) => entry.path)).toEqual(['/a']);
    const body = verifySigned(received[0]!, 'a');
    expect(received[0]!.headers['x-abra-event-type']).toBe('trip.delayed');
    expect(body.type).toBe('trip.delayed');
    expect(body.data).toMatchObject({
      tripId: delayedTrip.toHexString(),
      status: 'DELAYED',
      bookingIds: [ids.a1.toHexString()],
      delayMinutes: 25,
    });
    // Nothing of other partners' or customers' bookings, no contact details, no free text
    for (const other of [ids.c1, ids.customer1, ids.aCancelled]) {
      expect(received[0]!.body).not.toContain(other.toHexString());
    }
    expect(received[0]!.body).not.toContain('9876512345');
    expect(received[0]!.body).not.toContain('rider@example.com');
    expect(received[0]!.body).not.toContain(partnerC.toHexString());

    // Sending again sends nothing more
    received = [];
    expect((await context.app.get(PartnerWebhooksCoreService).sendDue(new Date(Date.now() + 2_000))).delivered).toBe(0);
    expect(received).toHaveLength(0);
    expect(
      await context.connection
        .collection('partner_webhook_deliveries')
        .countDocuments({ eventType: 'trip.delayed' }),
    ).toBe(1);
  });

  it('a cancellation from the client portal reaches partner A once, even after the refund worker cancelled its booking', async () => {
    const cancelled = dataOf<any>(
      await client(context)
        .post(`${API}/client/trips/${cancelledTrip.toHexString()}/cancel`)
        .set(...bearer(owner.tokens))
        .send({ reason: 'Bus breakdown at the depot' })
        .expect(201),
    );
    expect(cancelled.status).toBe('CANCELLED');

    // The refund worker may cancel the bookings before the event is handled (contract C22)
    await context.connection
      .collection('bookings')
      .updateMany({ tripId: cancelledTrip }, { $set: { status: 'CANCELLED' } });

    expect(await ownerNotices('trip.cancelled')).toHaveLength(0);
    await dispatch(cancelledTrip, 'trip.cancelled');
    expect(await ownerNotices('trip.cancelled')).toHaveLength(1);

    received = [];
    const sent = await context.app.get(PartnerWebhooksCoreService).sendDue(new Date(Date.now() + 1_000));
    expect(sent.delivered).toBe(1);
    expect(received.map((entry) => entry.path)).toEqual(['/a']);
    const body = verifySigned(received[0]!, 'a');
    expect(body.type).toBe('trip.cancelled');
    expect(body.data).toMatchObject({
      tripId: cancelledTrip.toHexString(),
      status: 'CANCELLED',
      bookingIds: [ids.a3.toHexString()],
    });
    expect(typeof body.data.cancelledAt).toBe('string');
    expect(received[0]!.body).not.toContain(ids.c3.toHexString());
    expect(received[0]!.body).not.toContain('Bus breakdown');
  });

  it('a failed trip change records no event', async () => {
    const before = await context.connection.collection('outbox_events').countDocuments({});
    // Cancelling an already cancelled trip is refused; nothing is recorded
    await client(context)
      .post(`${API}/client/trips/${cancelledTrip.toHexString()}/cancel`)
      .set(...bearer(owner.tokens))
      .send({ reason: 'Again' })
      .expect(409);
    expect(await context.connection.collection('outbox_events').countDocuments({})).toBe(before);
  });
});
