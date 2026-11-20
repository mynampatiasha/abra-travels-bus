/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument -- e2e reads untyped JSON answers */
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

/**
 * Phase 8: operator dashboard (E.1) and commission (E.17). Numbers worked out by hand; operator B's
 * records must never show for operator A.
 *   A: booking today CONFIRMED base 50 000 commission 5 000 (earning 45 000); booking 3 days ago
 *      COMPLETED base 30 000 commission 3 000 (earning 27 000); a FAILED booking today (not a sale).
 *   B: booking today CONFIRMED base 99 999.
 */
describe('Operator dashboard and commission e2e (E.1, E.17)', () => {
  let context: AuthTestContext;
  let superAdmin: Caller;
  let ownerA: Caller;
  let ownerB: Caller;
  let customer: Caller;
  const opA = new Types.ObjectId();
  const opB = new Types.ObjectId();
  const [vij, gnt, nlr] = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()];
  const routeA = new Types.ObjectId();
  const routeB = new Types.ObjectId();
  const running = new Types.ObjectId();
  const upcoming = new Types.ObjectId();
  const now = Date.now();

  const get = (path: string, who: Caller) =>
    client(context)
      .get(`${API}${path}`)
      .set(...bearer(who.tokens));
  const post = (path: string, who: Caller, body: object) =>
    client(context)
      .post(`${API}${path}`)
      .set(...bearer(who.tokens))
      .send(body);

  beforeAll(async () => {
    context = await createAuthTestApp();
    superAdmin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    ownerA = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId: opA });
    ownerB = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId: opB });
    customer = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });
    const db = context.connection;
    await db.collection('cities').insertMany([
      { _id: vij, name: 'Vijayawada', slug: 'vijayawada-x' },
      { _id: gnt, name: 'Guntur', slug: 'guntur-x' },
      { _id: nlr, name: 'Nellore', slug: 'nellore-x' },
    ]);
    await db.collection('routes').insertMany([
      { _id: routeA, operatorId: opA, originCityId: vij, destinationCityId: gnt, status: 'ACTIVE' },
      { _id: routeB, operatorId: opB, originCityId: vij, destinationCityId: nlr, status: 'ACTIVE' },
    ]);
    await db.collection('buses').insertMany([
      { operatorId: opA, registrationNumber: 'AP1', status: 'ACTIVE' },
      { operatorId: opA, registrationNumber: 'AP2', status: 'INACTIVE' },
      { operatorId: opB, registrationNumber: 'AP3', status: 'ACTIVE' },
    ]);
    await db.collection('trips').insertMany([
      {
        _id: running,
        operatorId: opA,
        route: 'Vijayawada to Guntur',
        status: 'IN_TRANSIT',
        driverId: new Types.ObjectId(),
        departureAt: new Date(now - 2 * HOUR),
        seatCounts: { total: 40, booked: 30 },
      },
      {
        _id: upcoming,
        operatorId: opA,
        route: 'Vijayawada to Guntur',
        status: 'SCHEDULED',
        departureAt: new Date(now + 24 * HOUR),
        seatCounts: { total: 40, booked: 0 },
      },
      {
        operatorId: opB,
        route: 'Vijayawada to Nellore',
        status: 'SCHEDULED',
        departureAt: new Date(now + 24 * HOUR),
        seatCounts: { total: 40, booked: 0 },
      },
    ]);
    const b = (
      pnr: string,
      operatorId: Types.ObjectId,
      status: string,
      base: number,
      commission: number,
      ageMs: number,
    ) => ({
      pnr,
      lockId: `l-${pnr}`,
      operatorId,
      tripId: running,
      status,
      baseFarePaise: base,
      commissionPaise: commission,
      amountPaise: base + 2000,
      createdAt: new Date(now - ageMs),
    });
    await db
      .collection('bookings')
      .insertMany([
        b('A1', opA, 'CONFIRMED', 50_000, 5_000, 60_000),
        b('A2', opA, 'COMPLETED', 30_000, 3_000, 3 * 24 * HOUR),
        b('A3', opA, 'FAILED', 70_000, 7_000, 60_000),
        b('B1', opB, 'CONFIRMED', 99_999, 9_999, 60_000),
      ]);
    await db
      .collection('live_tracking')
      .insertOne({ tripId: running, recordedAt: new Date(now - 60_000) });
    await db.collection('payout_settings').insertOne({ gstPct: 5, convenienceFee: 1_000 });
    await client(context)
      .put(`${API}/admin/commission/default`)
      .set(...bearer(superAdmin.tokens))
      .send({ mode: 'PERCENT', value: 1000 })
      .expect(200);
  }, 120_000);

  afterAll(async () => {
    await context.connection.dropDatabase();
    await context.close();
  }, 60_000);

  it('operator A sees only its own numbers, worked out by hand', async () => {
    const view = dataOf<any>(await get('/client/dashboard', ownerA).expect(200));
    const card = (key: string) => view.cards.find((c: any) => c.key === key).value;
    expect(card('earnings7d')).toBe(72_000);
    expect(card('activeBuses')).toBe(1);
    expect(card('upcomingTrips')).toBe(1);
    expect(card('liveNow')).toBe(1);
    expect(card('driversOnDuty')).toBe(1);
    expect(card('occupancy')).toBe(75);
    expect(card('rating')).toBeNull();
    expect(card('bookingsToday')).toBeLessThanOrEqual(1); // A1 was made a minute ago (0 just after India midnight)
    expect(view.attention.find((a: any) => a.key === 'noDriver').count).toBe(1);
    expect(view.bookingsByDay).toHaveLength(14);
    expect(view.earningsByDay.reduce((s: number, d: any) => s + d.earningsPaise, 0)).toBe(72_000);
    expect(JSON.stringify(view)).not.toContain('99999');
  });

  it('operator B sees its own, staff and customers are refused', async () => {
    const view = dataOf<any>(await get('/client/dashboard', ownerB).expect(200));
    expect(view.cards.find((c: any) => c.key === 'earnings7d').value).toBe(90_000);
    await get('/client/dashboard', superAdmin).expect(403);
    await get('/client/dashboard', customer).expect(403);
  });

  it('commission: the operator sees its own routes and the rule; the calculator uses its own operator', async () => {
    const view = dataOf<any>(await get('/client/commission', ownerA).expect(200));
    expect(view.routes).toEqual([{ id: routeA.toHexString(), name: 'Vijayawada to Guntur' }]);
    const calc = dataOf<any>(
      await post('/client/commission/calculate', ownerA, {
        farePerSeatPaise: 50_000,
        seats: 2,
        routeId: routeA.toHexString(),
      }).expect(200),
    );
    expect(calc.amounts).toMatchObject({
      operatorFare: 100_000,
      commission: 10_000,
      operatorReceives: 100_000,
    });
    expect(calc.ruleCopy).toBeUndefined();
    await post('/client/commission/calculate', ownerA, {
      farePerSeatPaise: 50_000,
      seats: 1,
      routeId: routeB.toHexString(),
    }).expect(404);
    await post('/client/commission/calculate', ownerA, { seats: 1 }).expect(400);
    await get('/client/commission', customer).expect(403);
    await get('/client/commission', superAdmin).expect(403);
  });

  it('the operator access matrix is readable and lists the four operator roles', async () => {
    const matrix = dataOf<any>(await get('/client/users/matrix', ownerA).expect(200));
    expect(matrix.pages.length).toBeGreaterThan(5);
    expect(Object.keys(matrix.pages[0].levels).sort()).toEqual([
      'accounts',
      'booking',
      'manager',
      'owner',
    ]);
  });
});
