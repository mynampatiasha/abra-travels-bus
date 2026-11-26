import { Types } from 'mongoose';
import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  errorCodeOf,
  type Tokens,
} from '../../authentication/tests/auth-e2e.harness';
import { seedAndSignIn } from '../../rbac/tests/rbac-e2e.harness';
import { RefundsAdminService } from '../refunds_admin_manage.service';
import {
  type CancelQuoteView,
  type CancelResultView,
  type RefundView,
} from '../refunds_customer.service';
import { type MyTripView } from '../my_trips_customer.service';

const API = '/api/v1';
const NOTE = Buffer.from('Bank statement shows the refund was already paid.\n', 'utf8');
interface Caller {
  tokens: Tokens;
}

describe('Cancellation and refunds e2e (abra_phase34_test)', () => {
  let context: AuthTestContext;
  let anna: Caller;
  let ben: Caller;
  let admin: Caller;
  let support: Caller;
  let accounts: Caller;
  const operatorId = new Types.ObjectId();
  const tripId = new Types.ObjectId();
  const slabIds: Types.ObjectId[] = [];

  const auth = (caller: Caller) => bearer(caller.tokens);
  const seats = () => context.connection.collection('seat_inventory');
  const trips = () => context.connection.collection('trips');
  const bookings = () => context.connection.collection('bookings');
  const refunds = () => context.connection.collection('refunds');
  const passenger = (seatId: string, name: string) => ({ seatId, name, age: 30, gender: 'FEMALE' });
  const contact = { mobile: '9876543210', email: 'asha@example.com' };

  /** Holds, books and pays (development gateway) the seats; returns the booking id. */
  async function bookAndPay(caller: Caller, seatIds: string[], onTrip = tripId): Promise<string> {
    const hold = dataOf<{ lockId: string }>(
      await client(context)
        .post(`${API}/trips/${onTrip.toHexString()}/seat-locks`)
        .set(...auth(caller))
        .send({ seatIds })
        .expect(201),
    );
    const booking = dataOf<{ bookingId: string }>(
      await client(context)
        .post(`${API}/bookings`)
        .set(...auth(caller))
        .send({
          lockId: hold.lockId,
          passengers: seatIds.map((s, i) => passenger(s, `Passenger ${i + 1}`)),
          contact,
        })
        .expect(201),
    );
    const order = dataOf<{ paymentId: string; accountName: string }>(
      await client(context)
        .post(`${API}/payments/orders`)
        .set(...auth(caller))
        .send({ bookingId: booking.bookingId })
        .expect(201),
    );
    expect(order.accountName).toBe('Abra Travels');
    await client(context)
      .post(`${API}/payments/${order.paymentId}/dev-complete`)
      .set(...auth(caller))
      .send({ outcome: 'success' })
      .expect(200);
    return booking.bookingId;
  }

  const seatStatus = async (seatNumber: string, onTrip = tripId) =>
    (await seats().findOne({ tripId: onTrip, seatNumber }))?.status as string;
  const counts = async (onTrip = tripId) =>
    (await trips().findOne({ _id: onTrip }))?.seatCounts as { booked: number; available: number };
  const worker = () => context.app.get(RefundsAdminService);

  async function addTrip(id: Types.ObjectId, hoursAhead: number): Promise<void> {
    await trips().insertOne({
      _id: id,
      operatorId,
      status: 'SCHEDULED',
      departureAt: new Date(Date.now() + hoursAhead * 3_600_000),
      bus: { berthType: 'SEATER' },
      boardingPoints: [],
      droppingPoints: [],
      seatCounts: { total: 8, available: 8, locked: 0, booked: 0, blocked: 0 },
    });
    await seats().insertMany(
      Array.from({ length: 8 }, (_, index) => ({
        tripId: id,
        operatorId,
        seatNumber: String(index + 1),
        deck: 'LOWER',
        seatType: 'SEATER',
        status: 'AVAILABLE',
        pricePaise: 100_000,
      })),
    );
  }

  beforeAll(async () => {
    context = await createAuthTestApp({
      MONGODB_URI: 'mongodb://localhost:27017/abra_phase34_test?directConnection=true',
    });
    anna = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });
    ben = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });
    admin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    support = await seedAndSignIn(context, { roleKeys: ['SUPPORT'] });
    accounts = await seedAndSignIn(context, { roleKeys: ['ACCOUNTS'] });
    // The admin refund slabs: 48 h or more 90%, 24 h 75%, 0 h nothing
    for (const [hoursBefore, refundPct] of [
      [48, 90],
      [24, 75],
      [0, 0],
    ] as const) {
      const id = new Types.ObjectId();
      slabIds.push(id);
      await context.connection
        .collection('refund_slabs')
        .insertOne({ _id: id, hoursBefore, refundPct, deletedAt: null });
    }
    // 30 hours ahead: the 75% slab applies
    await addTrip(tripId, 30);
  }, 180_000);

  afterAll(async () => {
    await context.close();
  }, 60_000);

  it('quotes the refund from the slab the booking was sold under, without GST and fee', async () => {
    const bookingId = await bookAndPay(anna, ['1', '2']);
    const quote = dataOf<CancelQuoteView>(
      await client(context)
        .get(`${API}/customer/bookings/${bookingId}/cancel-quote?seats=2`)
        .set(...auth(anna))
        .expect(200),
    );
    expect(quote.refundPercent).toBe(75);
    expect(quote.hoursBefore).toBeGreaterThanOrEqual(29);
    expect(quote.selectedSeatIds).toEqual(['2']);
    expect(quote.farePaise).toBe(100_000);
    expect(quote.refundPaise).toBe(75_000);
    expect(quote.chargePaise).toBe(25_000);
    expect(quote.seats).toHaveLength(2);
    // Another customer cannot read it
    await client(context)
      .get(`${API}/customer/bookings/${bookingId}/cancel-quote`)
      .set(...auth(ben))
      .expect(404);
    // A seat that is not on the booking is refused
    const wrong = await client(context)
      .get(`${API}/customer/bookings/${bookingId}/cancel-quote?seats=7`)
      .set(...auth(anna))
      .expect(400);
    expect(errorCodeOf(wrong)).toBe('VALIDATION_FAILED');
  });

  it('cancels one passenger, puts the seat back on sale at once and keeps the counts equal to the bookings', async () => {
    const bookingId = await bookAndPay(anna, ['3', '4']);
    expect(await seatStatus('3')).toBe('BOOKED');
    const bookedBefore = (await counts()).booked;

    const result = dataOf<CancelResultView>(
      await client(context)
        .post(`${API}/customer/bookings/${bookingId}/cancel`)
        .set(...auth(anna))
        .send({ seatIds: ['4'], reason: 'Change of plans' })
        .expect(201),
    );
    expect(result.status).toBe('PARTIALLY_CANCELLED');
    expect(result.cancelledSeatIds).toEqual(['4']);
    expect(result.activeSeatIds).toEqual(['3']);
    expect(result.refund?.status).toBe('INITIATED');
    expect(result.refund?.amountPaise).toBe(75_000);

    // The seat is free again and the trip counts follow the seats
    expect(await seatStatus('4')).toBe('AVAILABLE');
    expect(await seatStatus('3')).toBe('BOOKED');
    expect((await counts()).booked).toBe(bookedBefore - 1);
    const active = await bookings()
      .aggregate<{ n: number }>([
        { $match: { tripId, status: { $in: ['CONFIRMED', 'PARTIALLY_CANCELLED'] } } },
        { $unwind: '$passengers' },
        { $match: { 'passengers.status': 'ACTIVE' } },
        { $count: 'n' },
      ])
      .toArray();
    expect((await counts()).booked).toBe(active[0]?.n ?? 0);

    // The passenger is marked inside the booking (contract C18)
    const stored = await bookings().findOne({ _id: new Types.ObjectId(bookingId) });
    const four = (
      stored?.passengers as Array<{
        seatId: string;
        status: string;
        cancelledAt?: Date;
        refundId?: Types.ObjectId;
      }>
    ).find((p) => p.seatId === '4');
    expect(four?.status).toBe('CANCELLED');
    expect(four?.cancelledAt).toBeInstanceOf(Date);
    expect(four?.refundId).toBeDefined();

    // Another customer can buy the seat at once
    const benHold = dataOf<{ lockId: string }>(
      await client(context)
        .post(`${API}/trips/${tripId.toHexString()}/seat-locks`)
        .set(...auth(ben))
        .send({ seatIds: ['4'] })
        .expect(201),
    );
    await client(context)
      .delete(`${API}/seat-locks/${benHold.lockId}`)
      .set(...auth(ben))
      .expect(200);

    // The same seat cannot be cancelled twice
    const twice = await client(context)
      .post(`${API}/customer/bookings/${bookingId}/cancel`)
      .set(...auth(anna))
      .send({ seatIds: ['4'], reason: 'Again' })
      .expect(400);
    expect(errorCodeOf(twice)).toBe('VALIDATION_FAILED');

    // The ticket now lists only the passenger still travelling
    const ticket = dataOf<{ passengers: Array<{ seatId: string }> }>(
      await client(context)
        .get(`${API}/bookings/${bookingId}/ticket`)
        .set(...auth(anna))
        .expect(200),
    );
    expect(ticket.passengers.map((p) => p.seatId)).toEqual(['3']);

    // The booking.cancelled event is in the outbox once
    const events = await context.connection
      .collection('outbox_events')
      .countDocuments({ type: 'booking.cancelled', aggregateId: bookingId });
    expect(events).toBe(1);

    // My trips: upcoming, and under Cancelled too
    const upcoming = dataOf<{ items: MyTripView[] }>(
      await client(context)
        .get(`${API}/customer/bookings?tab=upcoming`)
        .set(...auth(anna))
        .expect(200),
    );
    expect(upcoming.items.some((b) => b.bookingId === bookingId)).toBe(true);
    const cancelled = dataOf<{ items: MyTripView[] }>(
      await client(context)
        .get(`${API}/customer/bookings?tab=cancelled`)
        .set(...auth(anna))
        .expect(200),
    );
    const item = cancelled.items.find((b) => b.bookingId === bookingId);
    expect(item?.cancelledSeatIds).toEqual(['4']);
    expect(item?.refunds).toHaveLength(1);
    expect(item?.canCancel).toBe(true);
  }, 120_000);

  it('runs a refund through approval, the worker and the gateway, then the booking is REFUNDED', async () => {
    const bookingId = await bookAndPay(anna, ['5']);
    const result = dataOf<CancelResultView>(
      await client(context)
        .post(`${API}/customer/bookings/${bookingId}/cancel`)
        .set(...auth(anna))
        .send({ seatIds: ['5'], reason: 'Booked by mistake' })
        .expect(201),
    );
    expect(result.status).toBe('REFUND_PENDING');
    const refundId = result.refund?.id ?? '';

    // Support cannot see refunds; Accounts can approve
    await client(context)
      .get(`${API}/admin/refunds`)
      .set(...auth(support))
      .expect(403);
    const summary = dataOf<{ waiting: number }>(
      await client(context)
        .get(`${API}/admin/refunds/summary`)
        .set(...auth(accounts))
        .expect(200),
    );
    expect(summary.waiting).toBeGreaterThanOrEqual(1);
    const list = await client(context)
      .get(`${API}/admin/refunds?status=INITIATED`)
      .set(...auth(accounts))
      .expect(200);
    expect(dataOf<Array<{ id: string }>>(list).some((r) => r.id === refundId)).toBe(true);

    const approved = dataOf<RefundView>(
      await client(context)
        .post(`${API}/admin/refunds/${refundId}/approve`)
        .set(...auth(accounts))
        .expect(200),
    );
    expect(approved.status).toBe('PROCESSING');
    await client(context)
      .post(`${API}/admin/refunds/${refundId}/approve`)
      .set(...auth(accounts))
      .expect(409);

    // The worker sends it to the (development) gateway, which pays at once
    await worker().sendDue(new Date(Date.now() + 1_000));
    const done = await refunds().findOne({ _id: new Types.ObjectId(refundId) });
    expect(done?.status).toBe('COMPLETED');
    expect(done?.reference).toMatch(/^dev_refund_/);
    expect((await bookings().findOne({ _id: new Types.ObjectId(bookingId) }))?.status).toBe(
      'REFUNDED',
    );
    const payment = await context.connection
      .collection('payments')
      .findOne({ bookingId: new Types.ObjectId(bookingId), status: 'SUCCESS' });
    expect(payment?.refundedPaise).toBe(75_000);

    // The customer sees it, newest first
    const mine = dataOf<RefundView[]>(
      await client(context)
        .get(`${API}/customer/refunds/${bookingId}`)
        .set(...auth(anna))
        .expect(200),
    );
    expect(mine[0]?.status).toBe('COMPLETED');
    // Audit trail
    expect(
      await context.connection
        .collection('audit_logs')
        .countDocuments({ action: 'refund.approved', entityId: new Types.ObjectId(refundId) }),
    ).toBe(1);
  }, 120_000);

  it('retries a refund the gateway refused, then shows it as Failed for the admin to retry', async () => {
    const bookingId = await bookAndPay(anna, ['6']);
    const result = dataOf<CancelResultView>(
      await client(context)
        .post(`${API}/customer/bookings/${bookingId}/cancel`)
        .set(...auth(anna))
        .send({ seatIds: ['6'], reason: 'Other' })
        .expect(201),
    );
    const refundId = new Types.ObjectId(result.refund?.id);
    await client(context)
      .post(`${API}/admin/refunds/${refundId.toHexString()}/approve`)
      .set(...auth(admin))
      .expect(200);
    // The payment is gone (as if the gateway refused it): every try fails
    await refunds().updateOne({ _id: refundId }, { $set: { paymentId: new Types.ObjectId() } });
    let at = Date.now();
    for (let attempt = 1; attempt <= 5; attempt++) {
      at += 61 * 60_000;
      await worker().sendDue(new Date(at));
    }
    const failed = await refunds().findOne({ _id: refundId });
    expect(failed?.status).toBe('FAILED');
    expect(failed?.attempts).toBe(5);
    expect(failed?.lastError).toBeTruthy();

    // Retry puts the real payment back in play
    await refunds().updateOne({ _id: refundId }, { $unset: { paymentId: '' } });
    const retried = dataOf<RefundView>(
      await client(context)
        .post(`${API}/admin/refunds/${refundId.toHexString()}/retry`)
        .set(...auth(admin))
        .expect(200),
    );
    expect(retried.status).toBe('PROCESSING');
    await worker().sendDue(new Date(Date.now() + 1_000));
    expect((await refunds().findOne({ _id: refundId }))?.status).toBe('COMPLETED');
  }, 120_000);

  it('rejects with a reason and a proof, approves in bulk, and marks a manual refund paid', async () => {
    const one = await bookAndPay(anna, ['7']);
    const two = await bookAndPay(anna, ['8']);
    const r1 = dataOf<CancelResultView>(
      await client(context)
        .post(`${API}/customer/bookings/${one}/cancel`)
        .set(...auth(anna))
        .send({ seatIds: ['7'], reason: 'Other' })
        .expect(201),
    ).refund!;
    const r2 = dataOf<CancelResultView>(
      await client(context)
        .post(`${API}/customer/bookings/${two}/cancel`)
        .set(...auth(anna))
        .send({ seatIds: ['8'], reason: 'Other' })
        .expect(201),
    ).refund!;

    // A rejection needs a proof
    await client(context)
      .post(`${API}/admin/refunds/${r1.id}/reject`)
      .set(...auth(admin))
      .send({ reason: 'Already paid by bank', proofFileIds: [] })
      .expect(400);
    const proof = dataOf<{ id: string }>(
      await client(context)
        .post(`${API}/files/proofs`)
        .set(...bearer(admin.tokens))
        .attach('file', NOTE, { filename: 'note.txt' })
        .expect(201),
    );
    const rejected = dataOf<RefundView>(
      await client(context)
        .post(`${API}/admin/refunds/${r1.id}/reject`)
        .set(...auth(admin))
        .send({ reason: 'Already paid by bank', proofFileIds: [proof.id] })
        .expect(200),
    );
    expect(rejected.status).toBe('FAILED');
    expect(rejected.rejected).toBe(true);
    expect((await bookings().findOne({ _id: new Types.ObjectId(one) }))?.status).toBe('CANCELLED');
    // A rejected refund is final
    await client(context)
      .post(`${API}/admin/refunds/${r1.id}/retry`)
      .set(...auth(admin))
      .expect(409);
    const detail = dataOf<{ proofs: unknown[] }>(
      await client(context)
        .get(`${API}/admin/refunds/${r1.id}`)
        .set(...auth(admin))
        .expect(200),
    );
    expect(detail.proofs).toHaveLength(1);

    // Bulk approve skips the rejected one
    const bulk = dataOf<{ approved: number; skipped: number }>(
      await client(context)
        .post(`${API}/admin/refunds/bulk-approve`)
        .set(...auth(admin))
        .send({ ids: [r1.id, r2.id] })
        .expect(200),
    );
    expect(bulk).toEqual({ approved: 1, skipped: 1 });

    // Mark paid needs a reference; it closes the refund before the worker sends it
    await client(context)
      .post(`${API}/admin/refunds/${r2.id}/mark-paid`)
      .set(...auth(admin))
      .send({})
      .expect(400);
    const paid = dataOf<RefundView>(
      await client(context)
        .post(`${API}/admin/refunds/${r2.id}/mark-paid`)
        .set(...auth(admin))
        .send({ reference: 'UTR12345678' })
        .expect(200),
    );
    expect(paid.status).toBe('COMPLETED');
    expect(paid.reference).toBe('UTR12345678');
    expect((await bookings().findOne({ _id: new Types.ObjectId(two) }))?.status).toBe('REFUNDED');
    // The refund_processed message is routed only for COMPLETED
    expect(
      await context.connection
        .collection('outbox_events')
        .countDocuments({
          type: 'refund.updated',
          aggregateId: r2.id,
          'payload.status': 'COMPLETED',
        }),
    ).toBe(1);

    // Export works with the filters
    const csv = await client(context)
      .get(`${API}/admin/refunds/export?format=csv&status=COMPLETED`)
      .set(...auth(admin))
      .expect(200);
    expect(csv.text).toContain('UTR12345678');
  }, 120_000);

  it('lets admin cancel and refund with an override, and the worker cancels a cancelled trip in full', async () => {
    const otherTrip = new Types.ObjectId();
    await addTrip(otherTrip, 4);
    const bookingId = await bookAndPay(anna, ['1', '2'], otherTrip);
    // 4 hours ahead: the slab gives nothing, the admin gives 50%
    const quote = dataOf<CancelQuoteView>(
      await client(context)
        .get(`${API}/customer/bookings/${bookingId}/cancel-quote`)
        .set(...auth(anna))
        .expect(200),
    );
    expect(quote.refundPaise).toBe(0);
    await client(context)
      .post(`${API}/admin/bookings/${bookingId}/cancel`)
      .set(...auth(support))
      .send({ reason: 'Bus breakdown', refundPercent: 50, seatIds: ['1'] })
      .expect(403);
    const adminCancel = dataOf<CancelResultView>(
      await client(context)
        .post(`${API}/admin/bookings/${bookingId}/cancel`)
        .set(...auth(admin))
        .send({ reason: 'Bus breakdown', refundPercent: 50, seatIds: ['1'] })
        .expect(200),
    );
    expect(adminCancel.refund?.amountPaise).toBe(50_000);
    expect(adminCancel.refund?.bearer).toBe('PLATFORM');

    // The operator cancels the trip: the rest comes back in full, GST and fee included
    await trips().updateOne({ _id: otherTrip }, { $set: { status: 'CANCELLED' } });
    const swept = await worker().cancelTripBookings();
    expect(swept.bookings).toBeGreaterThanOrEqual(1);
    const stored = await bookings().findOne({ _id: new Types.ObjectId(bookingId) });
    expect(stored?.status).toBe('REFUND_PENDING');
    const full = await refunds().findOne({
      bookingId: new Types.ObjectId(bookingId),
      cancelledBy: 'TRIP_CANCELLED',
    });
    // Seat 2: Rs 1,000 fare + its half of the GST (5% of 2,000 = 100) and the Rs 49 fee
    expect(full?.amountPaise).toBe(100_000 + 5_000 + 2_450);
    expect(full?.bearer).toBe('OPERATOR');
    expect(await seatStatus('2', otherTrip)).toBe('AVAILABLE');
    // Never more than was paid
    const total = (
      await refunds()
        .find({ bookingId: new Types.ObjectId(bookingId) })
        .toArray()
    ).reduce((s, r) => s + (r.amountPaise as number), 0);
    expect(total).toBeLessThanOrEqual(stored?.amountPaise as number);
  }, 120_000);

  it('never creates a ₹0 refund record when a 0% cancellation is processed', async () => {
    const zeroTrip = new Types.ObjectId();
    await addTrip(zeroTrip, 2); // 2 hours ahead -> 0% refund
    const zeroBookingId = await bookAndPay(anna, ['1'], zeroTrip);

    const cancelResult = dataOf<CancelResultView>(
      await client(context)
        .post(`${API}/customer/bookings/${zeroBookingId}/cancel`)
        .set(...auth(anna))
        .send({ seatIds: ['1'], reason: 'Change of plans' })
        .expect(201),
    );

    expect(cancelResult.refund).toBeNull();
    const createdRefunds = await refunds().find({ bookingId: new Types.ObjectId(zeroBookingId) }).toArray();
    expect(createdRefunds).toHaveLength(0);
  }, 120_000);
});
