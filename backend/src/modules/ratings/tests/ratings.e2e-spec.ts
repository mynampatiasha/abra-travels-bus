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

const API = '/api/v1';

describe('Ratings e2e', () => {
  let context: AuthTestContext;
  let admin: SeededUser & { tokens: Tokens };
  let opA: SeededUser & { tokens: Tokens };
  let opB: SeededUser & { tokens: Tokens };
  let customer: SeededUser & { tokens: Tokens };
  const opAId = new Types.ObjectId();
  const opBId = new Types.ObjectId();
  const bookingId = new Types.ObjectId();
  const tripId = new Types.ObjectId();

  beforeAll(async () => {
    context = await createAuthTestApp();
    admin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    opA = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId: opAId });
    opB = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId: opBId });
    customer = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });

    // seedAndSignIn already created both operators as ACTIVE companies; give them their names
    for (const [id, companyName] of [
      [opAId, 'Operator A'],
      [opBId, 'Operator B'],
    ] as const) {
      await context.connection
        .collection('operators')
        .updateOne({ _id: id }, { $set: { companyName, status: 'ACTIVE' } }, { upsert: true });
    }
    await context.connection.collection('trips').insertOne({
      _id: tripId,
      operatorId: opAId,
      route: 'Hyderabad to Vijayawada',
      status: 'ARRIVED',
      departureAt: new Date(Date.now() - 86_400_000),
      arrivalAt: new Date(Date.now() - 72_000_000),
    });
    await context.connection.collection('bookings').insertOne({
      _id: bookingId,
      customerId: new Types.ObjectId(customer.id),
      operatorId: opAId,
      tripId,
      lockId: `lock-${bookingId.toHexString()}`,
      pnr: `ABR${Date.now().toString(36).toUpperCase()}`,
      status: 'COMPLETED',
      passengers: [{ seatId: '1', name: 'Asha', age: 28, gender: 'FEMALE', farePaise: 50000, status: 'ACTIVE' }],
      contact: { mobile: '9876543210', email: 'asha@example.com' },
      baseFarePaise: 50000,
      amountPaise: 50000,
      departureAt: new Date(Date.now() - 86_400_000),
    });
  }, 180_000);

  afterAll(async () => {
    await context.connection.collection('booking_ratings').deleteMany({ bookingId });
    await context.connection.collection('bookings').deleteMany({ _id: bookingId });
    await context.connection.collection('trips').deleteMany({ _id: tripId });
    await context.close();
  }, 60_000);

  it('submits rating once per booking, updates within grace window, computes averages and enforces tenant isolation', async () => {
    const created = dataOf<{ id: string; stars: number }>(
      await client(context)
        .post(`${API}/bookings/${bookingId.toHexString()}/rating`)
        .set(...bearer(customer.tokens))
        .send({ stars: 4, tags: ['CLEANLINESS', 'PUNCTUALITY'], comment: 'Smooth ride' })
        .expect(201),
    );
    expect(created.stars).toBe(4);

    // Duplicate submit rejected
    await client(context)
      .post(`${API}/bookings/${bookingId.toHexString()}/rating`)
      .set(...bearer(customer.tokens))
      .send({ stars: 5, tags: [] })
      .expect(409);

    // Edit succeeds
    const edited = dataOf<{ stars: number }>(
      await client(context)
        .patch(`${API}/bookings/${bookingId.toHexString()}/rating`)
        .set(...bearer(customer.tokens))
        .send({ stars: 5, tags: ['OVERALL_EXPERIENCE'], comment: 'Great crew' })
        .expect(200),
    );
    expect(edited.stars).toBe(5);

    // Operator A sees it with avg 5; Operator B sees none
    const listA = dataOf<{ summary: { average: number; total: number }; items: Array<{ id: string }> }>(
      await client(context).get(`${API}/client/ratings`).set(...bearer(opA.tokens)).expect(200),
    );
    expect(listA.summary.average).toBe(5);
    expect(listA.items.some((r) => r.id === created.id)).toBe(true);

    const listB = dataOf<{ summary: { total: number }; items: Array<{ id: string }> }>(
      await client(context).get(`${API}/client/ratings`).set(...bearer(opB.tokens)).expect(200),
    );
    expect(listB.summary.total).toBe(0);
    expect(listB.items).toHaveLength(0);

    // Operator B cannot view or mark complete Operator A's rating
    await client(context)
      .get(`${API}/client/ratings/${created.id}`)
      .set(...bearer(opB.tokens))
      .expect(404);
    // Operator staff cannot use the platform-wide admin list or record, even with ratings.read
    await client(context).get(`${API}/admin/ratings`).set(...bearer(opA.tokens)).expect(403);
    await client(context)
      .get(`${API}/admin/ratings/${created.id}`)
      .set(...bearer(opA.tokens))
      .expect(403);
    await client(context)
      .patch(`${API}/admin/ratings/${created.id}/complete`)
      .set(...bearer(opA.tokens))
      .send({})
      .expect(403);
    await client(context)
      .patch(`${API}/client/ratings/${created.id}/complete`)
      .set(...bearer(opB.tokens))
      .send({})
      .expect(404);

    // Admin sees and marks complete
    const completed = dataOf<{ followUpStatus: string }>(
      await client(context)
        .patch(`${API}/admin/ratings/${created.id}/complete`)
        .set(...bearer(admin.tokens))
        .send({ note: 'Called and thanked' })
        .expect(200),
    );
    expect(completed.followUpStatus).toBe('COMPLETED');
  });
});
