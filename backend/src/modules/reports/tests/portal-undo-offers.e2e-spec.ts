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

/** Phase 8: Undo for crew and fares, offer request view and export (E.6, E.11, E.15). Own operator only. */
describe('Portal undo and offer requests e2e (E.6, E.11, E.15)', () => {
  let context: AuthTestContext;
  let ownerA: Caller;
  let ownerB: Caller;
  const opA = new Types.ObjectId();
  const opB = new Types.ObjectId();
  const crewId = new Types.ObjectId();
  const fareId = new Types.ObjectId();
  const as = (who: Caller) => ({
    get: (p: string) =>
      client(context)
        .get(`${API}${p}`)
        .set(...bearer(who.tokens)),
    post: (p: string, body: object = {}) =>
      client(context)
        .post(`${API}${p}`)
        .set(...bearer(who.tokens))
        .send(body),
  });

  beforeAll(async () => {
    context = await createAuthTestApp();
    ownerA = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId: opA });
    ownerB = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId: opB });
    await context.connection.collection('operator_crew').insertOne({
      _id: crewId,
      operatorId: opA,
      name: 'Ravi Driver',
      role: 'DRIVER',
      phone: '9876500011',
      status: 'INACTIVE',
      isDeleted: true,
      deletedAt: new Date(),
    });
    await context.connection.collection('fares').insertOne({
      _id: fareId,
      operatorId: opA,
      routeId: new Types.ObjectId(),
      route: 'Vijayawada to Guntur',
      seatType: 'AC Seater',
      weekday: 30000,
      weekend: 32000,
      festival: 35000,
      from: '2026-11-01',
      status: 'ACTIVE',
      isDeleted: true,
      deletedAt: new Date(),
    });
  }, 120_000);

  afterAll(async () => {
    await context.connection.dropDatabase();
    await context.close();
  }, 60_000);

  it('Undo brings back a removed crew member and a deleted fare; another operator gets 404', async () => {
    await as(ownerB).post(`/client/crew/${crewId.toHexString()}/restore`).expect(404);
    await as(ownerB).post(`/client/fares/${fareId.toHexString()}/restore`).expect(404);
    const crew = dataOf<any>(
      await as(ownerA).post(`/client/crew/${crewId.toHexString()}/restore`).expect(200),
    );
    expect(crew.name).toBe('Ravi Driver');
    expect(
      (await context.connection.collection('operator_crew').findOne({ _id: crewId }))?.isDeleted,
    ).toBe(false);
    const fare = dataOf<any>(
      await as(ownerA).post(`/client/fares/${fareId.toHexString()}/restore`).expect(200),
    );
    expect(fare.route).toBe('Vijayawada to Guntur');
    expect(
      await context.connection.collection('audit_logs').countDocuments({ action: 'fare.restored' }),
    ).toBe(1);
    await as(ownerA).post(`/client/fares/${fareId.toHexString()}/restore`).expect(404); // not deleted any more
  });

  it('offer requests: view one and export; another operator cannot see it', async () => {
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
    const made = dataOf<any>(
      await as(ownerA)
        .post('/client/offer-requests', {
          code: `P8${Date.now().toString(36).toUpperCase()}`.slice(0, 20),
          title: 'Weekend special',
          discountType: 'PERCENT',
          value: 10,
          startsAt: day(-1),
          endsAt: day(30),
          reason: 'Fill Friday buses',
        })
        .expect((r) => expect([200, 201]).toContain(r.status)),
    );
    const one = dataOf<any>(await as(ownerA).get(`/client/offer-requests/${made.id}`).expect(200));
    expect(one.title).toBe('Weekend special');
    await as(ownerB).get(`/client/offer-requests/${made.id}`).expect(404);
    const csv = await as(ownerA).get('/client/offer-requests/export').expect(200);
    expect(csv.text).toContain('"Weekend special"');
    const other = await as(ownerB).get('/client/offer-requests/export').expect(200);
    expect(other.text).not.toContain('Weekend special');
  });

  it('trip manifest lists the real passengers by seat with boarding point and check-in; PDF downloads; another operator gets 404', async () => {
    const db = context.connection;
    const tripId = new Types.ObjectId();
    const bp = new Types.ObjectId();
    const now = Date.now();
    await db.collection('trips').insertOne({
      _id: tripId,
      operatorId: opA,
      tripCode: 'TRP-8801',
      route: 'Vijayawada to Guntur',
      status: 'SCHEDULED',
      departureAt: new Date(now + 86_400_000),
      arrivalAt: new Date(now + 90_000_000),
      travelDate: '2026-11-21',
      timezone: 'Asia/Kolkata',
      routeId: new Types.ObjectId(),
      busId: new Types.ObjectId(),
      originCityId: new Types.ObjectId(),
      destinationCityId: new Types.ObjectId(),
      startingFarePaise: 20_000,
      currency: 'INR',
      durationMinutes: 60,
      departureMinuteOfDay: 600,
      boardingPoints: [
        {
          pointId: bp,
          cityId: new Types.ObjectId(),
          name: 'Benz Circle',
          address: 'x',
          time: new Date(now + 86_400_000),
        },
      ],
      droppingPoints: [],
      seatCounts: { total: 40, available: 37, booked: 3, locked: 0, blocked: 0 },
      bus: {
        name: 'Coach',
        registrationNumber: 'AP 1',
        busTypeKey: 'AC_SEATER',
        busTypeName: 'AC Seater',
        isAc: true,
        berthType: 'SEATER',
        amenities: [],
      },
    });
    const b1 = new Types.ObjectId();
    await db.collection('bookings').insertMany([
      {
        _id: b1,
        pnr: 'MAN1',
        lockId: 'm1',
        tripId,
        operatorId: opA,
        status: 'PARTIALLY_CANCELLED',
        boardingPointId: bp.toHexString(),
        contact: { mobile: '9876500001' },
        passengers: [
          { seatId: '12', name: 'Lakshmi', age: 30, gender: 'FEMALE', status: 'ACTIVE' },
          { seatId: '13', name: 'Gone', age: 40, gender: 'MALE', status: 'CANCELLED' },
          { seatId: '2', name: 'Ravi', age: 35, gender: 'MALE', status: 'ACTIVE' },
        ],
      },
      {
        pnr: 'MAN2',
        lockId: 'm2',
        tripId,
        operatorId: opA,
        status: 'FAILED',
        contact: { mobile: '9' },
        passengers: [{ seatId: '5', name: 'Unpaid', age: 20, gender: 'MALE', status: 'ACTIVE' }],
      },
    ]);
    await db
      .collection('check_in_records')
      .insertOne({ tripId, bookingId: b1, seatId: '12', status: 'CHECKED_IN' });
    const view = dataOf<any>(
      await as(ownerA).get(`/client/trips/${tripId.toHexString()}/manifest`).expect(200),
    );
    expect(view.passengers.map((p: any) => [p.seat, p.name, p.boardingPoint, p.checkIn])).toEqual([
      ['2', 'Ravi', 'Benz Circle', 'NOT_YET'],
      ['12', 'Lakshmi', 'Benz Circle', 'CHECKED_IN'],
    ]);
    expect(view.message).toBe('2 passengers.');
    const pdf = await as(ownerA)
      .get(`/client/trips/${tripId.toHexString()}/manifest.pdf`)
      .expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    await as(ownerB).get(`/client/trips/${tripId.toHexString()}/manifest`).expect(404);
    await as(ownerB).get(`/client/trips/${tripId.toHexString()}/manifest.pdf`).expect(404);
  });
});
