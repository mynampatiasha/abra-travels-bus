/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call -- e2e reads untyped JSON answers */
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

type Caller = SeededUser & { tokens: Tokens };
const API = '/api/v1';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/**
 * Phase 7B: admin dashboard (D.1) and reports (D.32). The expected numbers below are worked out by
 * hand from the seeded records, not by the code under test.
 *
 * Seeded sales (createdAt within the last 7 days unless said otherwise):
 *   A1 CONFIRMED   operator A, trip T1 (Vijayawada to Guntur)  amount 50 000  commission 5 000
 *   A2 COMPLETED   operator A, trip T1                          amount 30 000  commission 3 000
 *   A3 CANCELLED   operator A, trip T2 (Guntur to Vijayawada)   amount 20 000  commission 2 000  (cancelled 1 day ago)
 *   B1 CONFIRMED   operator B, trip T3 (Vijayawada to Guntur)  amount 10 001  commission   999
 *   X1 FAILED      operator B (not a sale)                      amount 99 999
 *   OLD CONFIRMED  operator A, 10 days ago (only in 30 days)    amount 40 000  commission 4 000
 * 7 days: 4 bookings, gross 110 001, commission 10 999.  30 days: 5 bookings, gross 150 001, commission 14 999.
 */
describe('Admin dashboard and reports e2e (D.1, D.32)', () => {
  let context: AuthTestContext;
  let admin: Caller;
  let support: Caller;
  let accounts: Caller;
  let ownerA: Caller;
  let customer: Caller;

  const opA = new Types.ObjectId();
  const opB = new Types.ObjectId();
  const t1 = new Types.ObjectId();
  const t2 = new Types.ObjectId();
  const t3 = new Types.ObjectId();
  const now = Date.now();

  const get = (path: string, who: Caller) =>
    client(context)
      .get(`${API}${path}`)
      .set(...bearer(who.tokens));
  const booking = (
    pnr: string,
    operatorId: Types.ObjectId,
    tripId: Types.ObjectId,
    status: string,
    amountPaise: number,
    commissionPaise: number,
    ageMs: number,
    extra: object = {},
  ) => ({
    pnr,
    lockId: `lock-${pnr}`,
    operatorId,
    tripId,
    status,
    amountPaise,
    commissionPaise,
    baseFarePaise: amountPaise,
    passengers: [{ name: `Passenger ${pnr}`, status: 'ACTIVE' }],
    contact: { mobile: '9876543210', email: 'x@example.com' },
    createdAt: new Date(now - ageMs),
    ...extra,
  });

  beforeAll(async () => {
    context = await createAuthTestApp();
    admin = await seedAndSignIn(context, { roleKeys: ['ADMIN'] });
    support = await seedAndSignIn(context, { roleKeys: ['SUPPORT'], userType: 'STAFF' });
    accounts = await seedAndSignIn(context, { roleKeys: ['ACCOUNTS'], userType: 'STAFF' });
    ownerA = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId: opA });
    customer = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });
    const db = context.connection;
    // Only these operators exist (seedAndSignIn may have created operator A already)
    await db.collection('operators').deleteMany({});
    await db.collection('operators').insertMany([
      {
        _id: opA,
        displayName: 'Krishna Coaches',
        status: 'ACTIVE',
        createdAt: new Date(now - 400 * DAY),
      },
      {
        _id: opB,
        displayName: 'Godavari Lines',
        status: 'ACTIVE',
        createdAt: new Date(now - 400 * DAY),
      },
      { displayName: 'Pending Travels', status: 'PENDING' },
    ]);
    await db.collection('trips').insertMany([
      {
        _id: t1,
        operatorId: opA,
        tripCode: 'TRP-1',
        route: 'Vijayawada to Guntur',
        status: 'IN_TRANSIT',
        departureAt: new Date(now - 2 * HOUR),
        seatCounts: { total: 40, booked: 30 },
      },
      {
        _id: t2,
        operatorId: opA,
        tripCode: 'TRP-2',
        route: 'Guntur to Vijayawada',
        status: 'ARRIVED',
        departureAt: new Date(now - 2 * DAY),
        seatCounts: { total: 40, booked: 10 },
      },
      {
        _id: t3,
        operatorId: opB,
        tripCode: 'TRP-3',
        route: 'Vijayawada to Guntur',
        status: 'SCHEDULED',
        departureAt: new Date(now + 2 * DAY),
        seatCounts: { total: 30, booked: 1 },
      },
    ]);
    await db.collection('bookings').insertMany([
      booking('A1', opA, t1, 'CONFIRMED', 50_000, 5_000, 1 * DAY),
      booking('A2', opA, t1, 'COMPLETED', 30_000, 3_000, 2 * DAY),
      booking('A3', opA, t2, 'CANCELLED', 20_000, 2_000, 3 * DAY, {
        cancelledAt: new Date(now - DAY),
      }),
      booking('B1', opB, t3, 'CONFIRMED', 10_001, 999, 4 * HOUR),
      booking('X1', opB, t3, 'FAILED', 99_999, 0, 4 * HOUR),
      booking('OLD', opA, t2, 'CONFIRMED', 40_000, 4_000, 10 * DAY),
    ]);
    await db.collection('refunds').insertMany([
      {
        refundNo: 'RF-0000001',
        pnr: 'A3',
        operatorId: opA,
        amountPaise: 18_000,
        bearer: 'OPERATOR',
        status: 'INITIATED',
        createdAt: new Date(now - DAY),
      },
      {
        refundNo: 'RF-0000002',
        pnr: 'A1',
        operatorId: opA,
        amountPaise: 1_000,
        bearer: 'PLATFORM',
        status: 'COMPLETED',
        createdAt: new Date(now - DAY),
      },
    ]);
    await db.collection('payments').insertMany([
      { gatewayOrderId: 'order-failed', status: 'FAILED', createdAt: new Date(now - HOUR) },
      { gatewayOrderId: 'order-ok', status: 'SUCCESS', createdAt: new Date(now - HOUR) },
    ]);
    await db
      .collection('settlements')
      .insertOne({ settlementNo: 'ST-9001', operatorId: opA, cycleKey: 'c1', status: 'DRAFT' });
    await db
      .collection('onboarding_submissions')
      .insertMany([{ status: 'PENDING' }, { status: 'PENDING' }, { status: 'APPROVED' }]);
    await db.collection('sos_alerts').insertMany([
      { alertNumber: 'SOS-1', status: 'TRIGGERED' },
      { alertNumber: 'SOS-2', status: 'RESOLVED' },
    ]);
    await db
      .collection('bus_documents')
      .insertMany([
        { validTill: new Date(now + 5 * DAY) },
        { validTill: new Date(now + 60 * DAY) },
      ]);
    await db.collection('place_requests').insertOne({ status: 'PENDING' });
    await db.collection('live_tracking').insertMany([
      { tripId: t1, recordedAt: new Date(now - 60_000) },
      { tripId: t2, recordedAt: new Date(now - 3 * HOUR) },
    ]);
  }, 120_000);

  afterAll(async () => {
    await context.connection.dropDatabase();
    await context.close();
  }, 60_000);

  describe('dashboard', () => {
    it('number cards for 7 days match the seeded transactions', async () => {
      const view = dataOf<any>(await get('/admin/dashboard?range=7d', admin).expect(200));
      const card = (key: string) => view.cards.find((c: any) => c.key === key);
      expect(card('bookings').value).toBe(4);
      expect(card('gross').value).toBe(110_001);
      expect(card('commission').value).toBe(10_999);
      expect(card('operators').value).toBe(2);
      expect(card('trips').value).toBe(1);
      expect(card('live').value).toBe(1);
      expect(card('refunds').value).toBe(1);
      // trips that left in 7 days: T1 30/40 and T2 10/40 -> 40/80 = 50 %
      expect(card('occupancy').value).toBe(50);
      expect(
        view.cards.every((c: any) => typeof c.goTo === 'string' && c.goTo.startsWith('/')),
      ).toBe(true);
    });

    it('30 days takes in the older booking; today only the newest', async () => {
      const month = dataOf<any>(await get('/admin/dashboard?range=30d', admin).expect(200));
      expect(month.cards.find((c: any) => c.key === 'gross').value).toBe(150_001);
      expect(month.cards.find((c: any) => c.key === 'commission').value).toBe(14_999);
      expect(month.bookingsByDay).toHaveLength(30);
      expect(month.bookingsByDay.reduce((s: number, d: any) => s + d.grossPaise, 0)).toBe(150_001);
      const today = dataOf<any>(await get('/admin/dashboard?range=today', admin).expect(200));
      expect(today.bookingsByDay).toHaveLength(1);
      expect(today.cards.find((c: any) => c.key === 'bookings').value).toBeLessThanOrEqual(1);
    });

    it('needs-your-attention counts, top routes and operators, booking status, latest activity', async () => {
      const view = dataOf<any>(await get('/admin/dashboard?range=7d', admin).expect(200));
      const item = (key: string) => view.attention.find((a: any) => a.key === key).count;
      expect([
        item('kyc'),
        item('sos'),
        item('payments'),
        item('settlements'),
        item('papers'),
        item('places'),
      ]).toEqual([2, 1, 1, 1, 1, 1]);
      expect(view.topRoutes[0]).toEqual({
        route: 'Vijayawada to Guntur',
        bookings: 3,
        grossPaise: 90_001,
      });
      expect(view.topOperators[0]).toMatchObject({
        operator: 'Krishna Coaches',
        bookings: 3,
        grossPaise: 100_000,
      });
      expect(view.bookingStatus).toEqual(
        expect.arrayContaining([
          { status: 'CONFIRMED', count: 2 },
          { status: 'FAILED', count: 1 },
        ]),
      );
      expect(Array.isArray(view.latestActivity)).toBe(true);
    });

    it('export is a CSV file of the same numbers', async () => {
      const res = await get('/admin/dashboard/export?range=7d', admin).expect(200);
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.text).toContain('"Gross sales","1100.01","Rs"');
    });

    it('Support and Accounts may look; operators and customers may not; a bad range is refused', async () => {
      await get('/admin/dashboard', support).expect(200);
      await get('/admin/dashboard', accounts).expect(200);
      await get('/admin/dashboard', ownerA).expect(403);
      await get('/admin/dashboard', customer).expect(403);
      await get('/admin/dashboard?range=1y', admin).expect(400);
    });
  });

  describe('reports', () => {
    it('sales: rows are the paid bookings; totals and the day chart add up', async () => {
      const report = dataOf<any>(await get('/admin/reports/sales?range=7d', admin).expect(200));
      expect(report.rows.map((r: any) => r.pnr).sort()).toEqual(['A1', 'A2', 'A3', 'B1']);
      expect(report.totals).toEqual({ bookings: 4, grossPaise: 110_001, commissionPaise: 10_999 });
      expect(report.byDay.reduce((s: number, d: any) => s + d.grossPaise, 0)).toBe(110_001);
      const searched = dataOf<any>(
        await get('/admin/reports/sales?range=7d&search=godavari', admin).expect(200),
      );
      expect(searched.rows.map((r: any) => r.pnr)).toEqual(['B1']);
    });

    it('operators and commission: per operator, to the paisa', async () => {
      const ops = dataOf<any>(await get('/admin/reports/operators?range=30d', admin).expect(200));
      const a = ops.rows.find((r: any) => r.operator === 'Krishna Coaches');
      expect(a).toMatchObject({
        bookings: 4,
        salesPaise: 140_000,
        cancelled: 1,
        commissionPaise: 14_000,
      });
      const commission = dataOf<any>(
        await get('/admin/reports/commission?range=30d', admin).expect(200),
      );
      expect(commission.totals.commissionPaise).toBe(14_999);
    });

    it('routes, cancellations, refunds and occupancy', async () => {
      const routes = dataOf<any>(await get('/admin/reports/routes?range=7d', admin).expect(200));
      expect(routes.rows.find((r: any) => r.route === 'Vijayawada to Guntur')).toMatchObject({
        bookings: 3,
        salesPaise: 90_001,
      });
      const cancels = dataOf<any>(
        await get('/admin/reports/cancellations?range=7d', admin).expect(200),
      );
      expect(cancels.rows.map((r: any) => r.pnr)).toEqual(['A3']);
      const refunds = dataOf<any>(await get('/admin/reports/refunds?range=7d', admin).expect(200));
      expect(refunds.rows.map((r: any) => [r.refundNo, r.paidBy, r.amountPaise])).toEqual(
        expect.arrayContaining([
          ['RF-0000001', 'Operator', 18_000],
          ['RF-0000002', 'Abra', 1_000],
        ]),
      );
      const occ = dataOf<any>(await get('/admin/reports/occupancy?range=7d', admin).expect(200));
      expect(occ.rows.find((r: any) => r.trip === 'TRP-1')).toMatchObject({
        booked: 30,
        total: 40,
        occupancyPercent: 75,
      });
    });

    it('a row opens the bookings behind it, and "Export these rows" downloads them', async () => {
      const rows = dataOf<any[]>(
        await get(`/admin/reports/operators/rows?range=7d&key=${opB.toHexString()}`, admin).expect(
          200,
        ),
      );
      expect(rows.map((r) => r.pnr)).toEqual(['B1']);
      const trip = dataOf<any[]>(
        await get(`/admin/reports/occupancy/rows?range=7d&key=${t1.toHexString()}`, admin).expect(
          200,
        ),
      );
      expect(trip.map((r) => r.pnr).sort()).toEqual(['A1', 'A2']);
      const csv = await get(
        `/admin/reports/routes/export?range=7d&key=${encodeURIComponent('Guntur to Vijayawada')}`,
        admin,
      ).expect(200);
      expect(csv.text).toContain('"A3"');
      await get('/admin/reports/sales/rows?range=7d&key=NOPE', admin).expect(404);
    });

    it('export of a whole report as CSV (Excel opens it); formula-looking text is neutralised', async () => {
      await context.connection
        .collection('bookings')
        .updateOne({ pnr: 'B1' }, { $set: { 'passengers.0.name': '=HYPERLINK("x")' } });
      const res = await get('/admin/reports/export?type=sales&range=7d&format=xlsx', admin).expect(
        200,
      );
      expect(res.headers['content-disposition']).toContain('report-sales-7d.csv');
      expect(res.text).toContain('"\'=HYPERLINK(""x"")"');
      expect(res.text).toContain('"500.00"');
    });

    it('Accounts may read reports; Support, operators and customers may not; unknown report is 404', async () => {
      await get('/admin/reports/sales', accounts).expect(200);
      await get('/admin/reports/sales', support).expect(403);
      await get('/admin/reports/sales', ownerA).expect(403);
      await get('/admin/reports/sales', customer).expect(403);
      await get('/admin/reports/nothing', admin).expect(404);
      await get('/admin/reports/sales?range=5d', admin).expect(400);
    });
  });
});
