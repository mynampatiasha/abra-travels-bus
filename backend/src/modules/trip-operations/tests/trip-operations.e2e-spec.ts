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
  let otherTripId: Types.ObjectId;
  let bookingId: Types.ObjectId;
  let cancelledBookingId: Types.ObjectId;
  let driver: Caller;
  let otherDriver: Caller;
  let customer: Caller;
  let admin: Caller;
  let supportAdmin: Caller;
  let createdAlertId: string;
  const operatorId = new Types.ObjectId();
  const hyd = new Types.ObjectId();
  const blr = new Types.ObjectId();
  const boardingId = new Types.ObjectId();
  const droppingId = new Types.ObjectId();
  const testPnr = 'ABRA555001';
  const cancelledPnr = 'ABRACANC01';

  const auth = (caller: Caller) => bearer(caller.tokens);

  beforeAll(async () => {
    context = await createAuthTestApp({
      MONGODB_URI: 'mongodb://localhost:27017/abra_phase5_test?directConnection=true',
    });

    customer = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });
    admin = await seedAndSignIn(context, { roleKeys: ['ADMIN'] });
    supportAdmin = await seedAndSignIn(context, {
      roleKeys: ['SUPPORT'],
      userType: 'STAFF',
    });
    driver = await seedAndSignIn(context, {
      roleKeys: ['DRIVER'],
      userType: 'DRIVER',
      operatorId,
    });
    otherDriver = await seedAndSignIn(context, {
      roleKeys: ['DRIVER'],
      userType: 'DRIVER',
      operatorId,
    });

    const now = new Date();
    const departureAt = new Date(Date.now() + 86_400_000);
    const arrivalAt = new Date(departureAt.getTime() + 8 * 3_600_000);
    tripId = new Types.ObjectId();
    otherTripId = new Types.ObjectId();
    bookingId = new Types.ObjectId();
    cancelledBookingId = new Types.ObjectId();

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

    // Seed trips
    const driverId = new Types.ObjectId(driver.id);
    const otherDriverId = new Types.ObjectId(otherDriver.id);
    // Round 3 of Phase 9: "Before you start" now fails when the licence or bus papers have no date on file,
    // so the driver's trip gets a valid licence and valid bus papers
    const tripBusId = new Types.ObjectId();
    const crewId = new Types.ObjectId();
    const validTill = new Date(Date.now() + 365 * 86_400_000);
    await context.connection.collection('operator_crew').insertOne({ _id: crewId, userId: driverId, operatorId });
    await context.connection.collection('crew_documents').insertOne({ crewId, docType: 'DRIVING_LICENCE', validTill });
    await context.connection.collection('bus_documents').insertOne({ busId: tripBusId, docType: 'RC', validTill });
    await context.connection.collection('trips').insertMany([
      {
        _id: tripId,
        operatorId,
        driverId,
        routeId: new Types.ObjectId(),
        busId: tripBusId,
        status: 'SCHEDULED',
        travelDate: departureAt.toISOString().slice(0, 10),
        timezone: 'Asia/Kolkata',
        departureAt,
        arrivalAt,
        departureMinuteOfDay: 600,
        durationMinutes: 480,
        originCityId: hyd,
        destinationCityId: blr,
        startingFarePaise: 80000,
        currency: 'INR',
        route: 'Hyderabad to Bengaluru',
        bus: {
          name: 'Volvo 9600',
          registrationNumber: 'TS 09 AB 1234',
          busTypeKey: 'ac-sleeper',
          busTypeName: 'AC Sleeper',
          isAc: true,
          berthType: 'SLEEPER',
          amenities: [],
        },
        boardingPoints: [{ pointId: boardingId, cityId: hyd, name: 'Ameerpet', address: 'Metro', time: departureAt }],
        droppingPoints: [{ pointId: droppingId, cityId: blr, name: 'Majestic', address: 'Bus Station', time: arrivalAt }],
        seatCounts: { total: 30, available: 29, locked: 0, booked: 1, blocked: 0 },
      },
      {
        _id: otherTripId,
        operatorId,
        driverId: otherDriverId,
        routeId: new Types.ObjectId(),
        busId: new Types.ObjectId(),
        status: 'SCHEDULED',
        travelDate: departureAt.toISOString().slice(0, 10),
        timezone: 'Asia/Kolkata',
        departureAt,
        arrivalAt,
        departureMinuteOfDay: 600,
        durationMinutes: 480,
        originCityId: blr,
        destinationCityId: hyd,
        startingFarePaise: 80000,
        currency: 'INR',
        route: 'Bengaluru to Hyderabad',
        bus: {
          name: 'Scania Multi-Axle',
          registrationNumber: 'KA 01 CD 5678',
          busTypeKey: 'ac-seater',
          busTypeName: 'AC Seater',
          isAc: true,
          berthType: 'SEATER',
          amenities: [],
        },
        boardingPoints: [{ pointId: droppingId, cityId: blr, name: 'Majestic', address: 'Bus Station', time: departureAt }],
        droppingPoints: [{ pointId: boardingId, cityId: hyd, name: 'Ameerpet', address: 'Metro', time: arrivalAt }],
        seatCounts: { total: 30, available: 30, locked: 0, booked: 0, blocked: 0 },
      },
    ]);

    // Seed bookings
    await context.connection.collection('bookings').insertMany([
      {
        _id: bookingId,
        pnr: testPnr,
        lockId: new Types.ObjectId().toHexString(),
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
      },
      {
        _id: cancelledBookingId,
        pnr: cancelledPnr,
        lockId: new Types.ObjectId().toHexString(),
        tripId,
        operatorId,
        customerId: new Types.ObjectId(customer.id),
        status: 'CANCELLED',
        passengers: [
          { seatId: '2A', name: 'Cancelled Passenger', age: 25, gender: 'FEMALE', status: 'CANCELLED' },
        ],
        contact: { mobile: '9876543299', email: 'cancelled@example.com' },
        createdAt: now,
        updatedAt: now,
      },
    ]);
  }, 180_000);

  afterAll(async () => {
    await context.connection.collection('check_in_records').deleteMany({ tripId });
    await context.connection.collection('live_tracking').deleteMany({ tripId });
    await context.connection.collection('live_tracking_breadcrumbs').deleteMany({ tripId });
    await context.connection.collection('trip_shares').deleteMany({ tripId });
    await context.connection.collection('sos_alerts').deleteMany({ operatorId });
    await context.connection.collection('bookings').deleteMany({ tripId });
    await context.connection.collection('trips').deleteMany({ _id: { $in: [tripId, otherTripId] } });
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

  it('2. Forbidden roles: customer calling driver, driver calling other trip, support calling SOS manage', async () => {
    // Customer calling driver endpoint -> 403 Forbidden
    await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/board`)
      .set(...auth(customer))
      .expect(403);

    // Driver calling board on another driver's trip -> 403 Forbidden
    await client(context)
      .post(`${API}/driver/trips/${otherTripId.toHexString()}/board`)
      .set(...auth(driver))
      .expect(403);

    // View-only Support admin calling SOS action -> 403 Forbidden
    await client(context)
      .post(`${API}/admin/sos/nonexistent-id/ack`)
      .set(...auth(supportAdmin))
      .expect(403);
  });

  it('3. Bad inputs: missing delay reason/proof, invalid coordinates', async () => {
    // Missing delay reason -> 400
    await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/delay`)
      .set(...auth(driver))
      .send({ delayMinutes: 15, reason: '' })
      .expect(400);

    // Missing proof note or files -> 400
    await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/delay`)
      .set(...auth(driver))
      .send({ delayMinutes: 15, reason: 'Traffic jam' })
      .expect(400);

    // Invalid GPS coordinates (latitude > 90) -> 400
    await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/location`)
      .set(...auth(driver))
      .send({ latitude: 195.0, longitude: 78.0, speed: 40, heading: 90 })
      .expect(400);
  });

  it('4. Driver boards trip and verifies state change', async () => {
    const boardRes = await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/board`)
      .set(...auth(driver))
      .expect(200);

    const trip = dataOf<any>(boardRes);
    expect(trip.status).toBe('BOARDING');
  });

  it('5. Contract C18: Cancelled passenger check-in is rejected', async () => {
    const secret = process.env.OTP_HASH_SECRET ?? 'dev-otp-secret-key-32-chars-long!';
    const cancQr = buildQr(secret, cancelledBookingId.toHexString(), cancelledPnr);

    // Attempt check-in on cancelled booking
    await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/check-in`)
      .set(...auth(driver))
      .send({ qrData: cancQr, seatId: '2A' })
      .expect(400);
  });

  it('6. Check-in: valid ticket QR succeeds, forged QR rejected', async () => {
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

  it('7. Driver starts trip: refused until "Before you start" is done (C14/C30 hook), then allowed', async () => {
    const refused = await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/start`)
      .set(...auth(driver))
      .expect(400);
    expect(JSON.stringify(refused.body)).toContain('Before you start');

    const list = dataOf<any>(
      await client(context)
        .get(`${API}/driver/trips/${tripId.toHexString()}/checklist`)
        .set(...auth(driver))
        .expect(200),
    );
    const items = list.items
      .filter((i: any) => i.type !== 'auto')
      .map((i: any) => ({
        id: i.id,
        label: i.label,
        value: i.type === 'choice' ? i.opts.find((o: string) => o !== i.bad) : i.type === 'number' ? '1000' : 'Yes',
      }));
    await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/checklist`)
      .set(...auth(driver))
      .send({ odometer: 1000, items })
      .expect(200);

    const startRes = await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/start`)
      .set(...auth(driver))
      .expect(200);

    const trip = dataOf<any>(startRes);
    expect(trip.status).toBe('IN_TRANSIT');
  });

  it('8. Driver reports delay with reason and proof note', async () => {
    const delayRes = await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/delay`)
      .set(...auth(driver))
      .send({
        delayMinutes: 20,
        reason: 'Highway roadblock',
        proofNote: 'Verified by highway toll patrol announcement',
      })
      .expect(200);

    const trip = dataOf<any>(delayRes);
    expect(trip.status).toBe('DELAYED');
    expect(trip.delayMinutes).toBe(20);
    expect(trip.delayReason).toBe('Highway roadblock');
  });

  it('9. Live tracking: driver records location, public tracks by PNR', async () => {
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

  it('10. Women Safety / SOS: customer raises SOS, admin acks and resolves', async () => {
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
    createdAlertId = alert.alertId;

    // Admin lists SOS alerts
    const listAlerts = await client(context)
      .get(`${API}/admin/sos`)
      .set(...auth(admin))
      .expect(200);

    const alerts = dataOf<any[]>(listAlerts);
    expect(alerts.some((a) => a.alertNumber === alert.alertNumber)).toBe(true);

    // Admin acknowledges
    const ackRes = await client(context)
      .post(`${API}/admin/sos/${createdAlertId}/ack`)
      .set(...auth(admin))
      .expect(200);

    const ackAlert = dataOf<any>(ackRes);
    expect(ackAlert.status).toBe('ACKNOWLEDGED');

    // Admin resolves
    const proofFileId = new Types.ObjectId();
    await context.connection.collection('proof_files').insertOne({
      _id: proofFileId,
      uploadedBy: new Types.ObjectId(admin.id),
      originalName: 'report.txt',
      mimeType: 'text/plain',
      sizeBytes: 25,
      sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      storageKey: 'proofs/test-report.txt',
      sharedWith: [],
    });

    const resolveRes = await client(context)
      .post(`${API}/admin/sos/${createdAlertId}/resolve`)
      .set(...auth(admin))
      .send({
        reason: 'Escorted to safety, situation resolved',
        proofFileIds: [proofFileId.toHexString()],
      })
      .expect(200);

    const resolvedAlert = dataOf<any>(resolveRes);
    expect(resolvedAlert.status).toBe('RESOLVED');
  });

  it('11. Trip sharing: customer creates share, public view displays live status', async () => {
    const shareRes = await client(context)
      .post(`${API}/customer/trip-shares`)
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

  it('12. Ending trip (C12, C13): status ARRIVED, booking COMPLETED, un-checked marked NO_SHOW', async () => {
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

  it('13. Wrong status move: once ARRIVED, cannot move back to BOARDING or IN_TRANSIT', async () => {
    await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/board`)
      .set(...auth(driver))
      .expect(400);

    await client(context)
      .post(`${API}/driver/trips/${tripId.toHexString()}/start`)
      .set(...auth(driver))
      .expect(400);
  });

  it('14. Audit log verification: all sensitive actions recorded in audit_logs', async () => {
    const logs = await context.connection.collection('audit_logs').find({
      entityId: { $in: [tripId, bookingId, new Types.ObjectId(createdAlertId)] },
    }).toArray();

    const actions = logs.map((l) => l.action);
    // Trip boarding started
    expect(actions).toContain('trip.boarding-started');
    // Passenger checked in
    expect(actions).toContain('passenger.checked-in');
    // Trip started
    expect(actions).toContain('trip.started');
    // Trip delayed
    expect(actions).toContain('trip.delayed');
    // SOS actions
    expect(actions).toContain('safety.sos.acknowledged');
    expect(actions).toContain('safety.sos.resolved');
    // Trip arrived/ended
    expect(actions).toContain('trip.ended');
  });
});
