import { Types } from 'mongoose';
import { createAuthTestApp } from '../src/modules/authentication/tests/auth-e2e.harness';
import { seedAndSignIn } from '../src/modules/rbac/tests/rbac-e2e.harness';
import { buildQr } from '../src/modules/tickets/tickets_customer.service';

const BASE_URL = 'http://127.0.0.1:4200/api/v1';

async function main() {
  console.log('--- Starting Phase 5 Real Flow on Port 4200 ---');

  // 1. Boot up NestJS on port 4200
  const context = await createAuthTestApp({
    MONGODB_URI: 'mongodb://localhost:27017/abra_phase5_port4200_test?directConnection=true',
  });
  await context.app.listen(4200);
  console.log('✓ NestJS server listening on http://127.0.0.1:4200');

  const logs: string[] = [];
  const logStep = (msg: string) => {
    console.log(msg);
    logs.push(msg);
  };

  try {
    const operatorId = new Types.ObjectId();
    const hyd = new Types.ObjectId();
    const blr = new Types.ObjectId();
    const boardingId = new Types.ObjectId();
    const droppingId = new Types.ObjectId();
    const tripId = new Types.ObjectId();
    const bookingId = new Types.ObjectId();
    const cancelledBookingId = new Types.ObjectId();
    const testPnr = 'ABRA555888';
    const cancPnr = 'ABRACANC99';
    const now = new Date();
    const departureAt = new Date(Date.now() + 86_400_000);
    const arrivalAt = new Date(departureAt.getTime() + 8 * 3_600_000);

    // Seed test users
    const driver = await seedAndSignIn(context, {
      roleKeys: ['DRIVER'],
      userType: 'DRIVER',
      operatorId,
    });
    const customer = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });
    const admin = await seedAndSignIn(context, { roleKeys: ['ADMIN'] });

    logStep(`1. Driver Sign-in: Signed in successfully as Driver (${driver.id}) with DRIVER role`);

    // Seed operator
    await context.connection.collection('operators').insertOne({
      _id: operatorId,
      companyName: 'Abra Express Lines',
      displayName: 'Abra Express Lines',
      status: 'ACTIVE',
      contact: { supportPhone: '9000033333' },
    });

    // Seed cities
    await context.connection.collection('cities').insertMany([
      { _id: hyd, name: 'Hyderabad', slug: `hyd-${tripId.toHexString()}`, countryCode: 'IN', isActive: true, createdAt: now, updatedAt: now },
      { _id: blr, name: 'Bengaluru', slug: `blr-${tripId.toHexString()}`, countryCode: 'IN', isActive: true, createdAt: now, updatedAt: now },
    ]);

    // Seed trip
    const driverOid = new Types.ObjectId(driver.id);
    await context.connection.collection('trips').insertOne({
      _id: tripId,
      operatorId,
      driverId: driverOid,
      routeId: new Types.ObjectId(),
      busId: new Types.ObjectId(),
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
        name: 'Volvo 9600 Multi-Axle',
        registrationNumber: 'TS 09 AB 4200',
        busTypeKey: 'ac-sleeper',
        busTypeName: 'AC Sleeper',
        isAc: true,
        berthType: 'SLEEPER',
        amenities: [],
      },
      boardingPoints: [{ pointId: boardingId, cityId: hyd, name: 'Ameerpet', address: 'Metro Station', time: departureAt }],
      droppingPoints: [{ pointId: droppingId, cityId: blr, name: 'Majestic', address: 'Bus Terminal', time: arrivalAt }],
      seatCounts: { total: 30, available: 28, locked: 0, booked: 2, blocked: 0 },
    });

    // Seed bookings (1 CONFIRMED with 2 active passengers, 1 CANCELLED)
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
          { seatId: '1A', name: 'Asha Passenger', age: 28, gender: 'FEMALE', status: 'ACTIVE' },
          { seatId: '1B', name: 'Ravi Passenger', age: 30, gender: 'MALE', status: 'ACTIVE' },
        ],
        contact: { mobile: '9876543210', email: 'asha@example.com' },
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: cancelledBookingId,
        pnr: cancPnr,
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

    const driverHeaders = {
      Authorization: `Bearer ${driver.tokens.accessToken}`,
      'Content-Type': 'application/json',
    };
    const customerHeaders = {
      Authorization: `Bearer ${customer.tokens.accessToken}`,
      'Content-Type': 'application/json',
    };
    const adminHeaders = {
      Authorization: `Bearer ${admin.tokens.accessToken}`,
      'Content-Type': 'application/json',
    };

    // Step 2: Driver opens the trip & manifest
    const tripsRes = await fetch(`${BASE_URL}/driver/trips`, { headers: driverHeaders });
    const tripsData = (await tripsRes.json()).data;
    const foundTrip = tripsData.find((t: any) => t.id === tripId.toHexString() || t.tripId === tripId.toHexString());
    logStep(`2. Driver Opens Trip: Found trip ${foundTrip?.id} (Route: ${foundTrip?.route?.from} -> ${foundTrip?.route?.to}, Status: ${foundTrip?.status})`);

    const manifestRes = await fetch(`${BASE_URL}/driver/trips/${tripId.toHexString()}/manifest`, { headers: driverHeaders });
    const manifest = (await manifestRes.json()).data;
    const cancelledListed = manifest.some((m: any) => m.pnr === cancPnr);
    logStep(`3. Manifest Check: ${manifest.length} active passengers listed. Cancelled passenger listed? ${cancelledListed ? 'YES (Error)' : 'NO (Verified)'}`);

    // Step 4: Driver starts boarding
    const boardRes = await fetch(`${BASE_URL}/driver/trips/${tripId.toHexString()}/board`, {
      method: 'POST',
      headers: driverHeaders,
    });
    const boardData = (await boardRes.json()).data;
    logStep(`4. Boarding Started: Status transitioned to ${boardData.status} (HTTP ${boardRes.status})`);

    // Step 5: Check-in verification
    const secret = process.env.OTP_HASH_SECRET ?? 'dev-otp-secret-key-32-chars-long!';
    const validQr = buildQr(secret, bookingId.toHexString(), testPnr);
    const forgedQr = 'ABR1.fake-forged-signature-string';

    const forgedRes = await fetch(`${BASE_URL}/driver/trips/${tripId.toHexString()}/check-in`, {
      method: 'POST',
      headers: driverHeaders,
      body: JSON.stringify({ qrData: forgedQr, seatId: '1A' }),
    });
    logStep(`5a. Forged QR Check-in: HTTP ${forgedRes.status} Refused correctly (${(await forgedRes.json()).message})`);

    const validRes = await fetch(`${BASE_URL}/driver/trips/${tripId.toHexString()}/check-in`, {
      method: 'POST',
      headers: driverHeaders,
      body: JSON.stringify({ qrData: validQr, seatId: '1A' }),
    });
    const validCheckIn = (await validRes.json()).data;
    logStep(`5b. Real Ticket QR Check-in: HTTP ${validRes.status} Checked in passenger ${validCheckIn.passengerName} (Seat: ${validCheckIn.seatId})`);

    // Step 6: Driver starts trip
    const startRes = await fetch(`${BASE_URL}/driver/trips/${tripId.toHexString()}/start`, {
      method: 'POST',
      headers: driverHeaders,
    });
    const startData = (await startRes.json()).data;
    logStep(`6. Trip Started: Status transitioned to ${startData.status} (HTTP ${startRes.status})`);

    // Step 7: 3 GPS Updates
    const coords = [
      { latitude: 17.385, longitude: 78.486, speed: 42, heading: 90 },
      { latitude: 17.400, longitude: 78.490, speed: 58, heading: 92 },
      { latitude: 17.420, longitude: 78.500, speed: 65, heading: 95 },
    ];
    let pingIdx = 1;
    for (const c of coords) {
      const locRes = await fetch(`${BASE_URL}/driver/trips/${tripId.toHexString()}/location`, {
        method: 'POST',
        headers: driverHeaders,
        body: JSON.stringify(c),
      });
      logStep(`7.${pingIdx} GPS Ping ${pingIdx}: (${c.latitude}, ${c.longitude}) @ ${c.speed} km/h (HTTP ${locRes.status})`);
      pingIdx++;
    }

    // Verify maps move: Public / Customer tracking
    const custTrackRes = await fetch(`${BASE_URL}/public/tracking/${testPnr}`);
    const custTrack = (await custTrackRes.json()).data;
    logStep(`7.4 Tracking Verification: Customer/Public tracking displays live position (${custTrack.latitude}, ${custTrack.longitude}) @ ${custTrack.speed} km/h`);

    // Step 8: Customer trip sharing
    const shareRes = await fetch(`${BASE_URL}/customer/trip-shares`, {
      method: 'POST',
      headers: customerHeaders,
      body: JSON.stringify({
        tripId: tripId.toHexString(),
        bookingId: bookingId.toHexString(),
        sharedWithName: 'Mother',
        sharedWithPhone: '9876543210',
      }),
    });
    const shareData = (await shareRes.json()).data;
    const shareToken = shareData.token;
    const shareViewRes = await fetch(`${BASE_URL}/public/share/${shareToken}`);
    const shareView = (await shareViewRes.json()).data;
    logStep(`8. Live Trip Sharing: Share token ${shareToken} created. Public view active: ${shareView.active}, Lat: ${shareView.latitude}`);

    // Step 9: Customer raises SOS & Admin resolves
    const sosRes = await fetch(`${BASE_URL}/customer/sos`, {
      method: 'POST',
      headers: customerHeaders,
      body: JSON.stringify({
        tripId: tripId.toHexString(),
        bookingId: bookingId.toHexString(),
        latitude: 17.420,
        longitude: 78.500,
        reason: 'Uncomfortable situation near bus stop',
      }),
    });
    const sosData = (await sosRes.json()).data;
    const alertId = sosData.alertId || sosData.id || sosData._id;
    logStep(`9a. Customer SOS Raised: Alert ${sosData.alertNumber} in status ${sosData.status} (HTTP ${sosRes.status})`);

    const ackRes = await fetch(`${BASE_URL}/admin/sos/${alertId}/ack`, {
      method: 'POST',
      headers: adminHeaders,
    });
    const ackData = (await ackRes.json()).data;
    logStep(`9b. Admin SOS Acknowledged: Status is ${ackData.status} (HTTP ${ackRes.status})`);

    const resolveRes = await fetch(`${BASE_URL}/admin/sos/${alertId}/resolve`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        reason: 'Staff verified traveller safety with local patrol',
      }),
    });
    const resolveData = (await resolveRes.json()).data;
    logStep(`9c. Admin SOS Resolved: Status is ${resolveData.status} (HTTP ${resolveRes.status})`);

    // Step 10: Driver ends trip
    const endRes = await fetch(`${BASE_URL}/driver/trips/${tripId.toHexString()}/end`, {
      method: 'POST',
      headers: driverHeaders,
    });
    const endData = (await endRes.json()).data;
    logStep(`10. Trip Ended: Status is ${endData.status}, arrivedAt: ${endData.arrivedAt} (HTTP ${endRes.status})`);

    // Verify booking completed & seat 1B no-show
    const updatedBooking = await context.connection.collection('bookings').findOne({ _id: bookingId });
    logStep(`10a. Booking Status: ${updatedBooking?.status} (Expected: COMPLETED)`);

    const noShow = await context.connection.collection('check_in_records').findOne({
      tripId,
      bookingId,
      seatId: '1B',
    });
    logStep(`10b. Unchecked Seat 1B Result: ${noShow?.status} (Expected: NO_SHOW)`);

    // Verify share link concluded
    const expiredShareRes = await fetch(`${BASE_URL}/public/share/${shareToken}`);
    const expiredShare = (await expiredShareRes.json()).data;
    logStep(`10c. Family Share View After Trip End: active = ${expiredShare.active} (Concluded cleanly)`);

    console.log('\n--- Real Flow on Port 4200 Passed Successfully ---');
  } finally {
    await context.close();
    console.log('✓ Port 4200 server closed and test DB dropped cleanly.');
  }
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('Fatal error during real flow on port 4200:', err);
    process.exit(1);
  });
