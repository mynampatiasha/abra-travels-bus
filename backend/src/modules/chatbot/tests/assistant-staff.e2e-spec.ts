import { randomInt } from 'node:crypto';
import { Types } from 'mongoose';
import { dataOf } from '../../authentication/tests/auth-e2e.harness';
import { API, type AssistantWorld, type Who, createAssistantWorld } from './assistant-e2e.fixture';

/**
 * The operator, driver and admin assistants over HTTP, against the real application, MongoDB and
 * Redis, with the development assistant. Checked: the numbers are the dashboards' numbers, another
 * operator's or driver's data is never reachable, staff only get the tools of their permissions,
 * and nothing changes until the person confirms (then through the normal button's service).
 */
describe('Assistant staff e2e (abra_assistant_staff_test)', () => {
  let w: AssistantWorld;
  let superAdmin: Who, accounts: Who, anna: Who, opOne: Who, opTwo: Who;
  let driver: Who, otherDriver: Who;
  let pnr = '',
    bookingId = '',
    tomorrowCode = '',
    todayCode = '';
  let tomorrowTrip: Types.ObjectId, todayTrip: Types.ObjectId;
  const api = () => w.api();
  const as = (who: Who) => w.as(who);
  const ask = (who: Who, content: string, extra: Record<string, unknown> = {}) =>
    w.ask(who, content, extra);
  const confirm = (who: Who, id: string) => w.confirm(who, id);
  const db = (name: string) => w.db(name);
  const setting = (body: object) => w.setting(body);
  const audit = () => w.audit();

  beforeAll(async () => {
    w = await createAssistantWorld('abra_assistant_staff_test');
    ({ superAdmin, accounts, anna, opOne, opTwo, driver, otherDriver, pnr, bookingId } = w);
    ({ tomorrowCode, todayCode, tomorrowTrip, todayTrip } = w);
    // A refund waiting for approval, through the customer's Cancel endpoint
    await api()
      .post(`${API}/customer/bookings/${bookingId}/cancel`)
      .set(...as(anna))
      .send({ seatIds: ['2'], reason: 'Plans changed' })
      .expect((res) => expect(res.status).toBeLessThan(300));
    await setting({ values: { allowActions: true }, reason: 'assistant staff e2e' }).expect(200);
  }, 180_000);

  afterAll(async () => {
    await w.context.close();
  }, 60_000);

  // ===== Operator (client portal) ===============================================================

  describe('operator', () => {
    it("counts today's bookings like the dashboard, without customer contact details", async () => {
      const result = await ask(opOne, 'bookings today');
      expect(result.toolsUsed).toEqual(['bookings_today']);
      const dashboard = dataOf<{ cards: Array<{ key: string; value: number }> }>(
        await api()
          .get(`${API}/client/dashboard`)
          .set(...as(opOne))
          .expect(200),
      );
      const card = dashboard.cards.find((c) => c.key === 'bookingsToday')!.value;
      expect(card).toBeGreaterThanOrEqual(1);
      expect(result.reply).toContain(`${card} paid booking`);
      expect(result.reply).toContain(pnr);
      const text = JSON.stringify(result);
      expect(text).not.toContain('9876543210');
      expect(text).not.toContain('anna.traveller@example.com');
      expect(text).not.toContain('Anna Traveller');
    });

    it('shows occupancy by trip, trips without a driver and the active drivers', async () => {
      const occupancy = await ask(opOne, 'occupancy tomorrow');
      expect(occupancy.toolsUsed).toEqual(['occupancy_by_trip']);
      expect(occupancy.reply).toContain(tomorrowCode);
      const unassigned = await ask(opOne, 'trips without a driver');
      expect(unassigned.reply).toContain(tomorrowCode);
      expect(unassigned.reply).not.toContain(todayCode);
      const drivers = await ask(opOne, 'my drivers');
      expect(drivers.reply).toContain('Ravi Kumar');
      expect(JSON.stringify(drivers)).not.toContain('9000022222');
    });

    it('gives the same daily numbers as the dashboard', async () => {
      const result = await ask(opOne, 'daily summary');
      expect(result.toolsUsed).toEqual(['daily_summary']);
      const dashboard = dataOf<{ cards: Array<{ key: string; value: number }> }>(
        await api()
          .get(`${API}/client/dashboard`)
          .set(...as(opOne))
          .expect(200),
      );
      const bookings = dashboard.cards.find((c) => c.key === 'bookingsToday')!.value;
      expect(result.reply).toContain(`Today so far: ${bookings} paid booking`);
    });

    it("never reaches another operator's data", async () => {
      const bookings = await ask(opTwo, 'bookings today');
      expect(bookings.reply).toBe('No paid bookings yet today.');
      const occupancy = await ask(opTwo, 'occupancy tomorrow');
      expect(occupancy.reply).not.toContain(tomorrowCode);
      const drivers = await ask(opTwo, 'my drivers');
      expect(drivers.reply).not.toContain('Ravi Kumar');
      const assign = await ask(opTwo, `assign Ravi Kumar to ${tomorrowCode}`);
      expect(assign.proposals).toEqual([]);
      expect(assign.reply).toContain(`You have no trip ${tomorrowCode}`);
    });

    it('proposes a driver for a trip; confirming assigns through the Assign crew call, audited', async () => {
      const result = await ask(opOne, `assign Ravi Kumar to ${tomorrowCode}`);
      expect(result.proposals).toHaveLength(1);
      expect(result.proposals[0]!.description).toContain(
        `Assign driver Ravi Kumar to trip ${tomorrowCode}`,
      );
      expect((await db('trips').findOne({ _id: tomorrowTrip }))?.driverName).toBeUndefined();
      await confirm(opTwo, result.proposals[0]!.id).expect(404);
      const done = dataOf<{ message: string }>(
        await confirm(opOne, result.proposals[0]!.id).expect(200),
      );
      expect(done.message).toBe(`Ravi Kumar is now the driver of trip ${tomorrowCode}.`);
      expect((await db('trips').findOne({ _id: tomorrowTrip }))?.driverName).toBe('Ravi Kumar');
      const entries = await audit();
      expect(entries.some((e) => e.action === 'trip.crew-assigned')).toBe(true);
    });
  });

  // ===== Driver ==============================================================================

  describe('driver', () => {
    const session = `driver-session-${randomInt(1_000_000)}`;

    it("lists today's trips, the next stop and who boards there (short names only)", async () => {
      const trips = await ask(driver, 'my trips today');
      expect(trips.toolsUsed).toEqual(['my_trips_today']);
      expect(trips.reply).toContain(todayCode);
      const next = await ask(driver, 'next stop');
      expect(next.reply).toContain('Next stop: Central Bus Stand (boarding point)');
      const boarding = await ask(driver, 'How many board at next stop?');
      expect(boarding.toolsUsed).toEqual(['boarding_at_next_stop']);
      expect(boarding.reply).toContain('2 passengers board at Central Bus Stand');
      expect(boarding.reply).toContain('seat 5 Meera S.');
      expect(JSON.stringify(boarding)).not.toContain('Sharma');
      expect(JSON.stringify(boarding)).not.toContain('9000011111');
    });

    it('lists who has not checked in, from the real check-in records', async () => {
      const manifest = dataOf<Array<{ bookingId: string; seatId: string }>>(
        await api()
          .get(`${API}/driver/trips/${todayTrip.toHexString()}/manifest`)
          .set(...as(driver))
          .expect(200),
      );
      const meera = manifest.find((p) => p.seatId === '5')!;
      await api()
        .post(`${API}/driver/trips/${todayTrip.toHexString()}/check-in`)
        .set(...as(driver))
        .send({ bookingId: meera.bookingId, seatId: '5' })
        .expect((res) => expect(res.status).toBeLessThan(300));
      const result = await ask(driver, 'Who has not checked in?');
      expect(result.toolsUsed).toEqual(['not_checked_in']);
      expect(result.reply).toContain('1 of 2 passengers');
      expect(result.reply).toContain('seat 6 Arjun R.');
    });

    it('never shows a trip the driver is not assigned to', async () => {
      const trips = await ask(otherDriver, 'my trips today');
      expect(trips.reply).toBe('You have no trips today.');
      const missing = await ask(otherDriver, 'who has not checked in?');
      expect(missing.reply).toContain('no trip running or due today');
    });

    it('asks for the reason, remembers the minutes, and proposes the delay; confirming reports it', async () => {
      const first = await ask(driver, 'Report 30 min delay', { sessionId: session });
      expect(first.proposals).toEqual([]);
      expect(first.reply).toContain('Tell me the reason for the delay');
      const second = await ask(driver, 'traffic jam near the toll gate', { sessionId: session });
      expect(second.proposals).toHaveLength(1);
      expect(second.proposals[0]!.description).toBe(
        `Report a 30-minute delay on trip ${todayCode} (Hyderabad to Bengaluru): traffic jam near the toll gate`,
      );
      expect((await db('trips').findOne({ _id: todayTrip }))?.status).toBe('BOARDING');
      await confirm(otherDriver, second.proposals[0]!.id).expect(404);
      const done = dataOf<{ message: string }>(
        await confirm(driver, second.proposals[0]!.id).expect(200),
      );
      expect(done.message).toContain(`30-minute delay on ${todayCode} is reported`);
      const trip = await db('trips').findOne({ _id: todayTrip });
      expect(trip).toMatchObject({
        status: 'DELAYED',
        delayMinutes: 30,
        delayReason: 'traffic jam near the toll gate',
      });
      await new Promise((resolve) => setTimeout(resolve, 200)); // the delay audit is written after the answer
      expect((await audit()).some((e) => e.action === 'trip.delayed')).toBe(true);
    });

    it('gives the driver the SOS steps too', async () => {
      const result = await ask(driver, 'emergency on the bus');
      expect(result.toolsUsed).toEqual(['safety_help']);
      expect(result.reply).toContain('SOS button');
      expect(result.reply).toContain('112');
    });
  });

  // ===== Abra staff (admin app) ===============================================================

  describe('admin', () => {
    it('finds a booking by PNR and by phone, with the phone masked and no e-mail', async () => {
      const byPnr = await ask(superAdmin, `find booking ${pnr}`);
      expect(byPnr.toolsUsed).toEqual(['find_booking']);
      expect(byPnr.reply).toContain(pnr);
      const text = JSON.stringify(byPnr);
      expect(text).toContain('3210');
      expect(text).not.toContain('9876543210');
      expect(text).not.toContain('anna.traveller@example.com');
      expect(text).not.toContain('Anna Traveller 1');
      const byPhone = await ask(superAdmin, 'find booking 9876543210');
      expect(byPhone.reply).toContain(pnr);
    });

    it('shows refunds waiting with the numbers of the Refunds page', async () => {
      const result = await ask(superAdmin, 'refunds waiting');
      expect(result.toolsUsed).toEqual(['refunds_waiting']);
      const summary = dataOf<{ waiting: number }>(
        await api()
          .get(`${API}/admin/refunds/summary`)
          .set(...as(superAdmin))
          .expect(200),
      );
      expect(summary.waiting).toBeGreaterThanOrEqual(1);
      expect(result.reply).toContain(`${summary.waiting} refund`);
    });

    it("gives KYC waiting and today's sales with the numbers of the admin dashboard", async () => {
      const dashboard = dataOf<{
        cards: Array<{ key: string; value: number }>;
        attention: Array<{ key: string; count: number }>;
      }>(
        await api()
          .get(`${API}/admin/dashboard?range=today`)
          .set(...as(superAdmin))
          .expect(200),
      );
      const kyc = await ask(superAdmin, 'KYC waiting');
      expect(kyc.toolsUsed).toEqual(['kyc_waiting']);
      const waiting = dashboard.attention.find((a) => a.key === 'kyc')!.count;
      expect(waiting).toBeGreaterThanOrEqual(1);
      expect(kyc.reply).toContain(`${waiting} file`);
      expect(kyc.reply).toContain('Assistant Lines Two');
      const sales = await ask(superAdmin, "today's sales");
      expect(sales.toolsUsed).toEqual(['sales_today']);
      const bookings = dashboard.cards.find((c) => c.key === 'bookings')!.value;
      expect(sales.reply).toContain(`Today so far: ${bookings} paid booking`);
    });

    it("uses only the staff member's own permissions", async () => {
      const result = await ask(accounts, 'KYC waiting');
      expect(result.toolsUsed).not.toContain('kyc_waiting');
      const refunds = await ask(accounts, 'refunds waiting');
      expect(refunds.toolsUsed).toEqual(['refunds_waiting']);
    });
  });
});
