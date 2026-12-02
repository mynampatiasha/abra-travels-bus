import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Types } from 'mongoose';
import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  type Tokens,
} from '../../authentication/tests/auth-e2e.harness';
import { seedAndSignIn } from '../../rbac/tests/rbac-e2e.harness';

const API = '/api/v1';
interface Caller {
  id: string;
  tokens: Tokens;
}

/**
 * One booking followed from the customer's seat choice to the end of that trip, through the HTTP
 * API only. The trip, bus papers and seats are seeded; everything after that is done by the people
 * who would do it. Payment, messages and maps use the development providers.
 */
describe('Full trip journey (abra_journey_test)', () => {
  let context: AuthTestContext;
  let storageRoot: string;
  let customer: Caller;
  let driver: Caller;
  let admin: Caller;
  let bookingId: string;
  let pnr: string;
  let qr: string;
  let shareToken: string;
  const operatorId = new Types.ObjectId();
  const tripId = new Types.ObjectId();
  const hyd = new Types.ObjectId();
  const blr = new Types.ObjectId();
  const boardingId = new Types.ObjectId();
  const droppingId = new Types.ObjectId();

  const auth = (caller: Caller) => bearer(caller.tokens);
  const db = (name: string) => context.connection.collection(name);
  const driverUrl = (path: string) => `${API}/driver/trips/${tripId.toHexString()}${path}`;
  const post = (who: Caller, url: string, body?: Record<string, unknown>) =>
    client(context)
      .post(url)
      .set(...auth(who))
      .send(body ?? {});
  const get = (who: Caller, url: string) =>
    client(context)
      .get(url)
      .set(...auth(who));
  const passengerView = async () =>
    dataOf<any>(await get(customer, `${API}/customer/bookings/${bookingId}/tracking`).expect(200));

  beforeAll(async () => {
    storageRoot = await mkdtemp(join(tmpdir(), 'abra-journey-'));
    process.env.STORAGE_LOCAL_ROOT = storageRoot;
    context = await createAuthTestApp({
      MONGODB_URI: 'mongodb://localhost:27017/abra_journey_test?directConnection=true',
    });
    customer = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });
    admin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    driver = await seedAndSignIn(context, { roleKeys: ['DRIVER'], userType: 'DRIVER', operatorId });

    const now = new Date();
    const departureAt = new Date(Date.now() + 86_400_000);
    const arrivalAt = new Date(departureAt.getTime() + 8 * 3_600_000);
    const validTill = new Date(Date.now() + 365 * 86_400_000);
    const busId = new Types.ObjectId();
    const crewId = new Types.ObjectId();
    const driverId = new Types.ObjectId(driver.id);

    await db('operators').insertOne({
      _id: operatorId,
      companyName: 'Journey Express',
      displayName: 'Journey Express',
      status: 'ACTIVE',
      contact: { supportPhone: '9000022222' },
    });
    await db('cities').insertMany([
      { _id: hyd, name: 'Hyderabad', slug: 'journey-hyd', countryCode: 'IN', isActive: true, createdAt: now, updatedAt: now },
      { _id: blr, name: 'Bengaluru', slug: 'journey-blr', countryCode: 'IN', isActive: true, createdAt: now, updatedAt: now },
    ]);
    await db('operator_crew').insertOne({ _id: crewId, userId: driverId, operatorId });
    await db('crew_documents').insertOne({ crewId, docType: 'DRIVING_LICENCE', validTill });
    await db('bus_documents').insertOne({ busId, docType: 'RC', validTill });
    await db('trips').insertOne({
      _id: tripId,
      operatorId,
      driverId,
      routeId: new Types.ObjectId(),
      busId,
      status: 'SCHEDULED',
      travelDate: departureAt.toISOString().slice(0, 10),
      timezone: 'Asia/Kolkata',
      departureAt,
      arrivalAt,
      departureMinuteOfDay: 600,
      durationMinutes: 480,
      originCityId: hyd,
      destinationCityId: blr,
      startingFarePaise: 85_000,
      currency: 'INR',
      route: 'Hyderabad to Bengaluru',
      bus: {
        name: 'Volvo 9600',
        registrationNumber: 'TS 09 AB 1234',
        busTypeKey: 'ac-seater',
        busTypeName: 'AC Seater',
        isAc: true,
        berthType: 'SEATER',
        amenities: [],
      },
      boardingPoints: [{ pointId: boardingId, cityId: hyd, name: 'Ameerpet', address: 'Metro', time: departureAt }],
      droppingPoints: [{ pointId: droppingId, cityId: blr, name: 'Majestic', address: 'Bus Station', time: arrivalAt }],
      seatCounts: { total: 10, available: 10, locked: 0, booked: 0, blocked: 0 },
    });
    await db('seat_inventory').insertMany(
      Array.from({ length: 10 }, (_, index) => ({
        tripId,
        operatorId,
        seatNumber: String(index + 1),
        deck: 'LOWER',
        seatType: 'SEATER',
        status: 'AVAILABLE',
        pricePaise: 85_000,
      })),
    );
  }, 600_000);

  afterAll(async () => {
    await context?.close();
    if (storageRoot) await rm(storageRoot, { recursive: true, force: true });
  }, 60_000);

  it('1. the customer holds two seats and books them', async () => {
    const hold = dataOf<{ lockId: string }>(
      await post(customer, `${API}/trips/${tripId.toHexString()}/seat-locks`, {
        seatIds: ['1', '2'],
        boardingPointId: boardingId.toHexString(),
        droppingPointId: droppingId.toHexString(),
      }).expect(201),
    );
    const booking = dataOf<any>(
      await post(customer, `${API}/bookings`, {
        lockId: hold.lockId,
        passengers: [
          { seatId: '1', name: 'Asha Passenger', age: 28, gender: 'FEMALE' },
          { seatId: '2', name: 'Ravi Passenger', age: 30, gender: 'MALE' },
        ],
        contact: { mobile: '9876543210', email: 'asha@example.com' },
      }).expect(201),
    );
    expect(booking.status).toBe('PAYMENT_PENDING');
    bookingId = booking.bookingId;
    pnr = booking.pnr;
  });

  it('2. the test payment confirms the booking and gives a ticket', async () => {
    const order = dataOf<any>(await post(customer, `${API}/payments/orders`, { bookingId }).expect(201));
    expect(order.gateway).toBe('development');
    const paid = dataOf<any>(
      await post(customer, `${API}/payments/${order.paymentId}/dev-complete`, { outcome: 'success' }).expect(200),
    );
    expect(paid.bookingStatus).toBe('CONFIRMED');
    const ticket = dataOf<any>(await get(customer, `${API}/bookings/${bookingId}/ticket`).expect(200));
    expect(ticket.pnr).toBe(pnr);
    qr = ticket.qrPayload;
  });

  it('3. the admin finds the booking, and the driver sees the trip and both passengers', async () => {
    const found = await get(admin, `${API}/admin/bookings?search=${pnr}`).expect(200);
    expect(JSON.stringify(found.body)).toContain(pnr);
    const trips = dataOf<any[]>(await get(driver, `${API}/driver/trips`).expect(200));
    expect(trips.some((t) => t.tripId === tripId.toHexString())).toBe(true);
    const manifest = dataOf<any[]>(await get(driver, driverUrl('/manifest')).expect(200));
    expect(manifest.map((p) => p.name).sort()).toEqual(['Asha Passenger', 'Ravi Passenger']);
  });

  it('4. boarding: the ticket QR from the booking checks the passenger in', async () => {
    await post(driver, driverUrl('/board')).expect(200);
    const checkIn = dataOf<any>(await post(driver, driverUrl('/check-in'), { qrData: qr, seatId: '1' }).expect(200));
    expect(checkIn.passengerName).toBe('Asha Passenger');
    expect(checkIn.passengersCheckedIn).toBe(1);
    expect((await db('check_in_records').findOne({ tripId, seatId: '1' }))?.checkInMethod).toBe('QR');
  });

  it('5. the driver completes "Before you start" and starts the trip', async () => {
    const list = dataOf<any>(await get(driver, driverUrl('/checklist')).expect(200));
    // One booking with two passengers and one checked in: the other must be reported
    expect(JSON.stringify(list)).toContain('1 passenger(s) not checked in. They become no-shows.');
    expect(JSON.stringify(list)).not.toContain('Everyone is checked in');
    const items = list.items
      .filter((i: any) => i.type !== 'auto')
      .map((i: any) => ({
        id: i.id,
        label: i.label,
        value: i.type === 'choice' ? i.opts.find((o: string) => o !== i.bad) : i.type === 'number' ? '1000' : 'Yes',
      }));
    await post(driver, driverUrl('/checklist'), { odometer: 1000, items }).expect(200);
    expect(dataOf<any>(await post(driver, driverUrl('/start')).expect(200)).status).toBe('IN_TRANSIT');
  });

  it('5b. a reported delay stays after "Resume", so nobody is told "On time"', async () => {
    await post(driver, driverUrl('/delay'), { delayMinutes: 20, reason: 'Traffic', proofNote: 'Jam at the toll' }).expect(200);
    expect((await passengerView()).delayMinutes).toBe(20);
    expect(dataOf<any>(await post(driver, driverUrl('/start')).expect(200)).status).toBe('IN_TRANSIT');
    expect((await passengerView()).delayMinutes).toBe(20);
  });

  it('6. as the driver moves, the passenger and the public page follow the bus', async () => {
    // The driver app's own route: batches of points, each with the time the phone recorded it
    const points = [
      [17.385, 78.486],
      [16.5, 78.1],
      [15.8, 77.9],
    ] as const;
    for (const [index, [latitude, longitude]] of points.entries()) {
      const sent = dataOf<any>(
        await post(driver, driverUrl('/locations'), {
          points: [
            {
              latitude,
              longitude,
              speed: 55,
              heading: 180,
              recordedAt: new Date(Date.now() - (points.length - 1 - index) * 8_000).toISOString(),
            },
          ],
        }).expect(200),
      );
      expect(sent).toMatchObject({ accepted: 1, tripActive: true });
      const view = await passengerView();
      expect(view.latitude).toBe(latitude);
      expect(view.longitude).toBe(longitude);
    }
    const open = dataOf<any>(await client(context).get(`${API}/public/tracking/${pnr}`).expect(200));
    expect(open.latitude).toBe(15.8);
    expect(open.driverPhone).toBeUndefined();
  });

  it('7. the customer shares the trip and the shared page shows the bus', async () => {
    const share = dataOf<any>(
      await post(customer, `${API}/customer/trip-shares`, {
        tripId: tripId.toHexString(),
        bookingId,
        sharedWithName: 'Mother',
        sharedWithPhone: '9876543210',
      }).expect(201),
    );
    shareToken = share.token;
    const view = dataOf<any>(await client(context).get(`${API}/public/share/${shareToken}`).expect(200));
    expect(view.active).toBe(true);
    expect(view.latitude).toBe(15.8);
    expect(view.delayMinutes).toBe(20);
  });

  it('8. SOS: raised, acknowledged, closed with an uploaded proof that downloads unchanged', async () => {
    const alert = dataOf<any>(
      await post(customer, `${API}/customer/sos`, {
        tripId: tripId.toHexString(),
        bookingId,
        latitude: 15.8,
        longitude: 77.9,
        reason: 'Need help on board',
      }).expect(201),
    );
    // This trip names its driver by user id: staff must still get a number to call
    const board = dataOf<any[]>(await get(admin, `${API}/admin/sos`).expect(200));
    const person = await db('users').findOne({ _id: new Types.ObjectId(driver.id) });
    const row = board.find((a) => a.alertNumber === alert.alertNumber);
    expect(row.driverPhone).toBe(person?.phone);
    expect(row.driverName).toBe(person?.name);
    await post(admin, `${API}/admin/sos/${alert.alertId}/ack`).expect(200);

    // The same two calls the admin screen makes: upload the file, then resolve with its id
    const note = Buffer.from('Called the passenger at 10:15, all safe.\n', 'utf8');
    const uploaded = dataOf<any>(
      await client(context)
        .post(`${API}/files/proofs`)
        .set(...auth(admin))
        .attach('file', note, { filename: 'call-log.txt' })
        .expect(201),
    );
    const resolved = dataOf<any>(
      await post(admin, `${API}/admin/sos/${alert.alertId}/resolve`, {
        reason: 'Passenger is safe (Reference: CALL-1)',
        proofFileIds: [uploaded.id],
      }).expect(200),
    );
    expect(resolved.status).toBe('RESOLVED');

    const file = await get(admin, `${API}/files/proofs/${uploaded.id}/content`).expect(200);
    expect(file.headers['content-disposition']).toMatch(/^attachment;/);
    expect(file.text).toBe(note.toString('utf8'));
    await get(driver, `${API}/files/proofs/${uploaded.id}/content`).expect(404);
  });

  it('9. the driver ends the trip: trip arrived, booking completed, absent seat is a no-show', async () => {
    expect(dataOf<any>(await post(driver, driverUrl('/end')).expect(200)).status).toBe('ARRIVED');
    const booking = await db('bookings').findOne({ _id: new Types.ObjectId(bookingId) });
    expect(booking?.status).toBe('COMPLETED');
    // The customer's trip page shows when the bus really arrived, not the timetable
    const mine = await get(customer, `${API}/customer/bookings/${bookingId}`).expect(200);
    const arrived = (await db('trips').findOne({ _id: tripId }))?.arrivedAt as Date;
    expect(JSON.stringify(mine.body)).toContain(`"arrivedAt":"${arrived.toISOString()}"`);
    const noShow = await db('check_in_records').findOne({ tripId, seatId: '2' });
    expect(noShow?.status).toBe('NO_SHOW');
  });

  it('10. after the end: no more locations are taken and the driver number is not shown', async () => {
    const late = await post(driver, driverUrl('/location'), { latitude: 12.97, longitude: 77.59, speed: 20, heading: 0 });
    expect(late.status).toBeGreaterThanOrEqual(400);
    const view = await passengerView();
    expect(view.latitude).not.toBe(12.97);
    expect(view.driverPhone).toBeUndefined();
    const shared = dataOf<any>(await client(context).get(`${API}/public/share/${shareToken}`).expect(200));
    expect(shared.latitude).not.toBe(12.97);
  });
});
