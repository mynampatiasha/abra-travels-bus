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
import { CommissionService } from '../../commissions/commission_admin_manage.service';
import { seedAndSignIn } from '../../rbac/tests/rbac-e2e.harness';
import { newPnr, type BookingView } from '../bookings_customer.service';

const API = '/api/v1';
interface Caller { tokens: Tokens }
interface Hold { lockId: string; seatIds: string[] }

describe('Booking held seats e2e (abra_supply_test)', () => {
  let context: AuthTestContext;
  let tripId: Types.ObjectId;
  let anna: Caller;
  let ben: Caller;
  const operatorId = new Types.ObjectId();

  const auth = (caller: Caller) => bearer(caller.tokens);
  const seats = () => context.connection.collection('seat_inventory');
  const trips = () => context.connection.collection('trips');

  const passenger = (seatId: string, name = 'Asha Rao') => ({ seatId, name, age: 31, gender: 'FEMALE' });
  const contact = { mobile: '9876543210', email: 'asha@example.com' };

  const hold = async (caller: Caller, seatIds: string[]): Promise<Hold> =>
    dataOf<Hold>(
      await client(context).post(`${API}/trips/${tripId.toHexString()}/seat-locks`).set(...auth(caller)).send({ seatIds }).expect(201),
    );
  const book = (caller: Caller, body: Record<string, unknown>) =>
    client(context).post(`${API}/bookings`).set(...auth(caller)).send(body);

  beforeAll(async () => {
    context = await createAuthTestApp({ MONGODB_URI: 'mongodb://localhost:27017/abra_supply_test?directConnection=true' });
    anna = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });
    ben = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });
    tripId = new Types.ObjectId();
    await trips().insertOne({
      _id: tripId,
      operatorId,
      status: 'SCHEDULED',
      departureAt: new Date(Date.now() + 3 * 86_400_000),
      bus: { berthType: 'SEATER' },
      boardingPoints: [],
      droppingPoints: [],
      seatCounts: { total: 14, available: 14, locked: 0, booked: 0, blocked: 0 },
    });
    await seats().insertMany(
      Array.from({ length: 14 }, (_, index) => ({
        tripId,
        operatorId,
        seatNumber: String(index + 1),
        deck: 'LOWER',
        seatType: 'SEATER',
        status: 'AVAILABLE',
        pricePaise: 85_000 + (index === 1 ? 5_000 : 0),
      })),
    );
  }, 180_000);

  afterAll(async () => {
    await seats().deleteMany({ tripId });
    await trips().deleteMany({ _id: tripId });
    await context.connection.collection('seat_lock_groups').deleteMany({ tripId });
    await context.connection.collection('bookings').deleteMany({ tripId });
    await context.connection.collection('refund_slabs').deleteMany({ testSuite: 'bookings' });
    await context.close();
  }, 60_000);

  it('books the held seats and reads the price from the seats, not from the app', async () => {
    const h = await hold(anna, ['1', '2']);
    const res = await book(anna, {
      lockId: h.lockId,
      passengers: [passenger('1'), passenger('2', 'Ravi Rao')],
      contact,
      expectedAmountPaise: 188_650,
    }).expect(201);
    const booking = dataOf<BookingView>(res);
    expect(booking.status).toBe('PAYMENT_PENDING');
    expect(booking.baseFarePaise).toBe(175_000);
    // 175,000 + 5% GST (8,750) + the Rs 49 fee
    expect(booking.gstPaise).toBe(8_750);
    expect(booking.convenienceFeePaise).toBe(4_900);
    expect(booking.amountPaise).toBe(188_650);
    expect(booking.seatIds.sort()).toEqual(['1', '2']);
    expect(booking.pnr).toMatch(/^ABR[A-Z2-9]{7}$/);

    const read = dataOf<BookingView>(await client(context).get(`${API}/bookings/${booking.bookingId}`).set(...auth(anna)).expect(200));
    expect(read.pnr).toBe(booking.pnr);
    await client(context).get(`${API}/bookings/${booking.bookingId}`).set(...auth(ben)).expect(404);
  });

  it('adds the commission of the default rule to every seat, in the seat map and in the booking', async () => {
    const defaults = context.connection.collection('commission_default');
    const before = await defaults.find().toArray();
    await defaults.deleteMany({});
    await defaults.insertOne({ mode: 'PERCENT', value: 1000, updatedBy: new Types.ObjectId() });
    try {
      // The rate is kept for 30 seconds; the rule just saved is read at once
      (context.app.get(CommissionService) as unknown as { rateCache: Map<string, unknown> }).rateCache.clear();
      const mapRes = await client(context).get(`${API}/trips/${tripId.toHexString()}/seats`).expect(200);
      const seven = dataOf<{ seats: Array<{ id: string; farePaise: number }> }>(mapRes).seats.find((seat) => seat.id === '7');
      // Rs 850 fare + 10% commission
      expect(seven?.farePaise).toBe(93_500);
      const h = await hold(anna, ['7', '8']);
      const res = await book(anna, {
        lockId: h.lockId,
        passengers: [passenger('7'), passenger('8', 'Ravi Rao')],
        contact,
        expectedAmountPaise: 201_250,
      }).expect(201);
      const booking = dataOf<BookingView>(res);
      // 2 x 93,500 + 5% GST (9,350) + the Rs 49 fee
      expect(booking.baseFarePaise).toBe(187_000);
      expect(booking.amountPaise).toBe(201_250);
      const stored = await context.connection.collection('bookings').findOne({ _id: new Types.ObjectId(booking.bookingId) });
      expect(stored?.commissionPaise).toBe(17_000);
      expect(stored?.commissionRule).toMatchObject({ ruleId: 'Default', mode: 'PERCENT', value: 1000 });
    } finally {
      await defaults.deleteMany({});
      if (before.length > 0) await defaults.insertMany(before);
      (context.app.get(CommissionService) as unknown as { rateCache: Map<string, unknown> }).rateCache.clear();
    }
  }, 120_000);

  it('charges the GST and the fee saved in Payout and fees, and tells the app the same numbers', async () => {
    const settings = context.connection.collection('payout_settings');
    const before = await settings.find().toArray();
    await settings.deleteMany({});
    try {
      const standard = dataOf<{ gstPercent: number; convenienceFeePaise: number }>(
        await client(context).get(`${API}/bookings/pricing`).set(...auth(anna)).expect(200),
      );
      expect(standard).toEqual({ gstPercent: 5, convenienceFeePaise: 4_900 });

      await settings.insertOne({ gstPct: 12, convenienceFee: 2_000 });
      const saved = dataOf<{ gstPercent: number; convenienceFeePaise: number }>(
        await client(context).get(`${API}/bookings/pricing`).set(...auth(anna)).expect(200),
      );
      expect(saved).toEqual({ gstPercent: 12, convenienceFeePaise: 2_000 });

      const h = await hold(anna, ['9']);
      // 85,000 + 12% GST (10,200) + the Rs 20 fee
      const booking = dataOf<BookingView>(
        await book(anna, { lockId: h.lockId, passengers: [passenger('9')], contact, expectedAmountPaise: 97_200 }).expect(201),
      );
      expect(booking.gstPaise).toBe(10_200);
      expect(booking.convenienceFeePaise).toBe(2_000);
      expect(booking.amountPaise).toBe(97_200);
    } finally {
      await settings.deleteMany({});
      if (before.length > 0) await settings.insertMany(before);
    }
  }, 120_000);

  it('gives the same booking when the same hold is booked twice', async () => {
    const h = await hold(anna, ['3']);
    const body = { lockId: h.lockId, passengers: [passenger('3')], contact };
    const first = dataOf<BookingView>(await book(anna, body).expect(201));
    const again = dataOf<BookingView>(await book(anna, body).expect(201));
    expect(again.bookingId).toBe(first.bookingId);
    expect(await context.connection.collection('bookings').countDocuments({ lockId: h.lockId })).toBe(1);
  });

  it('refuses a price the customer did not see', async () => {
    const h = await hold(anna, ['4']);
    const res = await book(anna, { lockId: h.lockId, passengers: [passenger('4')], contact, expectedAmountPaise: 1 }).expect(422);
    expect(errorCodeOf(res)).toBe('PAYMENT_AMOUNT_MISMATCH');
  });

  it('wants exactly one passenger for each held seat', async () => {
    const h = await hold(anna, ['5', '6']);
    await book(anna, { lockId: h.lockId, passengers: [passenger('5')], contact }).expect(400);
    await book(anna, { lockId: h.lockId, passengers: [passenger('5'), passenger('9')], contact }).expect(400);
    await book(anna, { lockId: h.lockId, passengers: [passenger('5'), passenger('5')], contact }).expect(400);
  });

  it('checks the passenger and contact details', async () => {
    const h = await hold(anna, ['7']);
    await book(anna, { lockId: h.lockId, passengers: [{ ...passenger('7'), age: 0 }], contact }).expect(400);
    await book(anna, { lockId: h.lockId, passengers: [{ ...passenger('7'), gender: 'X' }], contact }).expect(400);
    await book(anna, { lockId: h.lockId, passengers: [passenger('7')], contact: { ...contact, mobile: '12345' } }).expect(400);
    await book(anna, { lockId: h.lockId, passengers: [passenger('7')], contact: { ...contact, email: 'nope' } }).expect(400);
    await book(anna, { lockId: h.lockId, passengers: [passenger('7')], contact, gst: { gstin: 'bad', company: 'Rao Co' } }).expect(400);
    await book(anna, {
      lockId: h.lockId,
      passengers: [passenger('7')],
      contact,
      gst: { gstin: '36ABCDE1234F1Z5', company: 'Rao Co' },
    }).expect(201);
  });

  it('is only for the customer who holds the seats', async () => {
    const h = await hold(anna, ['8']);
    await book(ben, { lockId: h.lockId, passengers: [passenger('8')], contact }).expect(404);
    await book(ben, { lockId: 'no-such-hold', passengers: [passenger('8')], contact }).expect(404);
    await client(context).post(`${API}/bookings`).send({ lockId: h.lockId, passengers: [passenger('8')], contact }).expect(401);
    const admin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    await book(admin, { lockId: h.lockId, passengers: [passenger('8')], contact }).expect(403);
  });

  it('refuses a hold that has run out', async () => {
    const h = await hold(anna, ['9']);
    const past = new Date(Date.now() - 1000);
    await context.connection.collection('seat_lock_groups').updateOne({ lockId: h.lockId }, { $set: { expiresAt: past } });
    const res = await book(anna, { lockId: h.lockId, passengers: [passenger('9')], contact }).expect(409);
    expect(errorCodeOf(res)).toBe('SEAT_LOCK_EXPIRED');
  });


  describe('the policy and my bookings', () => {
    const slabs = () => context.connection.collection('refund_slabs');

    it('shows the refund windows from the admin slabs, biggest first', async () => {
      await slabs().deleteMany({});
      await slabs().insertMany([
        { hoursBefore: 24, refundPct: 90, deletedAt: null, testSuite: 'bookings' },
        { hoursBefore: 12, refundPct: 50, deletedAt: null, testSuite: 'bookings' },
        { hoursBefore: 0, refundPct: 0, deletedAt: null, testSuite: 'bookings' },
        { hoursBefore: 48, refundPct: 100, deletedAt: new Date(), testSuite: 'bookings' },
      ]);
      const res = await client(context).get(`${API}/trips/${tripId.toHexString()}/policy`).expect(200);
      expect(dataOf<unknown[]>(res)).toEqual([
        { fromHoursBefore: null, toHoursBefore: 24, refundPercent: 90 },
        { fromHoursBefore: 24, toHoursBefore: 12, refundPercent: 50 },
        { fromHoursBefore: 12, toHoursBefore: 0, refundPercent: 0 },
      ]);
    });

    it('keeps the policy the customer booked under, and a state for each seat', async () => {
      const h = await hold(anna, ['11']);
      const booking = dataOf<BookingView>(
        await book(anna, { lockId: h.lockId, passengers: [passenger('11')], contact }).expect(201),
      );
      await slabs().updateMany({ hoursBefore: 24 }, { $set: { refundPct: 10 } });
      const row = await context.connection.collection('bookings').findOne({ _id: new Types.ObjectId(booking.bookingId) });
      expect(row?.cancellationPolicy).toEqual([
        { hoursBefore: 24, refundPct: 90 },
        { hoursBefore: 12, refundPct: 50 },
        { hoursBefore: 0, refundPct: 0 },
      ]);
      expect((row?.passengers as Array<{ status: string }>)[0]?.status).toBe('ACTIVE');
      expect(row?.departureAt).toBeInstanceOf(Date);
    });

    it('lists upcoming, completed and cancelled trips apart, and only my own', async () => {
      const bookings = context.connection.collection('bookings');
      const h1 = await hold(ben, ['12']);
      const upcoming = dataOf<BookingView>(await book(ben, { lockId: h1.lockId, passengers: [passenger('12')], contact }).expect(201));
      const h2 = await hold(ben, ['13']);
      const done = dataOf<BookingView>(await book(ben, { lockId: h2.lockId, passengers: [passenger('13')], contact }).expect(201));
      const h3 = await hold(ben, ['14']);
      const cancelled = dataOf<BookingView>(await book(ben, { lockId: h3.lockId, passengers: [passenger('14')], contact }).expect(201));
      const id = (b: BookingView) => new Types.ObjectId(b.bookingId);
      await bookings.updateOne({ _id: id(upcoming) }, { $set: { status: 'CONFIRMED' } });
      // The finished journey is on a trip of its own that has really arrived
      const arrivedTripId = new Types.ObjectId();
      const yesterday = new Date(Date.now() - 86_400_000);
      await trips().insertOne({ _id: arrivedTripId, operatorId, status: 'ARRIVED', departureAt: yesterday });
      await bookings.updateOne({ _id: id(done) }, { $set: { status: 'CONFIRMED', tripId: arrivedTripId, departureAt: yesterday } });
      await bookings.updateOne({ _id: id(cancelled) }, { $set: { status: 'CANCELLED' } });

      const get = async (bucket?: string, caller: Caller = ben) =>
        dataOf<{ items: Array<{ bookingId: string; seatIds: string[]; operatorName: string }>; total: number }>(
          await client(context)
            .get(`${API}/bookings${bucket ? `?bucket=${bucket}` : ''}`)
            .set(...auth(caller))
            .expect(200),
        );
      expect((await get()).items.map((i) => i.bookingId)).toEqual([upcoming.bookingId]);
      expect((await get('completed')).items.map((i) => i.bookingId)).toEqual([done.bookingId]);
      expect((await get('cancelled')).items.map((i) => i.bookingId)).toEqual([cancelled.bookingId]);
      expect((await get('upcoming')).items[0]?.seatIds).toEqual(['12']);
      // A bus on the road is still the current trip, although its departure time has passed
      await trips().updateOne(
        { _id: arrivedTripId },
        { $set: { status: 'IN_TRANSIT', arrivalAt: new Date(Date.now() - 3_600_000) } },
      );
      expect((await get()).items.map((i) => i.bookingId).sort()).toEqual([done.bookingId, upcoming.bookingId].sort());
      expect((await get('completed')).items).toEqual([]);
      await trips().deleteMany({ _id: arrivedTripId });
      // Not someone else's, and a booking still waiting for payment is no trip yet
      expect((await get('upcoming', anna)).items.find((i) => i.bookingId === upcoming.bookingId)).toBeUndefined();
      await client(context).get(`${API}/bookings?bucket=nonsense`).set(...auth(ben)).expect(400);
      await client(context).get(`${API}/bookings`).expect(401);
    });
  });

  it('makes booking references that are easy to read out', () => {
    const seen = new Set(Array.from({ length: 200 }, () => newPnr()));
    expect(seen.size).toBe(200);
    for (const pnr of seen) expect(pnr).toMatch(/^ABR[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{7}$/);
  });
});
