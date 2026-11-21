/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import { Types } from 'mongoose';
import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  type Tokens,
} from '../modules/authentication/tests/auth-e2e.harness';
import { seedAndSignIn } from '../modules/rbac/tests/rbac-e2e.harness';
import { type DevelopmentPaymentGateway, PaymentGatewayProvider } from '../modules/payments/payment_gateway';

/*
 * Phase 11 launch readiness: the concurrency cases of documentation/seat-locking.md section 9, run
 * against the real HTTP app and a MongoDB replica set.
 *  - many customers on many seats of one trip at once: no seat held twice, the trip counts equal the seats
 *  - the same booking request sent 20 times at once: one booking
 *  - the same payment webhook delivered 10 times at once: one confirmation, one booking.confirmed event
 */

const API = '/api/v1';
const CUSTOMERS = 60;
const SEATS = 40;

describe('Launch concurrency e2e (abra_launch_concurrency_test)', () => {
  let context: AuthTestContext;
  const customers: Array<{ tokens: Tokens }> = [];
  const operatorId = new Types.ObjectId();
  const tripId = new Types.ObjectId();
  /** The first test may hold every seat of tripId; the booking and webhook cases use their own trip. */
  const quietTripId = new Types.ObjectId();
  const seats = () => context.connection.collection('seat_inventory');

  beforeAll(async () => {
    context = await createAuthTestApp({
      MONGODB_URI: 'mongodb://localhost:27017/abra_launch_concurrency_test?directConnection=true',
    });
    for (let i = 0; i < CUSTOMERS; i++) customers.push(await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] }));
    await context.connection.collection('trips').insertOne({
      _id: tripId,
      operatorId,
      status: 'SCHEDULED',
      departureAt: new Date(Date.now() + 2 * 86_400_000),
      bus: { berthType: 'SEATER' },
      boardingPoints: [],
      droppingPoints: [],
      seatCounts: { total: SEATS, available: SEATS, locked: 0, booked: 0, blocked: 0 },
    });
    await context.connection.collection('trips').insertOne({
      _id: quietTripId,
      operatorId,
      status: 'SCHEDULED',
      departureAt: new Date(Date.now() + 2 * 86_400_000),
      bus: { berthType: 'SEATER' },
      boardingPoints: [],
      droppingPoints: [],
      seatCounts: { total: 4, available: 4, locked: 0, booked: 0, blocked: 0 },
    });
    await seats().insertMany(
      Array.from({ length: 4 }, (_, i) => ({ tripId: quietTripId, operatorId, seatNumber: String(i + 1), deck: 'LOWER', seatType: 'SEATER', status: 'AVAILABLE', pricePaise: 60_000 })),
    );
    await seats().insertMany(
      Array.from({ length: SEATS }, (_, i) => ({
        tripId,
        operatorId,
        seatNumber: String(i + 1),
        deck: 'LOWER',
        seatType: 'SEATER',
        status: 'AVAILABLE',
        pricePaise: 60_000,
      })),
    );
  }, 600_000);

  afterAll(async () => {
    await context.close();
  }, 60_000);

  it(`${CUSTOMERS} customers asking for 2 of ${SEATS} seats at the same moment: no seat is held twice`, async () => {
    // Each customer wants two seats picked so that many asks overlap
    const asks = customers.map((_, i) => [String((i % SEATS) + 1), String(((i * 7) % SEATS) + 1)]);
    const answers = await Promise.all(
      customers.map((c, i) =>
        client(context)
          .post(`${API}/trips/${tripId.toHexString()}/seat-locks`)
          .set(...bearer(c.tokens))
          .send({ seatIds: [...new Set(asks[i])] }),
      ),
    );
    const statuses = answers.map((a) => a.status);
    // A winner gets the seats; everyone else is told the seats are taken (never a server error)
    expect(statuses.filter((s) => s !== 201 && s !== 409)).toEqual([]);
    const won = answers.filter((a) => a.status === 201).map((a) => dataOf<{ lockId: string; seatIds: string[] }>(a));
    // Every seat appears in at most one winning hold
    const held = won.flatMap((w) => w.seatIds);
    expect(new Set(held).size).toBe(held.length);
    // The rows agree with the answers, and the trip counts with the rows
    const locked = await seats().find({ tripId, status: 'LOCKED' }).toArray();
    expect(locked.map((s) => s.seatNumber as string).sort()).toEqual([...held].sort());
    const groups = await context.connection.collection('seat_lock_groups').countDocuments({ tripId, status: 'ACTIVE' });
    expect(groups).toBe(won.length);
    const trip = await context.connection.collection('trips').findOne({ _id: tripId });
    expect(trip?.seatCounts.locked).toBe(locked.length);
    expect(trip?.seatCounts.available + trip?.seatCounts.locked + trip?.seatCounts.booked + trip?.seatCounts.blocked).toBe(SEATS);
  }, 120_000);

  it('the same booking sent 20 times at once makes one booking', async () => {
    const caller = customers[0]!;
    const seatId = '1';
    const hold = dataOf<{ lockId: string }>(
      await client(context).post(`${API}/trips/${quietTripId.toHexString()}/seat-locks`).set(...bearer(caller.tokens)).send({ seatIds: [seatId] }).expect(201),
    );
    const body = {
      lockId: hold.lockId,
      passengers: [{ seatId, name: 'Kiran Rao', age: 40, gender: 'MALE' }],
      contact: { mobile: '9876512345', email: 'kiran@example.com' },
    };
    const answers = await Promise.all(
      Array.from({ length: 20 }, () => client(context).post(`${API}/bookings`).set(...bearer(caller.tokens)).send(body)),
    );
    const ok = answers.filter((a) => a.status === 201);
    const ids = new Set(ok.map((a) => dataOf<{ bookingId: string }>(a).bookingId));
    expect(ids.size).toBe(1);
    // Every copy gets the one booking (one booking per hold)
    expect(answers.map((a) => a.status).filter((s) => s !== 201)).toEqual([]);
    expect(await context.connection.collection('bookings').countDocuments({ lockId: hold.lockId })).toBe(1);
  }, 120_000);

  it('the same payment webhook delivered 10 times at once confirms once and tells once', async () => {
    const caller = customers[1]!;
    const seatId = '2';
    const hold = dataOf<{ lockId: string }>(
      await client(context).post(`${API}/trips/${quietTripId.toHexString()}/seat-locks`).set(...bearer(caller.tokens)).send({ seatIds: [seatId] }).expect(201),
    );
    const booking = dataOf<{ bookingId: string }>(
      await client(context)
        .post(`${API}/bookings`)
        .set(...bearer(caller.tokens))
        .send({ lockId: hold.lockId, passengers: [{ seatId, name: 'Meena Iyer', age: 29, gender: 'FEMALE' }], contact: { mobile: '9876511111', email: 'meena@example.com' } })
        .expect(201),
    );
    const order = dataOf<{ paymentId: string; gatewayOrderId: string; amountPaise: number }>(
      await client(context).post(`${API}/payments/orders`).set(...bearer(caller.tokens)).send({ bookingId: booking.bookingId }).expect(201),
    );
    const gateway = (await context.app.get(PaymentGatewayProvider).current()) as DevelopmentPaymentGateway;
    const raw = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_launch_1', order_id: order.gatewayOrderId, amount: order.amountPaise, currency: 'INR' } } },
    });
    const signature = gateway.signWebhookForDevelopment(Buffer.from(raw));
    const answers = await Promise.all(
      Array.from({ length: 10 }, () =>
        client(context)
          .post(`${API}/webhooks/payments/razorpay`)
          .set('Content-Type', 'application/json')
          .set('X-Razorpay-Signature', signature)
          .set('X-Razorpay-Event-Id', 'evt_launch_1')
          .send(raw),
      ),
    );
    // Every delivery is acknowledged (or asked to retry), none fails the booking
    expect(answers.every((a) => a.status === 200 || a.status === 409 || a.status === 503)).toBe(true);
    const outcomes = answers.filter((a) => a.status === 200).map((a) => dataOf<{ outcome: string }>(a).outcome);
    expect(outcomes.filter((o) => o === 'CONFIRMED').length).toBeLessThanOrEqual(1);
    const row = await context.connection.collection('bookings').findOne({ _id: new Types.ObjectId(booking.bookingId) });
    expect(row?.status).toBe('CONFIRMED');
    expect(await context.connection.collection('payments').countDocuments({ bookingId: new Types.ObjectId(booking.bookingId), status: 'SUCCESS' })).toBe(1);
    expect(await context.connection.collection('outbox_events').countDocuments({ type: 'booking.confirmed', aggregateId: booking.bookingId })).toBe(1);
    expect(await context.connection.collection('payment_gateway_events').countDocuments({ eventId: 'evt_launch_1' })).toBe(1);
    expect((await seats().findOne({ tripId: quietTripId, seatNumber: seatId }))?.status).toBe('BOOKED');
  }, 120_000);
  it('serves 600 seat-map reads, 60 at a time, with no server error (a local smoke figure, not the staging load test)', async () => {
    const timings: number[] = [];
    let serverErrors = 0;
    for (let wave = 0; wave < 10; wave++) {
      await Promise.all(
        Array.from({ length: 60 }, async () => {
          const started = performance.now();
          const res = await client(context).get(`${API}/trips/${tripId.toHexString()}/seats`);
          timings.push(performance.now() - started);
          if (res.status >= 500) serverErrors++;
        }),
      );
    }
    timings.sort((a, b) => a - b);
    const p = (q: number) => Math.round(timings[Math.min(timings.length - 1, Math.floor(q * timings.length))] ?? 0);
    // Printed for the launch report; the real figures come from the staging load test
    process.stdout.write(`seat map x${timings.length}: p50 ${p(0.5)} ms, p95 ${p(0.95)} ms, p99 ${p(0.99)} ms\n`);
    expect(serverErrors).toBe(0);
    expect(p(0.95)).toBeLessThan(3000);
  }, 180_000);
});
