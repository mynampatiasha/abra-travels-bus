import { randomInt } from 'node:crypto';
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
import { seedCity, seedTrip, travelDateIn } from '../../trips/tests/discovery-e2e.fixture';

export interface ChatBody {
  reply: string;
  turnId: string;
  toolsUsed: string[];
  proposals: Array<{ id: string; description: string; expiresAt: string }>;
  language: string;
}
export type Who = SeededUser & { tokens: Tokens };

export const API = '/api/v1';

/**
 * The world the assistant e2e suites talk about, made through the real application: staff, two
 * customers, two operators with their portal users, two drivers, a trip of tomorrow on sale
 * (Anna holds, books and pays seats 1 and 2 through the real booking flow), a trip of today that
 * is boarding (driven by `driver`, two passengers of Ben at Central Bus Stand), a driver in the
 * crew of operator one and a KYC file waiting for review.
 */
export async function createAssistantWorld(databaseName: string) {
  const context: AuthTestContext = await createAuthTestApp({
    MONGODB_URI: `mongodb://localhost:27017/${databaseName}?directConnection=true`,
  });
  const operatorOne = new Types.ObjectId();
  const operatorTwo = new Types.ObjectId();
  const tomorrowCode = `TRP-${randomInt(100_000, 999_999)}`;
  const todayCode = `TRP-${randomInt(100_000, 999_999)}`;
  const tomorrow = travelDateIn(1);

  const api = () => client(context);
  const as = (who: { tokens: Tokens }) => bearer(who.tokens);
  const chat = (who: Who, content: string, extra: Record<string, unknown> = {}) =>
    api()
      .post(`${API}/assistant/chat`)
      .set(...as(who))
      .send({ messages: [{ role: 'user', content }], ...extra });
  const ask = async (who: Who, content: string, extra: Record<string, unknown> = {}) =>
    dataOf<ChatBody>(await chat(who, content, extra).expect(200));
  const confirm = (who: Who, id: string) =>
    api()
      .post(`${API}/assistant/actions/${id}/confirm`)
      .set(...as(who));
  const db = (name: string) => context.connection.collection(name);
  const setting = (body: object) =>
    api()
      .put(`${API}/settings/integrations/assistant`)
      .set(...as(superAdmin))
      .send(body);
  const audit = async () =>
    dataOf<Array<{ action: string; entityId: string }>>(
      await api()
        .get(`${API}/audit-logs?pageSize=50`)
        .set(...as(superAdmin))
        .expect(200),
    );

  /** Holds, books and pays (development gateway) seats of the trip of tomorrow. */
  async function bookAndPay(
    who: Who,
    seatIds: string[],
  ): Promise<{ bookingId: string; pnr: string }> {
    const trip = await db('trips').findOne({ _id: tomorrowTrip });
    const points = (list: unknown, name: string) =>
      (list as Array<{ pointId: Types.ObjectId; name: string }>)
        .find((p) => p.name === name)!
        .pointId.toHexString();
    const hold = dataOf<{ lockId: string }>(
      await api()
        .post(`${API}/trips/${tomorrowTrip.toHexString()}/seat-locks`)
        .set(...as(who))
        .send({
          seatIds,
          boardingPointId: points(trip?.boardingPoints, 'Central Bus Stand'),
          droppingPointId: points(trip?.droppingPoints, 'Town Hall'),
        })
        .expect(201),
    );
    const booking = dataOf<{ bookingId: string; pnr: string }>(
      await api()
        .post(`${API}/bookings`)
        .set(...as(who))
        .send({
          lockId: hold.lockId,
          passengers: seatIds.map((seatId, i) => ({
            seatId,
            name: `Anna Traveller ${i + 1}`,
            age: 30,
            gender: 'FEMALE',
          })),
          contact: { mobile: '9876543210', email: 'anna.traveller@example.com' },
        })
        .expect(201),
    );
    const order = dataOf<{ paymentId: string }>(
      await api()
        .post(`${API}/payments/orders`)
        .set(...as(who))
        .send({ bookingId: booking.bookingId })
        .expect(201),
    );
    await api()
      .post(`${API}/payments/${order.paymentId}/dev-complete`)
      .set(...as(who))
      .send({ outcome: 'success' })
      .expect(200);
    return booking;
  }

  const superAdmin: Who = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
  const accounts: Who = await seedAndSignIn(context, { roleKeys: ['ACCOUNTS'] });
  const anna: Who = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'], userType: 'CUSTOMER' });
  const ben: Who = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'], userType: 'CUSTOMER' });

  const hyderabad = await seedCity(context, 'Hyderabad', { state: 'Telangana' });
  const bengaluru = await seedCity(context, 'Bengaluru');
  await db('operators').insertOne({
    _id: operatorOne,
    companyName: 'Assistant Lines One',
    status: 'ACTIVE',
  });
  await db('operators').insertOne({
    _id: operatorTwo,
    companyName: 'Assistant Lines Two',
    status: 'ACTIVE',
  });
  const opOne: Who = await seedAndSignIn(context, {
    roleKeys: ['OPERATOR_MANAGER'],
    operatorId: operatorOne,
  });
  const opTwo: Who = await seedAndSignIn(context, {
    roleKeys: ['OPERATOR_MANAGER'],
    operatorId: operatorTwo,
  });
  const driver: Who = await seedAndSignIn(context, {
    roleKeys: ['DRIVER'],
    userType: 'DRIVER',
    operatorId: operatorOne,
  });
  const otherDriver: Who = await seedAndSignIn(context, {
    roleKeys: ['DRIVER'],
    userType: 'DRIVER',
    operatorId: operatorOne,
  });

  // Tomorrow 21:30, on sale, no driver: customers book it, operators see it
  const tomorrowTrip = await seedTrip(context, {
    operatorId: operatorOne,
    originCityId: hyderabad,
    destinationCityId: bengaluru,
    travelDate: tomorrow,
    departure: '21:30',
    durationMinutes: 600,
    farePaise: 100_000,
    seats: { total: 8, available: 8 },
  });
  await db('trips').updateOne(
    { _id: tomorrowTrip },
    { $set: { tripCode: tomorrowCode, route: 'Hyderabad to Bengaluru' } },
  );
  await db('seat_inventory').insertMany(
    Array.from({ length: 8 }, (_, index) => ({
      tripId: tomorrowTrip,
      operatorId: operatorOne,
      seatNumber: String(index + 1),
      deck: 'LOWER',
      seatType: 'SEATER',
      status: 'AVAILABLE',
      pricePaise: 100_000,
    })),
  );
  // Refund slabs: 12 h or more before departure 75%, else nothing. The booked trip leaves tomorrow at
  // 21:30 India time, which is 21.5 to 45.5 hours away whatever the time of day the tests run; a 24 h
  // slab made them fail between 21:30 and midnight India time (0% instead of 75%)
  await db('refund_slabs').insertMany([
    { hoursBefore: 12, refundPct: 75, deletedAt: null },
    { hoursBefore: 0, refundPct: 0, deletedAt: null },
  ]);

  // Today, boarding now, driven by `driver`, two passengers at Central Bus Stand
  const departAt = new Date(Date.now() + 20 * 60_000);
  const todayTrip = await seedTrip(context, {
    operatorId: operatorOne,
    originCityId: hyderabad,
    destinationCityId: bengaluru,
    travelDate: travelDateIn(0),
    departure: '00:00',
    departureAt: departAt,
    durationMinutes: 600,
    farePaise: 100_000,
    status: 'BOARDING',
    seats: { total: 8, available: 6 },
  });
  await db('trips').updateOne(
    { _id: todayTrip },
    {
      $set: {
        tripCode: todayCode,
        route: 'Hyderabad to Bengaluru',
        driverId: new Types.ObjectId(driver.id),
        driverName: 'Test Driver',
      },
    },
  );
  const stored = await db('trips').findOne({ _id: todayTrip });
  const central = (stored?.boardingPoints as Array<{ pointId: Types.ObjectId; name: string }>).find(
    (p) => p.name === 'Central Bus Stand',
  )!;
  const centralPointId = central.pointId.toHexString();
  await db('bookings').insertOne({
    tripId: todayTrip,
    operatorId: operatorOne,
    customerId: new Types.ObjectId(ben.id),
    pnr: `ABR${String(randomInt(1_000_000, 9_999_999))}`,
    status: 'CONFIRMED',
    departureAt: departAt,
    boardingPointId: centralPointId,
    passengers: [
      {
        seatId: '5',
        name: 'Meera Sharma',
        age: 41,
        gender: 'FEMALE',
        farePaise: 100_000,
        status: 'ACTIVE',
      },
      {
        seatId: '6',
        name: 'Arjun Rao',
        age: 44,
        gender: 'MALE',
        farePaise: 100_000,
        status: 'ACTIVE',
      },
    ],
    contact: { mobile: '+919000011111', email: 'meera@example.com' },
    amountPaise: 210_000,
    baseFarePaise: 200_000,
    currency: 'INR',
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  // A driver of operator one, for the "assign a driver" proposal
  await db('operator_crew').insertOne({
    operatorId: operatorOne,
    name: 'Ravi Kumar',
    role: 'DRIVER',
    phone: '+919000022222',
    status: 'ACTIVE',
    isDeleted: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  // One company KYC file waiting for review
  await db('onboarding_submissions').insertOne({
    operatorId: operatorTwo,
    subjectType: 'OPERATOR',
    status: 'PENDING',
    documents: [],
    history: [],
    submitCount: 1,
    submittedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const booked = await bookAndPay(anna, ['1', '2']);

  return {
    context,
    superAdmin,
    accounts,
    anna,
    ben,
    opOne,
    opTwo,
    driver,
    otherDriver,
    operatorOne,
    operatorTwo,
    tomorrowTrip,
    todayTrip,
    tomorrowCode,
    todayCode,
    tomorrow,
    centralPointId,
    pnr: booked.pnr,
    bookingId: booked.bookingId,
    api,
    as,
    chat,
    ask,
    confirm,
    db,
    setting,
    audit,
  };
}

export type AssistantWorld = Awaited<ReturnType<typeof createAssistantWorld>>;
