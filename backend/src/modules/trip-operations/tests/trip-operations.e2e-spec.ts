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
import { buildQr } from '../../tickets/tickets_customer.service';

const API = '/api/v1';
interface Caller {
  id: string;
  tokens: Tokens;
}

describe('Phase 5 Safety & Operations e2e (abra_phase5_test)', () => {
  let context: AuthTestContext;
  let tripId: Types.ObjectId;
  let bookingId: Types.ObjectId;
  let driver: Caller;
  let customer: Caller;
  let admin: Caller;
  const operatorId = new Types.ObjectId();
  const driverUserId = new Types.ObjectId();
  const hyd = new Types.ObjectId();
  const blr = new Types.ObjectId();
  const boardingId = new Types.ObjectId();
  const droppingId = new Types.ObjectId();
  const testPnr = 'ABRA555001';

  const auth = (caller: Caller) => bearer(caller.tokens);

  beforeAll(async () => {
    context = await createAuthTestApp({
      MONGODB_URI: 'mongodb://localhost:27017/abra_phase5_test?directConnection=true',
    });

    customer = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });
    admin = await seedAndSignIn(context, { roleKeys: ['ADMIN'] });
    driver = await seedAndSignIn(context, {
      roleKeys: ['DRIVER'],
      userType: 'DRIVER',
      operatorId,
    });

    const now = new Date();
    const departureAt = new Date(Date.now() + 86_400_000);
    const arrivalAt = new Date(departureAt.getTime() + 8 * 3_600_000);
    tripId = new Types.ObjectId();
    bookingId = new Types.ObjectId();

    // Seed operator
    await context.connection.collection('operators').insertOne({
      _id: operatorId,
      companyName: 'Phase 5 Express',
      displayName: 'Phase 5 Express',
      status: 'ACTIVE',
      contact: { supportPhone: '9000022222' },
    });

    // Seed cities
    await context.connection.collection('cities').insertMany([
      { _id: hyd, name: 'Hyderabad', slug: `hyd-${tripId.toHexString()}`, countryCode: 'IN', isActive: true, createdAt: now, updatedAt: now },
      { _id: blr, name: 'Bengaluru', slug: `blr-${tripId.toHexString()}`, countryCode: 'IN', isActive: true, createdAt: now, updatedAt: now },
    ]);

    // Seed trip assigned to driver
    const driverId = new Types.ObjectId(driver.id);
    await context.connection.collection('trips').insertOne({
      _id: tripId,
      operatorId,
      driverId,
      status: 'SCHEDULED',
      travelDate: departureAt.toISOString().slice(0, 10),
      timezone: 'Asia/Kolkata',
      departureAt,
      arrivalAt,
      route: 'Hyderabad to Bengaluru',
      bus: { registrationNumber: 'TS 09 AB 1234', busTypeName: 'AC Sleeper' },
      boardingPoints: [{ pointId: boardingId, cityId: hyd, name: 'Ameerpet', address: 'Metro', time: departureAt }],
      droppingPoints: [{ pointId: droppingId, cityId: blr, name: 'Majestic', address: 'Bus Station', time: arrivalAt }],
      seatCounts: { total: 30, available: 29, locked: 0, booked: 1, blocked: 0 },
    });

    // Seed confirmed booking
    await context.connection.collection('bookings').insertOne({
      _id: bookingId,
      pnr: testPnr,
      tripId,
      operatorId,
      customerId: new Types.ObjectId(customer.id),
      status: 'CONFIRMED',
      passengers: [
        { seatId: '1A', name: 'Asha Passenger', age: 28, gender: 'FEMALE' },
        { seatId: '1B', name: 'Ravi Passenger', age: 30, gender: 'MALE' },
      ],
      contact: { mobile: '9876543210', email: 'asha@example.com' },
      createdAt: now,
      updatedAt: now,
    });
  }, 180_000);

  afterAll(async () => {
    await context.connection.collection('check_in_records').deleteMany({ tripId });
    await context.connection.collection('live_tracking').deleteMany({ tripId });
    await context.connection.collection('live_tracking_breadcrumbs').deleteMany({ tripId });
    await context.connection.collection('trip_shares').deleteMany({ tripId });
    await context.connection.collection('sos_alerts').deleteMany({ operatorId });
    await context.connection.collection('bookings').deleteMany({ tripId });
    await context.connection.collection('trips').deleteMany({ _id: tripId });
    await context.connection.collection('operators').deleteMany({ _id: operatorId });
    await context.connection.collection('cities').deleteMany({ _id: { $in: [hyd, blr] } });
    await context.close();
  }, 60_000);

  it('1. Driver lists assigned trips and gets manifest', async () => {
    const listRes = await client(context)
      .get(`${API}/driver/trips`)
      .set(...auth(driver))
      .expect(200);

    const trips = dataOf<any[]>(listRes);
    expect(trips.some((t) => t.tripId === tripId.toHexString())).toBe(true);

    const manifestRes = await client(context)
      .get(`${API}/driver/trips/${tripId.toHexString()}/manifest`)
      .set(...auth(driver))
      .expect(200);

    const manifest = dataOf<any[]>(manifestRes);
    expect(manifest.length).toBe(2);
    expect(manifest[0].name).toBe('Asha Passenger');
  });

  it('2. Driver boards trip and verifies state change', async () => {
    const boardRes = await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/board`)
      .set(...auth(driver))
      .expect(200);

    const trip = dataOf<any>(boardRes);
    expect(trip.status).toBe('BOARDING');
  });

  it('3. Check-in: valid ticket QR succeeds, forged QR rejected', async () => {
    const secret = process.env.OTP_HASH_SECRET ?? 'dev-otp-secret-key-32-chars-long!';
    const validQr = buildQr(secret, bookingId.toHexString(), testPnr);

    // Valid check-in for seat 1A
    const okRes = await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/check-in`)
      .set(...auth(driver))
      .send({ qrData: validQr, seatId: '1A' })
      .expect(200);

    const checkIn = dataOf<any>(okRes);
    expect(checkIn.passengerName).toBe('Asha Passenger');
    expect(checkIn.seatId).toBe('1A');

    // Forged QR
    await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/check-in`)
      .set(...auth(driver))
      .send({ qrData: 'ABR1.invalid.forged.sig', seatId: '1B' })
      .expect(400);
  });

  it('4. Driver starts trip (C14 hook allows start)', async () => {
    const startRes = await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/start`)
      .set(...auth(driver))
      .expect(200);

    const trip = dataOf<any>(startRes);
    expect(trip.status).toBe('IN_TRANSIT');
  });

  it('5. Driver reports delay with reason', async () => {
    const delayRes = await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/delay`)
      .set(...auth(driver))
      .send({ delayMinutes: 20, reason: 'Highway roadblock' })
      .expect(200);

    const trip = dataOf<any>(delayRes);
    expect(trip.status).toBe('DELAYED');
    expect(trip.delayMinutes).toBe(20);
    expect(trip.delayReason).toBe('Highway roadblock');
  });

  it('6. Live tracking: driver records location, public tracks by PNR', async () => {
    await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/location`)
      .set(...auth(driver))
      .send({
        latitude: 17.385,
        longitude: 78.486,
        speed: 55,
        heading: 180,
      })
      .expect(200);

    const publicRes = await client(context)
      .get(`${API}/public/tracking/${testPnr}`)
      .expect(200);

    const tracking = dataOf<any>(publicRes);
    expect(tracking.found).toBe(true);
    expect(tracking.latitude).toBe(17.385);
    expect(tracking.speed).toBe(55);
    expect(tracking.driverPhone).toBeUndefined(); // Anonymized
  });

  it('7. Women Safety / SOS: customer raises SOS, admin acks and resolves', async () => {
    const sosRes = await client(context)
      .post(`${API}/customer/sos`)
      .set(...auth(customer))
      .send({
        tripId: tripId.toHexString(),
        bookingId: bookingId.toHexString(),
        latitude: 17.385,
        longitude: 78.486,
        reason: 'Uncomfortable behavior nearby',
      })
      .expect(201);

    const alert = dataOf<any>(sosRes);
    expect(alert.status).toBe('TRIGGERED');
    expect(alert.alertNumber).toMatch(/^SOS-/);

    // Admin lists SOS alerts
    const listAlerts = await client(context)
      .get(`${API}/admin/sos`)
      .set(...auth(admin))
      .expect(200);

    const alerts = dataOf<any[]>(listAlerts);
    expect(alerts.some((a) => a.alertNumber === alert.alertNumber)).toBe(true);

    // Admin acknowledges
    const ackRes = await client(context)
      .post(`${API}/admin/sos/${alert.alertId}/ack`)
      .set(...auth(admin))
      .expect(200);

    const ackAlert = dataOf<any>(ackRes);
    expect(ackAlert.status).toBe('ACKNOWLEDGED');

    // Admin resolves
    const resolveRes = await client(context)
      .post(`${API}/admin/sos/${alert.alertId}/resolve`)
      .set(...auth(admin))
      .send({ reason: 'Escorted to safety, situation resolved' })
      .expect(200);

    const resolvedAlert = dataOf<any>(resolveRes);
    expect(resolvedAlert.status).toBe('RESOLVED');
  });

  it('8. Trip sharing: customer creates share, public view displays live status', async () => {
    const shareRes = await client(context)
      .post(`${API}/customer/share`)
      .set(...auth(customer))
      .send({
        tripId: tripId.toHexString(),
        bookingId: bookingId.toHexString(),
        sharedWithName: 'Mother',
        sharedWithPhone: '9876543210',
      })
      .expect(201);

    const share = dataOf<any>(shareRes);
    expect(share.token).toBeDefined();

    const viewRes = await client(context)
      .get(`${API}/public/share/${share.token}`)
      .expect(200);

    const view = dataOf<any>(viewRes);
    expect(view.active).toBe(true);
    expect(view.latitude).toBe(17.385);
  });

  it('9. Ending trip (C12, C13): status ARRIVED, booking COMPLETED, un-checked marked NO_SHOW', async () => {
    const endRes = await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/end`)
      .set(...auth(driver))
      .expect(200);

    const trip = dataOf<any>(endRes);
    expect(trip.status).toBe('ARRIVED');
    expect(trip.arrivedAt).toBeDefined();

    // Verify booking completed
    const bookingDoc = await context.connection.collection('bookings').findOne({ _id: bookingId });
    expect(bookingDoc?.status).toBe('COMPLETED');

    // Verify seat 1B (which was not checked in) is NO_SHOW
    const noShow = await context.connection.collection('check_in_records').findOne({
      tripId,
      bookingId,
      seatId: '1B',
    });
    expect(noShow?.status).toBe('NO_SHOW');
  });
});
