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

/**
 * Phase 8 (E.14, E.20): portal users and operator bookings.
 * Regression: an operator could invite (or move) a user to any role key, SUPER_ADMIN included.
 */
describe('Portal users and operator bookings e2e (E.14, E.20)', () => {
  let context: AuthTestContext;
  let ownerA: Caller;
  let ownerB: Caller;
  const opA = new Types.ObjectId();
  const opB = new Types.ObjectId();
  const bookingA = new Types.ObjectId();
  const as = (who: Caller) => ({
    get: (p: string) =>
      client(context)
        .get(`${API}${p}`)
        .set(...bearer(who.tokens)),
    post: (p: string, body: object) =>
      client(context)
        .post(`${API}${p}`)
        .set(...bearer(who.tokens))
        .send(body),
    patch: (p: string, body: object) =>
      client(context)
        .patch(`${API}${p}`)
        .set(...bearer(who.tokens))
        .send(body),
  });

  beforeAll(async () => {
    context = await createAuthTestApp();
    ownerA = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId: opA });
    ownerB = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId: opB });
    const tripA = new Types.ObjectId();
    await context.connection.collection('trips').insertOne({
      _id: tripA,
      operatorId: opA,
      route: 'Vijayawada to Guntur',
      departureAt: new Date(Date.now() + 86_400_000),
      status: 'SCHEDULED',
    });
    await context.connection.collection('bookings').insertMany([
      {
        _id: bookingA,
        pnr: 'OPA1',
        lockId: 'opa1',
        tripId: tripA,
        operatorId: opA,
        status: 'CONFIRMED',
        amountPaise: 52_500,
        baseFarePaise: 50_000,
        customerId: new Types.ObjectId(),
        contact: { mobile: '9876500001', email: 'ravi@example.com' },
        passengers: [
          {
            seatId: '3',
            name: 'Ravi',
            age: 30,
            gender: 'MALE',
            farePaise: 50_000,
            status: 'ACTIVE',
          },
        ],
        createdAt: new Date(),
      },
      {
        pnr: 'OPB1',
        lockId: 'opb1',
        tripId: new Types.ObjectId(),
        operatorId: opB,
        status: 'CONFIRMED',
        amountPaise: 10_000,
        baseFarePaise: 10_000,
        customerId: new Types.ObjectId(),
        contact: { mobile: '9000000000', email: 'b@example.com' },
        passengers: [],
        createdAt: new Date(),
      },
    ]);
  }, 120_000);

  afterAll(async () => {
    await context.connection.dropDatabase();
    await context.close();
  }, 60_000);

  it('an operator can only give Manager, Booking staff or Accounts; platform roles and the owner role are refused', async () => {
    for (const role of ['SUPER_ADMIN', 'OPERATOR_ADMIN', 'DRIVER', 'NOT_A_ROLE', 'CUSTOMER']) {
      const res = await as(ownerA)
        .post('/client/users', {
          name: 'Someone',
          email: `${role.toLowerCase()}@example.com`,
          role,
        })
        .expect(400);
      expect(JSON.stringify(res.body)).toContain('Choose Manager, Booking staff or Accounts.');
    }
    expect(
      await context.connection
        .collection('users')
        .countDocuments({ email: 'super_admin@example.com' }),
    ).toBe(0);
    const manager = dataOf<any>(
      await as(ownerA)
        .post('/client/users', { name: 'Mona Manager', email: 'mona@example.com', role: 'ADMIN' })
        .expect((r) => expect([200, 201]).toContain(r.status)),
    );
    const stored = await context.connection
      .collection('users')
      .findOne({ email: 'mona@example.com' });
    const roles = await context.connection
      .collection('roles')
      .find({ _id: { $in: stored?.roleIds ?? [] } })
      .toArray();
    expect(roles.map((r) => r.key)).toEqual(['OPERATOR_MANAGER']);
    await as(ownerA).patch(`/client/users/${manager.id}`, { role: 'SUPER_ADMIN' }).expect(400);
    const moved = dataOf<any>(
      await as(ownerA).patch(`/client/users/${manager.id}`, { role: 'ACCOUNTS' }).expect(200),
    );
    expect(moved.role).toBe('ACCOUNT_STAFF');
  });

  it('portal users export lists only the own company', async () => {
    const csv = await as(ownerA).get('/client/users/export').expect(200);
    expect(csv.text).toContain('Mona Manager');
    const other = await as(ownerB).get('/client/users/export').expect(200);
    expect(other.text).not.toContain('Mona Manager');
  });

  it('operator bookings: detail and CSV export of the own company only', async () => {
    const one = dataOf<any>(
      await as(ownerA).get(`/client/bookings/${bookingA.toHexString()}`).expect(200),
    );
    expect(one.pnr).toBe('OPA1');
    await as(ownerB).get(`/client/bookings/${bookingA.toHexString()}`).expect(404);
    const csv = await as(ownerA).get('/client/bookings/export').expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('"OPA1"');
    expect(csv.text).toContain('"525.00"');
    expect(csv.text).not.toContain('OPB1');
  });
});
