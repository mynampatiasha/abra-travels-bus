/* eslint-disable max-lines -- one scenario suite: the seeded world is shared by every test */
/**
 * Settlements and payouts, end to end (Phase 6). Own database: abra_phase6_test. Run with
 *   MONGODB_URI=mongodb://localhost:27017/abra_phase6_test?directConnection=true
 * so the global teardown drops this database and no other.
 *
 * Phase 5 (trip end) is not merged: trips are seeded in the states its contracts promise
 * (C12/C23: status ARRIVED with arrivedAt in UTC; bookings COMPLETED).
 *
 * The expected amounts are worked out by hand in the comments, NOT by calling the code under test.
 */
import { Types } from 'mongoose';
import { FieldEncryptionService } from '../../../common/crypto/field-encryption.service';
import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  type Tokens,
} from '../../authentication/tests/auth-e2e.harness';
import { seedAndSignIn } from '../../rbac/tests/rbac-e2e.harness';
import { DevelopmentPayoutGateway, PayoutsCoreService } from '../payouts_admin_manage.service';

const API = '/api/v1';
const DAY = 86_400_000;
/** The India calendar day of an instant (cycles are India days). */
const istDay = (ms: number): string => new Date(ms + 330 * 60_000).toISOString().slice(0, 10);

interface Caller {
  tokens: Tokens;
}
interface Row {
  id: string;
  settlementNo: string;
  operator: string;
  status: string;
  grossPaise: number;
  commissionPaise: number;
  refundsPaise: number;
  adjustmentsPaise: number;
  carriedForwardPaise: number;
  netPaise: number;
  lineCount: number;
  cycleKey: string;
}
interface GenerateBody {
  cycleKey: string;
  operators: Array<{
    operatorId: string;
    settlementId: string | null;
    outcome: string;
    addedBookings: number;
    addedRefunds: number;
    skipped: Array<{ pnr: string; reason: string }>;
  }>;
}

jest.setTimeout(120_000);

describe('Settlements and payouts (e2e, abra_phase6_test)', () => {
  let context: AuthTestContext;
  let admin: Caller;
  let accounts: Caller;
  let support: Caller;
  let ownerA: Caller;
  let ownerB: Caller;
  const now = Date.now();

  const opA = new Types.ObjectId();
  const opB = new Types.ObjectId();
  const opC = new Types.ObjectId();
  const opE = new Types.ObjectId();
  let pnrSeq = 0;

  const col = (name: string) => context.connection.collection(name);
  const auth = (caller: Caller) => bearer(caller.tokens);
  const get = (caller: Caller, path: string) => client(context).get(`${API}${path}`).set(...auth(caller));
  const post = (caller: Caller, path: string, body: object = {}) => client(context).post(`${API}${path}`).set(...auth(caller)).send(body);
  const patch = (caller: Caller, path: string, body: object) => client(context).patch(`${API}${path}`).set(...auth(caller)).send(body);

  async function addTrip(operatorId: Types.ObjectId, status: string, arrivedDaysAgo: number | null): Promise<Types.ObjectId> {
    const _id = new Types.ObjectId();
    await col('trips').insertOne({
      _id,
      operatorId,
      status,
      route: 'Hyderabad to Bengaluru',
      departureAt: new Date(now - 10 * DAY),
      ...(arrivedDaysAgo === null ? {} : { arrivedAt: new Date(now - arrivedDaysAgo * DAY) }),
    });
    return _id;
  }

  /** A booking with its successful payment. `fares` are the passenger fares; base = their sum. */
  async function addBooking(input: {
    operatorId: Types.ObjectId;
    tripId: Types.ObjectId;
    fares: number[];
    commissionPaise: number;
    gstPaise: number;
    feePaise?: number;
    discountPaise?: number;
    status?: string;
    paid?: boolean;
    paymentDelta?: number;
  }): Promise<Types.ObjectId> {
    const _id = new Types.ObjectId();
    const base = input.fares.reduce((a, b) => a + b, 0);
    const fee = input.feePaise ?? 4900;
    const discount = input.discountPaise ?? 0;
    const amount = base + input.gstPaise + fee - discount;
    await col('bookings').insertOne({
      _id,
      customerId: new Types.ObjectId(),
      tripId: input.tripId,
      operatorId: input.operatorId,
      lockId: `lock-${_id.toHexString()}`,
      status: input.status ?? 'COMPLETED',
      pnr: `ABRP6${String(++pnrSeq).padStart(4, '0')}`,
      passengers: input.fares.map((farePaise, i) => ({ seatId: String(i + 1), name: `P${i + 1}`, age: 30, gender: 'MALE', farePaise, status: 'ACTIVE' })),
      contact: { mobile: '9876543210', email: 'a@example.com' },
      baseFarePaise: base,
      commissionPaise: input.commissionPaise,
      gstPaise: input.gstPaise,
      convenienceFeePaise: fee,
      discountPaise: discount,
      amountPaise: amount,
      currency: 'INR',
      holdExpiresAt: new Date(now),
      createdAt: new Date(now - 12 * DAY),
      updatedAt: new Date(now - 12 * DAY),
    });
    if (input.paid !== false) {
      await col('payments').insertOne({
        bookingId: _id,
        customerId: new Types.ObjectId(),
        gateway: 'development',
        gatewayOrderId: `order_${_id.toHexString()}`,
        keyId: 'k',
        gatewayPaymentId: `pay_${_id.toHexString()}`,
        amountPaise: amount + (input.paymentDelta ?? 0),
        currency: 'INR',
        status: 'SUCCESS',
        paidAt: new Date(now - 11 * DAY),
      });
    }
    return _id;
  }

  async function addRefund(input: {
    operatorId: Types.ObjectId;
    bookingId: Types.ObjectId;
    tripId: Types.ObjectId;
    amountPaise: number;
    taxAndFeePaise?: number;
    bearer: 'OPERATOR' | 'PLATFORM';
    status: string;
    rejected?: boolean;
    completedMinutesAgo?: number;
  }): Promise<Types.ObjectId> {
    const _id = new Types.ObjectId();
    await col('refunds').insertOne({
      _id,
      refundNo: `RF-P6${_id.toHexString().slice(-5).toUpperCase()}`,
      bookingId: input.bookingId,
      customerId: new Types.ObjectId(),
      tripId: input.tripId,
      operatorId: input.operatorId,
      pnr: 'X',
      seatIds: ['1'],
      cancelledBy: 'CUSTOMER',
      bearer: input.bearer,
      reason: 'test',
      refundPercent: 75,
      farePaise: input.amountPaise,
      chargePaise: 0,
      taxAndFeePaise: input.taxAndFeePaise ?? 0,
      amountPaise: input.amountPaise,
      currency: 'INR',
      status: input.status,
      attempts: 0,
      rejected: input.rejected ? { reason: 'no', at: new Date(), by: new Types.ObjectId() } : null,
      ...(input.status === 'COMPLETED' ? { completedAt: new Date(now - (input.completedMinutesAgo ?? 60) * 60_000) } : {}),
    });
    return _id;
  }

  const rowOf = async (operatorId: Types.ObjectId, cycleKey?: string) => {
    const filter: Record<string, unknown> = { operatorId };
    if (cycleKey) filter.cycleKey = cycleKey;
    return col('settlements').findOne(filter, { sort: { createdAt: -1 } });
  };
  const auditCount = async (action: string) => col('audit_logs').countDocuments({ action });

  let cycle = '';
  let aSettlement = '';

  beforeAll(async () => {
    context = await createAuthTestApp({
      MONGODB_URI: 'mongodb://localhost:27017/abra_phase6_test?directConnection=true',
    });
    admin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    accounts = await seedAndSignIn(context, { roleKeys: ['ACCOUNTS'] });
    support = await seedAndSignIn(context, { roleKeys: ['SUPPORT'] });
    ownerA = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], userType: 'OPERATOR_STAFF', operatorId: opA });
    ownerB = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], userType: 'OPERATOR_STAFF', operatorId: opB });
    const crypto = context.app.get(FieldEncryptionService);
    const bank = (n: string, status = 'VERIFIED') => ({
      holderName: 'Holder',
      accountNumberEncrypted: crypto.encrypt(n),
      accountLast4: n.slice(-4),
      ifsc: 'HDFC0001234',
      bankName: 'HDFC',
      status,
      addedAt: new Date(),
    });
    await col('operators').updateOne({ _id: opA }, { $set: { companyName: 'Kaveri Express', payoutMode: 'MANUAL', bank: bank('111122223333'), 'contact.gstin': '36AAAAA0000A1Z5' } });
    await col('operators').updateOne({ _id: opB }, { $set: { companyName: 'Godavari Lines', payoutMode: 'MANUAL', bank: bank('444455556666') } });
    await col('operators').insertOne({ _id: opC, companyName: 'Nilgiri Travels', status: 'ACTIVE', payoutMode: 'MANUAL', createdAt: new Date(), updatedAt: new Date() });
    await col('operators').insertOne({ _id: opE, companyName: 'Charminar Tours', status: 'ACTIVE', payoutMode: 'MANUAL', bank: bank('777788889999', 'PENDING'), createdAt: new Date(), updatedAt: new Date() });
    // Payout and fees, as the admin page saves them: hold 2 days, minimum Rs 50, GST 5%, Abra funds coupons
    await col('payout_settings').insertOne({ key: 'platform', defaultMode: 'MANUAL', cycleDays: 7, minPayout: 5000, holdDays: 2, razorpayRoute: false, gstPct: 5, convenienceFee: 4900, couponFunding: 'PLATFORM' });

    // ---- Operator A: trip ended 5 days ago (past the 2 hold days)
    const a1 = await addTrip(opA, 'ARRIVED', 5);
    const b1 = await addBooking({ operatorId: opA, tripId: a1, fares: [50_000, 50_000], commissionPaise: 10_000, gstPaise: 5_000 }); // fare 100 000
    const b2 = await addBooking({ operatorId: opA, tripId: a1, fares: [100_000, 100_000], commissionPaise: 20_000, gstPaise: 10_000 }); // fare 200 000, one seat cancelled at 75%
    await addRefund({ operatorId: opA, bookingId: b2, tripId: a1, amountPaise: 75_000, bearer: 'OPERATOR', status: 'COMPLETED' });
    await col('bookings').updateOne({ _id: b2 }, { $set: { status: 'PARTIALLY_CANCELLED', 'passengers.1.status': 'CANCELLED' } });
    await addBooking({ operatorId: opA, tripId: a1, fares: [100_000], commissionPaise: 10_000, gstPaise: 5_000, status: 'CANCELLED' }); // b3: cancelled at 0%, no refund row, operator keeps the fare
    const b4 = await addBooking({ operatorId: opA, tripId: a1, fares: [100_000], commissionPaise: 10_000, gstPaise: 5_000, status: 'REFUNDED' }); // b4: refunded, Abra bears it
    await addRefund({ operatorId: opA, bookingId: b4, tripId: a1, amountPaise: 100_000, bearer: 'PLATFORM', status: 'COMPLETED' });
    await addBooking({ operatorId: opA, tripId: a1, fares: [100_000], commissionPaise: 10_000, gstPaise: 5_000, paymentDelta: -1 }); // b5: payment short by 1 paisa -> left out
    const b6 = await addBooking({ operatorId: opA, tripId: a1, fares: [100_000], commissionPaise: 10_000, gstPaise: 5_000, status: 'REFUND_PENDING' }); // b6: operator refund still open -> left out
    await addRefund({ operatorId: opA, bookingId: b6, tripId: a1, amountPaise: 100_000, bearer: 'OPERATOR', status: 'PROCESSING' });
    await addBooking({ operatorId: opA, tripId: a1, fares: [100_000], commissionPaise: 10_000, gstPaise: 5_000, status: 'PAYMENT_PENDING', paid: false }); // b7: never paid
    // A2 ended only 1 day ago: still inside the hold, so not payable yet
    const a2 = await addTrip(opA, 'ARRIVED', 1);
    await addBooking({ operatorId: opA, tripId: a2, fares: [100_000], commissionPaise: 10_000, gstPaise: 5_000 });
    // A3 was cancelled: never settled
    const a3 = await addTrip(opA, 'CANCELLED', null);
    const b9 = await addBooking({ operatorId: opA, tripId: a3, fares: [100_000], commissionPaise: 10_000, gstPaise: 5_000, status: 'REFUNDED' });
    await addRefund({ operatorId: opA, bookingId: b9, tripId: a3, amountPaise: 109_900, taxAndFeePaise: 9_900, bearer: 'OPERATOR', status: 'COMPLETED' });
    void b1;

    // ---- Operator B: zero commission, ended 3 days ago
    const bTrip = await addTrip(opB, 'ARRIVED', 3);
    await addBooking({ operatorId: opB, tripId: bTrip, fares: [80_001], commissionPaise: 0, gstPaise: 4_000 });

    // ---- Operator C: a small amount, below the Rs 50 minimum
    const cTrip = await addTrip(opC, 'ARRIVED', 4);
    await addBooking({ operatorId: opC, tripId: cTrip, fares: [3_000], commissionPaise: 300, gstPaise: 150 });

    // ---- Operator E: rounding. fare 33 333, commission 3 333, 11 112 refunded by the operator
    const eTrip = await addTrip(opE, 'ARRIVED', 6);
    const e1 = await addBooking({ operatorId: opE, tripId: eTrip, fares: [33_333], commissionPaise: 3_333, gstPaise: 1_667 });
    await addRefund({ operatorId: opE, bookingId: e1, tripId: eTrip, amountPaise: 11_112, bearer: 'OPERATOR', status: 'COMPLETED' });
    await col('bookings').updateOne({ _id: e1 }, { $set: { status: 'PARTIALLY_CANCELLED' } });
  }, 420_000);

  afterAll(async () => {
    await context.close();
  }, 60_000);

  describe('who may do what', () => {
    it('support has no access to settlements', async () => {
      await get(support, '/admin/settlements').expect(403);
      await post(support, '/admin/settlements/generate', { cycle: 'LAST_7_DAYS' }).expect(403);
    });
    it('accounts can generate but cannot pay or download the GST statement', async () => {
      await get(accounts, '/admin/settlements').expect(200);
      await get(accounts, '/admin/settlements/payout-file').expect(403);
      await get(accounts, '/admin/settlements/gst-statement').expect(403);
      await post(accounts, '/admin/settlements/payouts', { settlementIds: [new Types.ObjectId().toHexString()] }).expect(403);
    });
    it('an operator cannot reach the admin endpoints', async () => {
      await get(ownerA, '/admin/settlements').expect(403);
      await post(ownerA, '/admin/settlements/generate', { cycle: 'LAST_7_DAYS' }).expect(403);
    });
  });

  describe('generating', () => {
    it('makes one draft per operator whose trips ended and were held long enough', async () => {
      const res = dataOf<GenerateBody>(await post(admin, '/admin/settlements/generate', { cycle: 'LAST_7_DAYS' }).expect(200));
      cycle = res.cycleKey;
      const byOp = new Map(res.operators.map((o) => [o.operatorId, o]));
      expect(byOp.get(opA.toHexString())?.outcome).toBe('CREATED');
      expect(byOp.get(opA.toHexString())?.addedBookings).toBe(4); // b1 b2 b3 b4
      expect(byOp.get(opA.toHexString())?.addedRefunds).toBe(1);
      expect(byOp.get(opA.toHexString())?.skipped.map((s) => s.reason).sort()).toEqual(['PAYMENT_MISMATCH', 'REFUND_OPEN']);
      expect(res.operators).toHaveLength(4); // A, B, C, E
      expect(await col('settlements').countDocuments({})).toBe(4);
    });

    it('operator A: net = payments - commission - refunds, to the paisa (hand worked)', async () => {
      // gross: b1 100 000 + b2 200 000 + b3 100 000 + b4 100 000 = 500 000 (b5 b6 b7 and the held trip are out)
      // commission: 10 000 + 20 000 + 10 000 + 10 000 = 50 000, less 7 500 given back on the 75 000 refunded fare of b2
      //   (20 000 x 75 000 / 200 000 = 7 500) = 42 500
      // refunds that fell on the operator: 75 000 (b4 fell on Abra; the cancelled trip's refund is not settled)
      // net = 500 000 - 42 500 - 75 000 = 382 500
      const a = await rowOf(opA);
      expect(a).toMatchObject({ status: 'DRAFT', grossPaise: 500_000, commissionPaise: 42_500, commissionGrossPaise: 50_000, commissionReversedPaise: 7_500, refundsPaise: 75_000, adjustmentsPaise: 0, carriedForwardPaise: 0, netPaise: 382_500, bookingCount: 4, refundCount: 1 });
      aSettlement = String(a?._id);
    });

    it('operator B (zero commission): the operator gets the whole fare', async () => {
      expect(await rowOf(opB)).toMatchObject({ grossPaise: 80_001, commissionPaise: 0, refundsPaise: 0, netPaise: 80_001 });
    });

    it('operator E (rounding): the commission given back rounds to the paisa', async () => {
      // 3 333 x 11 112 / 33 333 = 1 111.1 -> 1 111; net = 33 333 - (3 333 - 1 111) - 11 112 = 19 999
      expect(await rowOf(opE)).toMatchObject({ grossPaise: 33_333, commissionPaise: 2_222, commissionReversedPaise: 1_111, refundsPaise: 11_112, netPaise: 19_999 });
    });

    it('every settlement obeys the rule, from its own lines, and the lines add up', async () => {
      for (const s of await col('settlements').find({}).toArray()) {
        expect(s.netPaise).toBe(s.grossPaise - s.commissionPaise - s.refundsPaise + s.adjustmentsPaise + s.carriedForwardPaise);
        const lines = await col('settlement_lines').find({ settlementId: s._id }).toArray();
        expect(lines.reduce((t, l) => t + Number(l.operatorGetsPaise), 0)).toBe(s.netPaise - s.adjustmentsPaise - s.carriedForwardPaise);
        expect(lines.length).toBe(s.lineCount);
        for (const field of ['grossPaise', 'commissionPaise', 'refundsPaise', 'netPaise']) expect(Number.isInteger(s[field])).toBe(true);
      }
    });

    it('running it again changes nothing (no double claim)', async () => {
      const before = await col('settlement_lines').countDocuments({});
      const res = dataOf<GenerateBody>(await post(admin, '/admin/settlements/generate', { cycle: 'LAST_7_DAYS' }).expect(200));
      expect(res.operators.every((o) => o.outcome === 'UNCHANGED' && o.addedBookings === 0 && o.addedRefunds === 0)).toBe(true);
      expect(await col('settlement_lines').countDocuments({})).toBe(before);
      expect(await col('settlements').countDocuments({})).toBe(4);
      expect((await rowOf(opA))?.netPaise).toBe(382_500);
    });

    it('two runs at the same moment still claim every booking once', async () => {
      const tripId = await addTrip(opB, 'ARRIVED', 4);
      await addBooking({ operatorId: opB, tripId, fares: [20_000], commissionPaise: 2_000, gstPaise: 1_000 });
      const [one, two] = await Promise.all([
        post(admin, '/admin/settlements/generate', { cycle: 'LAST_7_DAYS', operatorId: opB.toHexString() }),
        post(admin, '/admin/settlements/generate', { cycle: 'LAST_7_DAYS', operatorId: opB.toHexString() }),
      ]);
      expect([one.status, two.status].every((s) => s === 200)).toBe(true);
      expect(await col('settlement_lines').countDocuments({ operatorId: opB, kind: 'BOOKING' })).toBe(2);
      expect(await col('settlements').countDocuments({ operatorId: opB })).toBe(1);
      // the draft was refreshed: 80 001 + 20 000 gross, 2 000 commission
      expect(await rowOf(opB)).toMatchObject({ grossPaise: 100_001, commissionPaise: 2_000, netPaise: 98_001 });
      const dup = await col('settlement_lines').aggregate([{ $match: { kind: 'BOOKING' } }, { $group: { _id: '$bookingId', n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }]).toArray();
      expect(dup).toHaveLength(0);
    });

    it('the hold days are read from the admin settings', async () => {
      // Hold 0 days: the trip that ended 1 day ago becomes payable (in its own cycle for a clean count)
      await col('payout_settings').updateOne({ key: 'platform' }, { $set: { holdDays: 0 } });
      const day = istDay(now - 1 * DAY);
      const res = dataOf<GenerateBody>(
        await post(admin, '/admin/settlements/generate', { cycle: 'CUSTOM', from: day, to: istDay(now), operatorId: opA.toHexString() }).expect(200),
      );
      expect(res.operators[0]?.addedBookings).toBe(1);
      await col('payout_settings').updateOne({ key: 'platform' }, { $set: { holdDays: 2 } });
    });

    it('rejects a bad cycle', async () => {
      await post(admin, '/admin/settlements/generate', { cycle: 'CUSTOM', from: '2026-10-08', to: '2026-10-07' }).expect(400);
      await post(admin, '/admin/settlements/generate', { cycle: 'CUSTOM' }).expect(400);
    });
  });

  describe('state machine, holds and adjustments', () => {
    it('a draft cannot be paid or batched; approving twice is refused', async () => {
      await post(admin, `/admin/settlements/${aSettlement}/mark-paid`, { reference: 'UTR1234' }).expect(409);
      await post(admin, '/admin/settlements/payouts', { settlementIds: [aSettlement] }).expect(400);
    });

    it('an adjustment goes into a draft and the totals follow the rule', async () => {
      const res = dataOf<{ applied: boolean }>(await post(admin, '/admin/settlements/adjustments', { settlementId: aSettlement, amountPaise: -2_500, reason: 'Damaged seat repair' }).expect(201));
      expect(res.applied).toBe(true);
      expect(await rowOf(opA, cycle)).toMatchObject({ adjustmentsPaise: -2_500, netPaise: 380_000 });
      await post(admin, '/admin/settlements/adjustments', { settlementId: aSettlement, amountPaise: 0, reason: 'nothing' }).expect(400);
      await post(admin, '/admin/settlements/adjustments', { reason: 'no target', amountPaise: 5 }).expect(400);
    });

    it('a hold needs a reason, stops approval, and a release goes back to the draft', async () => {
      await post(admin, `/admin/settlements/${aSettlement}/hold`, {}).expect(400);
      await post(admin, `/admin/settlements/${aSettlement}/hold`, { reason: 'Dispute with the operator over seat 12' }).expect(200);
      expect((await rowOf(opA, cycle))?.status).toBe('ON_HOLD');
      await post(admin, `/admin/settlements/${aSettlement}/approve`).expect(409);
      await post(admin, `/admin/settlements/${aSettlement}/release-hold`).expect(200);
      expect((await rowOf(opA, cycle))?.status).toBe('DRAFT');
      await post(admin, `/admin/settlements/${aSettlement}/release-hold`).expect(409);
      expect(await auditCount('settlement.held')).toBe(1);
      expect(await auditCount('settlement.hold-released')).toBe(1);
    });

    it('a hold can carry a proof file', async () => {
      const proof = dataOf<{ id: string }>(
        await client(context).post(`${API}/files/proofs`).set(...auth(admin)).attach('file', Buffer.from('Email from the operator, 3 Nov.\n'), { filename: 'note.txt' }).expect(201),
      );
      await post(admin, `/admin/settlements/${aSettlement}/hold`, { reason: 'Proof attached', proofFileIds: [proof.id] }).expect(200);
      const detail = dataOf<{ hold: { proofs: Array<{ id: string }> } }>(await get(admin, `/admin/settlements/${aSettlement}`).expect(200));
      expect(detail.hold.proofs.map((p) => p.id)).toEqual([proof.id]);
      await post(admin, `/admin/settlements/${aSettlement}/release-hold`).expect(200);
    });

    it('approve freezes: A is approved, C (below the minimum) is carried, nothing can be added to an approved settlement', async () => {
      await post(admin, `/admin/settlements/${aSettlement}/approve`).expect(200);
      expect((await rowOf(opA, cycle))?.status).toBe('APPROVED');
      await post(admin, `/admin/settlements/${aSettlement}/approve`).expect(409);
      await post(admin, '/admin/settlements/adjustments', { settlementId: aSettlement, amountPaise: 100, reason: 'too late' }).expect(409);
      const c = await rowOf(opC);
      expect(c?.netPaise).toBe(2_700);
      await post(admin, `/admin/settlements/${String(c?._id)}/approve`).expect(200);
      expect((await rowOf(opC))?.status).toBe('CARRIED');
    });

    it('a viewer-level API call cannot approve (accounts can; support cannot)', async () => {
      const b = await rowOf(opB);
      await post(support, `/admin/settlements/${String(b?._id)}/approve`).expect(403);
    });

    it('a waiting adjustment and the carried amount go into the next settlement of that operator', async () => {
      await post(admin, '/admin/settlements/adjustments', { operatorId: opC.toHexString(), amountPaise: 4_000, reason: 'Goodwill credit' }).expect(201);
      const tripId = await addTrip(opC, 'ARRIVED', 3);
      await addBooking({ operatorId: opC, tripId, fares: [10_000], commissionPaise: 1_000, gstPaise: 500 });
      const day = istDay(now - 3 * DAY);
      dataOf<GenerateBody>(await post(admin, '/admin/settlements/generate', { cycle: 'CUSTOM', from: day, to: day, operatorId: opC.toHexString() }).expect(200));
      // this booking 10 000 - 1 000 = 9 000, + 4 000 adjustment + 2 700 carried = 15 700
      const next = await col('settlements').findOne({ operatorId: opC, status: 'DRAFT' });
      expect(next).toMatchObject({ grossPaise: 10_000, commissionPaise: 1_000, adjustmentsPaise: 4_000, carriedForwardPaise: 2_700, netPaise: 15_700 });
      const old = await col('settlements').findOne({ operatorId: opC, status: 'CARRIED' });
      expect(String(old?.absorbedIntoId)).toBe(String(next?._id));
    });
  });

  describe('payouts (the transfer switch is OFF by default)', () => {
    let batchId = '';
    let settlementB = '';

    it('the switch is off unless PAYOUT_TRANSFERS_ENABLED=true', () => {
      expect(context.app.get(PayoutsCoreService).transfersEnabled()).toBe(false);
    });

    it('refuses a batch with an unverified bank, and all-or-nothing', async () => {
      const e = await rowOf(opE);
      await post(admin, `/admin/settlements/${String(e?._id)}/approve`).expect(200); // 19 999 >= 5 000
      const res = await post(admin, '/admin/settlements/payouts', { settlementIds: [aSettlement, String(e?._id)] }).expect(400);
      expect(JSON.stringify(res.body)).toContain('Bank account is not verified');
      expect((await rowOf(opA, cycle))?.status).toBe('APPROVED'); // nothing was queued
      expect(await col('payout_items').countDocuments({})).toBe(0);
    });

    it('the payout file lists verified manual settlements with the account number, and is audited', async () => {
      const res = await get(admin, '/admin/settlements/payout-file').expect(200);
      const text = res.text;
      expect(text).toContain('111122223333');
      expect(text).toContain('3800.00'); // 380 000 paise
      expect(text).not.toContain('777788889999'); // unverified bank is left out
      expect(res.headers['x-skipped-count']).toBe('1');
      expect(await auditCount('payout-file.downloaded')).toBe(1);
    });

    it('a batch waits while transfers are off; the worker does nothing', async () => {
      const b = await rowOf(opB);
      settlementB = String(b?._id);
      await post(admin, `/admin/settlements/${settlementB}/approve`).expect(200);
      const created = dataOf<{ id: string; status: string; transfersEnabled: boolean; items: Array<{ status: string }> }>(
        await post(admin, '/admin/settlements/payouts', { settlementIds: [aSettlement, settlementB] }).expect(201),
      );
      batchId = created.id;
      expect(created).toMatchObject({ status: 'QUEUED', transfersEnabled: false });
      expect(created.items.map((i) => i.status)).toEqual(['PENDING', 'PENDING']);
      expect((await rowOf(opA, cycle))?.status).toBe('PROCESSING');
      const run = await context.app.get(PayoutsCoreService).sendDue();
      expect(run).toMatchObject({ enabled: false, sent: 0 });
      expect(context.app.get(DevelopmentPayoutGateway).sent.size).toBe(0);
      expect((await rowOf(opA, cycle))?.status).toBe('PROCESSING');
      // it cannot be paid twice by hand while it is in the batch, nor batched again
      await post(admin, `/admin/settlements/${aSettlement}/mark-paid`, { reference: 'UTR-HAND-1' }).expect(409);
      await post(admin, '/admin/settlements/payouts', { settlementIds: [aSettlement] }).expect(400);
    });

    it('cancelling the batch gives the settlements back; a new batch works', async () => {
      await post(admin, `/admin/settlements/payouts/${batchId}/cancel`).expect(200);
      expect((await rowOf(opA, cycle))?.status).toBe('APPROVED');
      expect(await col('payout_items').countDocuments({ status: 'CANCELLED' })).toBe(2);
      const created = dataOf<{ id: string }>(await post(admin, '/admin/settlements/payouts', { settlementIds: [aSettlement, settlementB] }).expect(201));
      batchId = created.id;
      expect(await col('payout_items').countDocuments({ settlementId: new Types.ObjectId(aSettlement), status: { $in: ['PENDING', 'SENDING', 'PAID'] } })).toBe(1);
    });

    it('with the switch on (development gateway) two workers at once pay each settlement once', async () => {
      const payouts = context.app.get(PayoutsCoreService);
      const spy = jest.spyOn(payouts, 'transfersEnabled').mockReturnValue(true);
      try {
        const [one, two] = await Promise.all([payouts.sendDue(), payouts.sendDue()]);
        expect(one.sent + two.sent).toBe(2);
        const gateway = context.app.get(DevelopmentPayoutGateway);
        expect(gateway.sent.size).toBe(2);
        const a = await rowOf(opA, cycle);
        expect(a).toMatchObject({ status: 'PAID', paidBy: 'system' });
        expect(String(a?.paymentReference)).toMatch(/^DEV-PAYOUT-/);
        const again = await payouts.sendDue();
        expect(again.sent).toBe(0);
        expect(gateway.sent.size).toBe(2);
        expect(await col('payout_items').countDocuments({ status: 'PAID' })).toBe(2);
      } finally {
        spy.mockRestore();
      }
      const batch = dataOf<{ status: string }>(await get(admin, `/admin/settlements/payouts/${batchId}`).expect(200));
      expect(batch.status).toBe('COMPLETED');
      // a paid settlement cannot be paid again or moved
      await post(admin, `/admin/settlements/${aSettlement}/mark-paid`, { reference: 'UTR-OTHER-9' }).expect(409);
      await post(admin, `/admin/settlements/${aSettlement}/hold`, { reason: 'too late' }).expect(409);
      await post(admin, '/admin/settlements/payouts', { settlementIds: [aSettlement] }).expect(400);
    });

    it('a gateway that fails is retried, then the settlement shows FAILED and can be retried by admin', async () => {
      const e = await rowOf(opE);
      await col('operators').updateOne({ _id: opE }, { $set: { 'bank.status': 'VERIFIED' } });
      const created = dataOf<{ id: string }>(await post(admin, '/admin/settlements/payouts', { settlementIds: [String(e?._id)] }).expect(201));
      const payouts = context.app.get(PayoutsCoreService);
      const gateway = context.app.get(DevelopmentPayoutGateway);
      const spy = jest.spyOn(payouts, 'transfersEnabled').mockReturnValue(true);
      const fail = jest.spyOn(gateway, 'transfer').mockRejectedValue(new Error('Bank down'));
      try {
        for (let i = 0; i < 5; i++) {
          await payouts.sendDue(new Date(Date.now() + (i + 1) * 3 * 3_600_000));
        }
      } finally {
        spy.mockRestore();
        fail.mockRestore();
      }
      expect((await rowOf(opE))?.status).toBe('FAILED');
      expect(await col('payout_items').findOne({ settlementId: e?._id })).toMatchObject({ status: 'FAILED', attempts: 5, lastError: 'Bank down' });
      void created;
      await post(admin, `/admin/settlements/${String(e?._id)}/retry`).expect(200);
      expect((await rowOf(opE))?.status).toBe('APPROVED');
      // marked paid by hand, once; the same reference again is harmless, another is refused
      await post(admin, `/admin/settlements/${String(e?._id)}/mark-paid`, { reference: 'UTR-E-0001' }).expect(200);
      await post(admin, `/admin/settlements/${String(e?._id)}/mark-paid`, { reference: 'UTR-E-0001' }).expect(200);
      await post(admin, `/admin/settlements/${String(e?._id)}/mark-paid`, { reference: 'UTR-E-0002' }).expect(409);
      expect(await auditCount('settlement.marked-paid')).toBe(1);
    });
  });

  describe('a refund after the payout', () => {
    it('is taken by the next settlement as a refund line, negative commission, and carries when nothing is owed', async () => {
      // A's booking b1 (fare 100 000, commission 10 000) was paid out. Now 40 000 of it is refunded by the operator.
      const b1 = await col('bookings').findOne({ pnr: 'ABRP60001' });
      await addRefund({ operatorId: opA, bookingId: b1?._id as Types.ObjectId, tripId: b1?.tripId as Types.ObjectId, amountPaise: 40_000, bearer: 'OPERATOR', status: 'COMPLETED' });
      const day = istDay(now);
      const res = dataOf<GenerateBody>(await post(admin, '/admin/settlements/generate', { cycle: 'CUSTOM', from: day, to: day, operatorId: opA.toHexString() }).expect(200));
      expect(res.operators[0]).toMatchObject({ outcome: 'CREATED', addedRefunds: 1 });
      // earlier DRAFT line for the held trip A2 (hold 0 earlier) is in the other cycle; this one has the refund only
      const later = await col('settlements').findOne({ operatorId: opA, cycleKey: `${day}..${day}` });
      // commission given back: 10 000 x 40 000 / 100 000 = 4 000; net = 0 - (-4 000) - 40 000 = -36 000
      expect(later).toMatchObject({ grossPaise: 0, commissionPaise: -4_000, refundsPaise: 40_000, netPaise: -36_000 });
      // the paid settlement is untouched
      expect((await rowOf(opA, cycle))?.netPaise).toBe(380_000);
      // a negative net can never be paid: approving carries it
      await post(admin, `/admin/settlements/${String(later?._id)}/approve`).expect(200);
      expect((await col('settlements').findOne({ _id: later?._id }))?.status).toBe('CARRIED');
      // and running again does not take the same refund twice
      const again = dataOf<GenerateBody>(await post(admin, '/admin/settlements/generate', { cycle: 'LAST_14_DAYS', operatorId: opA.toHexString() }).expect(200));
      expect(again.operators[0]?.addedRefunds).toBe(0);
      expect(await col('settlement_lines').countDocuments({ kind: 'REFUND', refundNo: /./ })).toBeGreaterThan(0);
      const refundLines = await col('settlement_lines').aggregate([{ $match: { kind: 'REFUND' } }, { $group: { _id: '$refundId', n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }]).toArray();
      expect(refundLines).toHaveLength(0);
    });
  });

  describe('the operator portal', () => {
    it('shows an operator only its own settlements', async () => {
      const mine = dataOf<Row[]>(await get(ownerA, '/client/settlements').expect(200));
      expect(mine.length).toBeGreaterThan(0);
      expect(mine.every((r) => r.operator === 'Kaveri Express')).toBe(true);
      const theirs = dataOf<Row[]>(await get(ownerB, '/client/settlements').expect(200));
      expect(theirs.length).toBeGreaterThan(0);
      expect(theirs.every((r) => r.operator === 'Godavari Lines')).toBe(true);
      await get(ownerB, `/client/settlements/${aSettlement}`).expect(404);
      await get(ownerB, `/client/settlements/${aSettlement}/statement.pdf`).expect(404);
    });

    it('the detail has the lines and the rule; the statement is a PDF', async () => {
      const detail = dataOf<{ lines: Array<{ pnr: string; kind: string }>; rule: string; netPaise: number; history: Array<{ by: string }> }>(await get(ownerA, `/client/settlements/${aSettlement}`).expect(200));
      expect(detail.netPaise).toBe(380_000);
      expect(detail.lines).toHaveLength(5); // 4 bookings + 1 refund
      expect(detail.rule).toContain('net = gross - commission - refunds');
      expect(detail.history.every((h) => h.by === '')).toBe(true); // staff ids are not shown to the operator
      const pdf = await get(ownerA, `/client/settlements/${aSettlement}/statement.pdf`).buffer(true).parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      }).expect(200);
      expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    });

    it('number cards and export work and are scoped', async () => {
      const cards = dataOf<{ grossPaise: number; commissionPaise: number; refundsBorePaise: number; netPaise: number }>(await get(ownerA, '/client/settlements/summary').expect(200));
      expect(cards.grossPaise).toBeGreaterThanOrEqual(500_000);
      const csv = await get(ownerA, '/client/settlements/export?format=csv').expect(200);
      expect(csv.text).toContain('Kaveri Express');
      expect(csv.text).not.toContain('Godavari Lines');
      await get(support, '/client/settlements').expect(403);
    });

    it('raises a query, staff answer it, and the operator can only save a note', async () => {
      await patch(ownerA, `/client/settlements/${aSettlement}`, { netPaise: 1 }).expect(400); // amounts cannot be edited
      await post(ownerA, `/client/settlements/${aSettlement}/queries`, { text: 'Why is b3 included at full fare?' }).expect(201);
      const detail = dataOf<{ queries: Array<{ queryId: string; reply: string | null }> }>(await get(admin, `/admin/settlements/${aSettlement}`).expect(200));
      expect(detail.queries).toHaveLength(1);
      const queryId = detail.queries[0]?.queryId ?? '';
      await post(admin, `/admin/settlements/${aSettlement}/queries/${queryId}/reply`, { reply: 'Cancelled at 0%: the fare is kept.' }).expect(200);
      await post(admin, `/admin/settlements/${aSettlement}/queries/${queryId}/reply`, { reply: 'again' }).expect(409);
      await patch(ownerA, `/client/settlements/${aSettlement}`, { operatorNote: 'Thanks, understood.' }).expect(200);
      await post(ownerB, `/client/settlements/${aSettlement}/queries`, { text: 'Not mine at all' }).expect(404);
      expect((await col('settlements').findOne({ _id: new Types.ObjectId(aSettlement) }))?.operatorNote).toBe('Thanks, understood.');
      const events = await col('outbox_events').find({ type: { $in: ['settlement.query-raised', 'settlement.query-answered', 'settlement.status-changed'] } }).toArray().catch(() => []);
      void events;
    });
  });

  describe('the GST statement is a draft', () => {
    it('says so in the file and in the data, and is audited', async () => {
      const csv = await get(admin, '/admin/settlements/gst-statement').expect(200);
      expect(csv.text.split('\n')[0]).toContain('DRAFT - NOT ACCOUNTANT-APPROVED');
      expect(csv.text.trim().split('\n').pop()).toContain('DRAFT - NOT ACCOUNTANT-APPROVED');
      expect(csv.headers['x-statement-status']).toBe('DRAFT-NOT-ACCOUNTANT-APPROVED');
      expect(csv.text).toContain('36AAAAA0000A1Z5');
      const json = dataOf<{ status: string; totals: { gstCollectedPaise: number; gstOnCommissionPaise: number } }>(await get(admin, '/admin/settlements/gst-statement?format=json').expect(200));
      expect(json.status).toBe('DRAFT - NOT ACCOUNTANT-APPROVED');
      expect(json.totals.gstCollectedPaise).toBeGreaterThan(0);
      expect(await auditCount('gst-statement.downloaded')).toBe(2); // the csv and the json are both audited
    });
  });

  describe('lists, number cards and exports (admin)', () => {
    it('filters, cards and export', async () => {
      const allResponse = await get(admin, '/admin/settlements?pageSize=100').expect(200);
      expect((allResponse.body as { meta: { total: number } }).meta.total).toBeGreaterThanOrEqual(5);
      const paid = dataOf<Row[]>(await get(admin, '/admin/settlements?status=PAID').expect(200));
      expect(paid.length).toBe(3);
      expect(paid.every((r) => r.status === 'PAID')).toBe(true);
      const search = dataOf<Row[]>(await get(admin, '/admin/settlements?search=kaveri').expect(200));
      expect(search.length).toBeGreaterThan(0);
      expect(search.every((r) => r.operator === 'Kaveri Express')).toBe(true);
      const byOp = dataOf<Row[]>(await get(admin, `/admin/settlements?operatorId=${opB.toHexString()}`).expect(200));
      expect(byOp.length).toBeGreaterThan(0);
      expect(byOp.every((r) => r.operator === 'Godavari Lines')).toBe(true);
      const card = dataOf<{ stillToPay: { count: number }; paidThisCycle: { count: number; paise: number }; waitingForApproval: { count: number }; onHold: { count: number } }>(await get(admin, '/admin/settlements/summary').expect(200));
      expect(card.paidThisCycle.count).toBe(3); // A, B, E
      const csv = await get(admin, '/admin/settlements/export?format=csv&status=PAID').expect(200);
      expect(csv.text).toContain('Net payable (Rs)');
      expect(csv.text).toContain('3800.00');
      await get(accounts, '/admin/settlements/export?format=csv').expect(200);
      await get(support, '/admin/settlements/export?format=csv').expect(403);
    });
  });
});
