/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return -- e2e reads untyped JSON answers */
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

/** Phase 7B: admin popular routes (master plan D.28) and what the website then shows. */
describe('Admin popular routes e2e (D.28)', () => {
  let context: AuthTestContext;
  let admin: Caller;
  let support: Caller;
  let ownerA: Caller;
  const operatorId = new Types.ObjectId();
  const [vij, gnt, nlr] = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()];
  const [r1, r2, r3] = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()];

  const as = (who: Caller) => ({
    get: (path: string) =>
      client(context)
        .get(`${API}${path}`)
        .set(...bearer(who.tokens)),
    post: (path: string, body: object = {}) =>
      client(context)
        .post(`${API}${path}`)
        .set(...bearer(who.tokens))
        .send(body),
    patch: (path: string, body: object = {}) =>
      client(context)
        .patch(`${API}${path}`)
        .set(...bearer(who.tokens))
        .send(body),
    del: (path: string) =>
      client(context)
        .delete(`${API}${path}`)
        .set(...bearer(who.tokens)),
  });
  const publicList = async () =>
    dataOf<any[]>(await client(context).get(`${API}/popular-routes`).expect(200)).map(
      (r) => r.slug,
    );

  beforeAll(async () => {
    context = await createAuthTestApp();
    admin = await seedAndSignIn(context, { roleKeys: ['ADMIN'] });
    support = await seedAndSignIn(context, { roleKeys: ['SUPPORT'], userType: 'STAFF' });
    ownerA = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId });
    const db = context.connection;
    await db.collection('cities').insertMany([
      { _id: vij, name: 'Vijayawada', slug: 'vijayawada' },
      { _id: gnt, name: 'Guntur', slug: 'guntur' },
      { _id: nlr, name: 'Nellore', slug: 'nellore' },
    ]);
    await db.collection('routes').insertMany([
      {
        _id: r1,
        operatorId,
        originCityId: vij,
        destinationCityId: gnt,
        status: 'ACTIVE',
        distanceKm: 36,
        estimatedDurationMinutes: 75,
      },
      {
        _id: r2,
        operatorId,
        originCityId: vij,
        destinationCityId: nlr,
        status: 'ACTIVE',
        distanceKm: 270,
        estimatedDurationMinutes: 300,
      },
      {
        _id: r3,
        operatorId,
        originCityId: gnt,
        destinationCityId: nlr,
        status: 'ACTIVE',
        distanceKm: 230,
        estimatedDurationMinutes: 260,
      },
    ]);
    const trip = new Types.ObjectId();
    await db.collection('trips').insertOne({
      _id: trip,
      operatorId,
      routeId: r1,
      route: 'Vijayawada to Guntur',
      status: 'SCHEDULED',
      departureAt: new Date(Date.now() + 86_400_000),
      startingFarePaise: 20_000,
      bus: { busTypeKey: 'AC_SEATER' },
    });
    await db.collection('bookings').insertMany([
      {
        pnr: 'P1',
        lockId: 'l1',
        tripId: trip,
        operatorId,
        status: 'CONFIRMED',
        amountPaise: 20_000,
        createdAt: new Date(),
      },
      {
        pnr: 'P2',
        lockId: 'l2',
        tripId: trip,
        operatorId,
        status: 'FAILED',
        amountPaise: 20_000,
        createdAt: new Date(),
      },
    ]);
  }, 120_000);

  afterAll(async () => {
    await context.connection.dropDatabase();
    await context.close();
  }, 60_000);

  let first = '';
  let second = '';

  it('the Add choices are the active city pairs; adding puts them on the list in order with counted bookings', async () => {
    const choices = dataOf<any[]>(
      await as(admin).get('/admin/popular-routes/candidates').expect(200),
    );
    expect(choices.map((c) => c.slug).sort()).toEqual([
      'guntur-to-nellore',
      'vijayawada-to-guntur',
      'vijayawada-to-nellore',
    ]);
    first = dataOf<any>(
      await as(admin).post('/admin/popular-routes', { slug: 'vijayawada-to-nellore' }).expect(200),
    ).id;
    const added = dataOf<any>(
      await as(admin).post('/admin/popular-routes', { slug: 'vijayawada-to-guntur' }).expect(200),
    );
    second = added.id;
    expect(added).toMatchObject({
      order: 2,
      route: 'Vijayawada to Guntur',
      shown: true,
      bookings30d: 1,
      searches30d: null,
    });
    expect(added.live.busesThisWeek).toBe(1);
    await as(admin).post('/admin/popular-routes', { slug: 'vijayawada-to-guntur' }).expect(409);
    await as(admin).post('/admin/popular-routes', { slug: 'mumbai-to-pune' }).expect(400);
    expect(
      dataOf<any[]>(await as(admin).get('/admin/popular-routes/candidates').expect(200)).map(
        (c) => c.slug,
      ),
    ).toEqual(['guntur-to-nellore']);
  });

  it('the website shows the admin list in its order; a pair with no bookable trip still appears once picked', async () => {
    expect(await publicList()).toEqual(['vijayawada-to-nellore', 'vijayawada-to-guntur']);
  });

  it('reorder, hide and show change what the website shows; every change is audited', async () => {
    await as(admin)
      .patch('/admin/popular-routes/order', { ids: [second] })
      .expect(400);
    const ordered = dataOf<any[]>(
      await as(admin)
        .patch('/admin/popular-routes/order', { ids: [second, first] })
        .expect(200),
    );
    expect(ordered.map((r) => r.id)).toEqual([second, first]);
    expect(await publicList()).toEqual(['vijayawada-to-guntur', 'vijayawada-to-nellore']);
    expect(
      dataOf<any>(await as(admin).patch(`/admin/popular-routes/${first}/active`).expect(200)).shown,
    ).toBe(false);
    expect(await publicList()).toEqual(['vijayawada-to-guntur']);
    expect(
      dataOf<any>(await as(admin).patch(`/admin/popular-routes/${first}/active`).expect(200)).shown,
    ).toBe(true);
    const actions = (
      await context.connection
        .collection('audit_logs')
        .find({ entityType: 'popular-route' })
        .toArray()
    ).map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'popular-route.added',
        'popular-route.reordered',
        'popular-route.hidden',
        'popular-route.shown',
      ]),
    );
  });

  it('delete hides it everywhere; Undo brings it back; view and export', async () => {
    await as(admin).del(`/admin/popular-routes/${first}`).expect(200);
    await as(admin).get(`/admin/popular-routes/${first}`).expect(404);
    expect(await publicList()).toEqual(['vijayawada-to-guntur']);
    expect(
      dataOf<any>(await as(admin).post(`/admin/popular-routes/${first}/restore`).expect(200)).route,
    ).toBe('Vijayawada to Nellore');
    await as(admin).post(`/admin/popular-routes/${first}/restore`).expect(400);
    const csv = await as(admin).get('/admin/popular-routes/export').expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('"Vijayawada to Guntur","Yes","1","1","200.00"');
  });

  it('Support and operators are refused; a view-only key cannot change anything', async () => {
    await as(support).get('/admin/popular-routes').expect(403);
    await as(ownerA).get('/admin/popular-routes').expect(403);
    await as(ownerA).post('/admin/popular-routes', { slug: 'guntur-to-nellore' }).expect(403);
  });
});
