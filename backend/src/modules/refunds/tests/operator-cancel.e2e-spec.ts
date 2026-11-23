/**
 * The operator cancels one customer booking (owner decision of 22 Nov 2026: "Yes, operator pays").
 * Own database: abra_operator_cancel_test. Run with
 *   MONGODB_URI=mongodb://localhost:27017/abra_operator_cancel_test?directConnection=true
 *
 * The expected amounts are worked out by hand in the comments, NOT by calling the code under test.
 * Every seat costs 100 000 paise (no commission rule, so the shown fare is the operator's fare);
 * GST 5% and the Rs 49 fee are the admin's Payout and fees settings saved below.
 */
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
import { EventRouter } from '../../notifications/event_router_core.service';
import { PartnerWebhooksCoreService } from '../../partner-webhooks/partner_webhooks_core.service';
import { seedAndSignIn } from '../../rbac/tests/rbac-e2e.harness';
import { RefundsAdminService } from '../refunds_admin_manage.service';
import { type CancelQuoteView, type CancelResultView } from '../refunds_customer.service';

const API = '/api/v1';
const DAY = 86_400_000;
interface Caller {
  id: string;
  tokens: Tokens;
}

jest.setTimeout(120_000);

describe('Operator cancels a customer booking (e2e, abra_operator_cancel_test)', () => {
  let context: AuthTestContext;
  let anna: Caller;
  let admin: Caller;
  let ownerA: Caller;
  let managerA: Caller;
  let bookingStaffA: Caller;
  let accountsA: Caller;
  let ownerB: Caller;
  const opA = new Types.ObjectId();
  const opB = new Types.ObjectId();
  const tripId = new Types.ObjectId();
  const partnerId = new Types.ObjectId();

  const col = (name: string) => context.connection.collection(name);
  const auth = (caller: Caller) => bearer(caller.tokens);
  const passenger = (seatId: string, name: string) => ({ seatId, name, age: 30, gender: 'FEMALE' });
  const contact = { mobile: '9876543210', email: 'asha@example.com' };
  const cancel = (caller: Caller, bookingId: string, body: object) =>
    client(context).post(`${API}/client/bookings/${bookingId}/cancel`).set(...auth(caller)).send(body);
  const quote = (caller: Caller, bookingId: string, seats = '') =>
    client(context)
      .get(`${API}/client/bookings/${bookingId}/cancel-quote${seats ? `?seats=${seats}` : ''}`)
      .set(...auth(caller));

  async function addTrip(id: Types.ObjectId, operatorId: Types.ObjectId, hoursAhead: number) {
    await col('trips').insertOne({
      _id: id,
      operatorId,
      status: 'SCHEDULED',
      route: 'Hyderabad to Bengaluru',
      departureAt: new Date(Date.now() + hoursAhead * 3_600_000),
      bus: { berthType: 'SEATER' },
      boardingPoints: [],
      droppingPoints: [],
      seatCounts: { total: 8, available: 8, locked: 0, booked: 0, blocked: 0 },
    });
    await col('seat_inventory').insertMany(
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

  /** Holds, books and pays (development gateway) the seats as the customer; returns the booking id. */
  async function bookAndPay(seatIds: string[], onTrip = tripId): Promise<string> {
    const hold = dataOf<{ lockId: string }>(
      await client(context)
        .post(`${API}/trips/${onTrip.toHexString()}/seat-locks`)
        .set(...auth(anna))
        .send({ seatIds })
        .expect(201),
    );
    const booking = dataOf<{ bookingId: string }>(
      await client(context)
        .post(`${API}/bookings`)
        .set(...auth(anna))
        .send({
          lockId: hold.lockId,
          passengers: seatIds.map((s, i) => passenger(s, `Passenger ${i + 1}`)),
          contact,
        })
        .expect(201),
    );
    const order = dataOf<{ paymentId: string }>(
      await client(context)
        .post(`${API}/payments/orders`)
        .set(...auth(anna))
        .send({ bookingId: booking.bookingId })
        .expect(201),
    );
    await client(context)
      .post(`${API}/payments/${order.paymentId}/dev-complete`)
      .set(...auth(anna))
      .send({ outcome: 'success' })
      .expect(200);
    return booking.bookingId;
  }

  /** The outbox events of a booking, as the relay hands them to the handlers. */
  async function eventsOf(bookingId: string, type: string) {
    const rows = await col('outbox_events').find({ aggregateId: bookingId, type }).toArray();
    return rows.map((e) => ({
      eventId: String(e.eventId ?? e._id),
      type: String(e.type),
      aggregateType: String(e.aggregateType ?? 'booking'),
      aggregateId: bookingId,
      occurredAt: new Date().toISOString(),
      payload: e.payload as Record<string, unknown>,
    }));
  }

  async function approveAndPay(refundId: string): Promise<void> {
    await client(context)
      .post(`${API}/admin/refunds/${refundId}/approve`)
      .set(...auth(admin))
      .expect(200);
    await context.app.get(RefundsAdminService).sendDue(new Date(Date.now() + 1_000));
  }

  beforeAll(async () => {
    context = await createAuthTestApp({
      MONGODB_URI: 'mongodb://localhost:27017/abra_operator_cancel_test?directConnection=true',
    });
    anna = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });
    admin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    const staff = (key: 'OPERATOR_ADMIN' | 'OPERATOR_MANAGER' | 'BOOKING_STAFF' | 'ACCOUNT_STAFF', operatorId: Types.ObjectId) =>
      seedAndSignIn(context, { roleKeys: [key], userType: 'OPERATOR_STAFF', operatorId });
    ownerA = await staff('OPERATOR_ADMIN', opA);
    managerA = await staff('OPERATOR_MANAGER', opA);
    bookingStaffA = await staff('BOOKING_STAFF', opA);
    accountsA = await staff('ACCOUNT_STAFF', opA);
    ownerB = await staff('OPERATOR_ADMIN', opB);
    // Slabs that would keep money (the operator cancelling ignores them): 48 h 90%, 24 h 75%, 0 h nothing
    for (const [hoursBefore, refundPct] of [
      [48, 90],
      [24, 75],
      [0, 0],
    ] as const) {
      await col('refund_slabs').insertOne({ hoursBefore, refundPct, deletedAt: null });
    }
    // Payout and fees: hold 2 days, GST 5%, fee Rs 49, Abra funds coupons
    await col('payout_settings').insertOne({ key: 'platform', defaultMode: 'MANUAL', cycleDays: 7, minPayout: 5000, holdDays: 2, razorpayRoute: false, gstPct: 5, convenienceFee: 4900, couponFunding: 'PLATFORM' });
    // 30 hours ahead: a customer would get only 75% of the fare and nothing of the GST and fee
    await addTrip(tripId, opA, 30);
  }, 240_000);

  afterAll(async () => {
    await context.close();
  }, 60_000);

  it('quotes everything back: 100% of the fare plus its share of GST and fee', async () => {
    // Two seats: base 200 000, GST 5% = 10 000, fee 4 900, paid 214 900.
    // Seat 2 alone: fare 100 000 + half of (10 000 + 4 900) = 7 450 -> 107 450.
    const bookingId = await bookAndPay(['1', '2']);
    const one = dataOf<CancelQuoteView>(await quote(ownerA, bookingId, '2').expect(200));
    expect(one.refundPercent).toBe(100);
    expect(one.farePaise).toBe(100_000);
    expect(one.chargePaise).toBe(0);
    expect(one.refundPaise).toBe(107_450);
    const all = dataOf<CancelQuoteView>(await quote(ownerA, bookingId).expect(200));
    expect(all.selectedSeatIds).toEqual(['1', '2']);
    expect(all.refundPaise).toBe(214_900);
  });

  it('cancels chosen seats then the rest: the customer gets back exactly what was paid, never more', async () => {
    const bookingId = await bookAndPay(['3', '4']);
    const paid = (await col('bookings').findOne({ _id: new Types.ObjectId(bookingId) }))?.amountPaise as number;
    expect(paid).toBe(214_900);

    const part = dataOf<CancelResultView>(
      await cancel(ownerA, bookingId, { seatIds: ['4'], reason: 'Bus breakdown on that seat row' }).expect(200),
    );
    expect(part.status).toBe('PARTIALLY_CANCELLED');
    expect(part.cancelledSeatIds).toEqual(['4']);
    expect(part.refund).toMatchObject({
      cancelledBy: 'OPERATOR',
      bearer: 'OPERATOR',
      refundPercent: 100,
      farePaise: 100_000,
      chargePaise: 0,
      taxAndFeePaise: 7_450,
      amountPaise: 107_450,
      status: 'INITIATED',
    });
    expect(part.refund?.reason).toBe('Cancelled by operator: Bus breakdown on that seat row');
    expect((await col('seat_inventory').findOne({ tripId, seatNumber: '4' }))?.status).toBe('AVAILABLE');

    // The manager may cancel too; no seats named = every seat still booked
    const rest = dataOf<CancelResultView>(
      await cancel(managerA, bookingId, { reason: 'Bus breakdown' }).expect(200),
    );
    expect(rest.status).toBe('REFUND_PENDING');
    expect(rest.activeSeatIds).toEqual([]);
    // 214 900 - 107 450 = 107 450 for seat 3
    expect(rest.refund?.amountPaise).toBe(107_450);
    const total = (await col('refunds').find({ bookingId: new Types.ObjectId(bookingId) }).toArray()).reduce(
      (sum, r) => sum + (r.amountPaise as number),
      0,
    );
    expect(total).toBe(214_900);

    // Nothing is left to cancel
    expect(errorCodeOf(await cancel(ownerA, bookingId, { reason: 'Again please' }).expect(409))).toBe(
      'INVALID_STATE_TRANSITION',
    );

    // Audited, once per cancellation, scoped to the operator
    // Each cancellation keeps its own reason (audit entry and refund row); the booking's
    // cancellationReason is only written when the last seat goes (the second reason here)
    const audits = await col('audit_logs')
      .find({ action: 'booking.operator-cancelled', entityId: new Types.ObjectId(bookingId) })
      .sort({ at: 1, _id: 1 })
      .toArray();
    expect(audits).toHaveLength(2);
    expect(audits.every((a) => String(a.operatorId) === opA.toHexString())).toBe(true);
    expect(audits.map((a) => String(a.reason))).toEqual(['Bus breakdown on that seat row', 'Bus breakdown']);
    const reasons = (await col('refunds').find({ bookingId: new Types.ObjectId(bookingId) }).sort({ createdAt: 1, _id: 1 }).toArray()).map((r) => String(r.reason));
    expect(reasons).toEqual(['Cancelled by operator: Bus breakdown on that seat row', 'Cancelled by operator: Bus breakdown']);
    expect((await col('bookings').findOne({ _id: new Types.ObjectId(bookingId) }))?.cancellationReason).toBe('Bus breakdown');
  });

  it("another operator's booking answers 404; staff without the permission get 403; a reason is required", async () => {
    const bookingId = await bookAndPay(['5']);
    expect(errorCodeOf(await quote(ownerB, bookingId).expect(404))).toBe('RESOURCE_NOT_FOUND');
    expect(errorCodeOf(await cancel(ownerB, bookingId, { reason: 'Not mine' }).expect(404))).toBe('RESOURCE_NOT_FOUND');
    await cancel(ownerB, new Types.ObjectId().toHexString(), { reason: 'Unknown' }).expect(404);
    await cancel(bookingStaffA, bookingId, { reason: 'Counter staff' }).expect(403);
    await cancel(accountsA, bookingId, { reason: 'Accounts staff' }).expect(403);
    await cancel(anna, bookingId, { reason: 'Customer' }).expect(403);
    await client(context).post(`${API}/client/bookings/${bookingId}/cancel`).send({ reason: 'x' }).expect(401);
    expect(errorCodeOf(await cancel(ownerA, bookingId, {}).expect(400))).toBe('VALIDATION_FAILED');
    expect(errorCodeOf(await cancel(ownerA, bookingId, { reason: '  ' }).expect(400))).toBe('VALIDATION_FAILED');
    // Nothing changed
    expect((await col('bookings').findOne({ _id: new Types.ObjectId(bookingId) }))?.status).toBe('CONFIRMED');
    expect(await col('refunds').countDocuments({ bookingId: new Types.ObjectId(bookingId) })).toBe(0);
  });

  it('is refused once the bus has left or the trip has started', async () => {
    const leftTrip = new Types.ObjectId();
    await addTrip(leftTrip, opA, 30);
    const bookingId = await bookAndPay(['1'], leftTrip);
    await col('trips').updateOne({ _id: leftTrip }, { $set: { status: 'BOARDING' } });
    expect(errorCodeOf(await cancel(ownerA, bookingId, { reason: 'Too late now' }).expect(409))).toBe(
      'INVALID_STATE_TRANSITION',
    );
    const past = new Date(Date.now() - 3_600_000);
    await col('trips').updateOne({ _id: leftTrip }, { $set: { status: 'SCHEDULED', departureAt: past } });
    await col('bookings').updateOne({ _id: new Types.ObjectId(bookingId) }, { $set: { departureAt: past } });
    expect(errorCodeOf(await cancel(ownerA, bookingId, { reason: 'Too late now' }).expect(409))).toBe(
      'INVALID_STATE_TRANSITION',
    );
    expect((await col('bookings').findOne({ _id: new Types.ObjectId(bookingId) }))?.status).toBe('CONFIRMED');
    expect((await col('seat_inventory').findOne({ tripId: leftTrip, seatNumber: '1' }))?.status).toBe('BOOKED');
  });

  it('tells the customer once (one notice, one booking_cancelled message per channel, no trip_cancelled)', async () => {
    const bookingId = await bookAndPay(['6']);
    await cancel(ownerA, bookingId, { reason: 'Driver unavailable' }).expect(200);
    const events = await eventsOf(bookingId, 'booking.cancelled');
    expect(events).toHaveLength(1);
    expect(events[0]?.payload.cancelledBy).toBe('OPERATOR');
    const router = context.app.get(EventRouter);
    // The relay may hand the same event twice: still told once
    await router.handle(events[0]!);
    await router.handle(events[0]!);
    const notices = await col('notifications')
      .find({ userId: new Types.ObjectId(anna.id), eventId: events[0]!.eventId })
      .toArray();
    expect(notices).toHaveLength(1);
    expect(notices[0]?.title).toBe('Booking cancelled by the operator');
    // The messages of this event (WhatsApp and e-mail; logged even when a channel is not set up)
    const messages = await col('messages').find({ eventId: events[0]!.eventId }).toArray();
    expect(messages.length).toBeGreaterThanOrEqual(1);
    expect(messages.every((m) => m.kind === 'BOOKING_CANCELLED')).toBe(true);
    const channels = messages.map((m) => String(m.channel));
    expect(new Set(channels).size).toBe(channels.length);
    expect(messages.filter((m) => m.templateKey === 'trip_cancelled')).toHaveLength(0);
  });

  it('a partner booking: the approved refund goes back to the partner wallet and the partner gets booking.cancelled', async () => {
    // A partner booking as the partner API leaves it (contract C36): customerId = partnerId, paid from the wallet
    await col('partners').insertOne({ _id: partnerId, name: 'Test partner', status: 'ACTIVE', walletBalancePaise: 0, createdAt: new Date(), updatedAt: new Date() });
    const bookingId = new Types.ObjectId();
    const trip = await col('trips').findOne({ _id: tripId });
    // Seat 8: fare 100 000, GST 5 000, fee 4 900 -> paid 109 900
    await col('seat_inventory').updateOne(
      { tripId, seatNumber: '8' },
      { $set: { status: 'BOOKED', bookingId }, $inc: { version: 1 } },
    );
    await col('bookings').insertOne({
      _id: bookingId,
      customerId: partnerId,
      partnerId,
      channel: 'PARTNER_API',
      tripId,
      operatorId: opA,
      lockId: `lock-${bookingId.toHexString()}`,
      status: 'CONFIRMED',
      pnr: 'ABROPC0001',
      departureAt: trip?.departureAt,
      passengers: [{ seatId: '8', name: 'Traveller', age: 40, gender: 'MALE', farePaise: 100_000, status: 'ACTIVE' }],
      contact: { mobile: '9876500000', email: 'traveller@example.com' },
      baseFarePaise: 100_000,
      commissionPaise: 0,
      gstPaise: 5_000,
      convenienceFeePaise: 4_900,
      discountPaise: 0,
      amountPaise: 109_900,
      currency: 'INR',
      holdExpiresAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await col('payments').insertOne({
      bookingId,
      customerId: partnerId,
      gateway: 'PARTNER_WALLET',
      gatewayOrderId: `wallet-order-${bookingId.toHexString()}`,
      gatewayPaymentId: `wallet-${bookingId.toHexString()}`,
      keyId: 'wallet',
      amountPaise: 109_900,
      currency: 'INR',
      status: 'SUCCESS',
      paidAt: new Date(),
    });
    await col('partner_webhook_subscriptions').insertOne({
      _id: new Types.ObjectId(),
      partnerId,
      url: 'https://partner.example.com/hook',
      secretEncrypted: 'not-used-by-this-test',
      secretHint: 'abcd',
      events: ['booking.cancelled'],
      status: 'ACTIVE',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = dataOf<CancelResultView>(
      await cancel(ownerA, bookingId.toHexString(), { reason: 'Bus changed to a smaller one' }).expect(200),
    );
    expect(result.refund?.amountPaise).toBe(109_900);
    expect(result.refund?.bearer).toBe('OPERATOR');
    await approveAndPay(result.refund!.id);
    expect((await col('partners').findOne({ _id: partnerId }))?.walletBalancePaise).toBe(109_900);
    expect(await col('partner_wallet_entries').countDocuments({ type: 'REFUND', bookingId })).toBe(1);
    expect((await col('refunds').findOne({ _id: new Types.ObjectId(result.refund!.id) }))?.status).toBe('COMPLETED');

    const events = await eventsOf(bookingId.toHexString(), 'booking.cancelled');
    expect(events).toHaveLength(1);
    const webhooks = context.app.get(PartnerWebhooksCoreService);
    await webhooks.handle(events[0]!);
    await webhooks.handle(events[0]!);
    const deliveries = await col('partner_webhook_deliveries').find({ partnerId, eventType: 'booking.cancelled' }).toArray();
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0]?.payload).toMatchObject({ bookingId: bookingId.toHexString(), cancelledSeatIds: ['8'] });

    // The traveller is told by the partner, not by Abra: no customer notice and no message for this booking
    const router = context.app.get(EventRouter);
    await router.handle(events[0]!);
    expect(await col('notifications').countDocuments({ eventId: events[0]!.eventId, title: 'Booking cancelled by the operator' })).toBe(0);
    expect(await col('messages').countDocuments({ eventId: events[0]!.eventId })).toBe(0);
  });

  it("the operator bears it: the completed refund's fare is deducted in the operator's settlement", async () => {
    // A trip of its own so the numbers are only this booking: 2 seats, base 200 000, paid 214 900
    const settleTrip = new Types.ObjectId();
    await addTrip(settleTrip, opA, 30);
    const bookingId = await bookAndPay(['1', '2'], settleTrip);
    const result = dataOf<CancelResultView>(
      await cancel(ownerA, bookingId, { seatIds: ['2'], reason: 'Seat broken' }).expect(200),
    );
    await approveAndPay(result.refund!.id);
    // Every other booking of operator A stays out of this cycle: their trip has not ended
    await col('trips').updateOne(
      { _id: settleTrip },
      { $set: { status: 'ARRIVED', departureAt: new Date(Date.now() - 6 * DAY), arrivedAt: new Date(Date.now() - 5 * DAY) } },
    );
    await col('bookings').updateOne({ _id: new Types.ObjectId(bookingId) }, { $set: { status: 'COMPLETED' } });
    const generated = await client(context)
      .post(`${API}/admin/settlements/generate`)
      .set(...auth(admin))
      .send({ cycle: 'LAST_7_DAYS', operatorId: opA.toHexString() })
      .expect(200);
    const outcome = dataOf<{ operators: Array<{ outcome: string; addedBookings: number; addedRefunds: number }> }>(generated)
      .operators[0];
    expect(outcome).toMatchObject({ outcome: 'CREATED', addedBookings: 1, addedRefunds: 1 });
    // gross = base fare 200 000; commission 0 (no rule); refunds that fell on the operator =
    // the fare that went back = 107 450 - 7 450 (GST and fee are Abra's) = 100 000; net = 100 000
    const settlement = await col('settlements').findOne({ operatorId: opA });
    expect(settlement).toMatchObject({ grossPaise: 200_000, commissionPaise: 0, refundsPaise: 100_000, netPaise: 100_000 });
  });
});
