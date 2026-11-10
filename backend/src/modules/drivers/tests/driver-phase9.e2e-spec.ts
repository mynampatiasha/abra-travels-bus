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

describe('Phase 9 driver rules, checklists and reports e2e (abra_phase9_test)', () => {
  let context: AuthTestContext;
  const operatorA = new Types.ObjectId();
  const operatorB = new Types.ObjectId();
  let admin: Caller;
  let support: Caller;
  let ownerA: Caller;
  let viewerA: Caller;
  let ownerB: Caller;
  let driver: Caller;
  let otherDriver: Caller;
  let customer: Caller;
  const tripId = new Types.ObjectId();
  const arrivedTripId = new Types.ObjectId();
  const departureAt = new Date(Date.now() - 3_600_000);
  const period = departureAt.toISOString().slice(0, 10);
  let customItemId = '';

  const auth = (c: Caller) => bearer(c.tokens);
  const get = (c: Caller, path: string) => client(context).get(`${API}${path}`).set(...auth(c));
  const post = (c: Caller, path: string, body?: object) => client(context).post(`${API}${path}`).set(...auth(c)).send(body ?? {});
  const patch = (c: Caller, path: string, body?: object) => client(context).patch(`${API}${path}`).set(...auth(c)).send(body ?? {});
  const del = (c: Caller, path: string) => client(context).delete(`${API}${path}`).set(...auth(c));
  const messageOf = (res: { body: unknown }) => (res.body as { error?: { message?: string } }).error?.message ?? '';

  const tripDoc = (id: Types.ObjectId, status: string, driverId: Types.ObjectId) => ({
    _id: id,
    operatorId: operatorA,
    driverId,
    routeId: new Types.ObjectId(),
    busId: new Types.ObjectId(),
    status,
    travelDate: period,
    timezone: 'Asia/Kolkata',
    originCityId: new Types.ObjectId(),
    destinationCityId: new Types.ObjectId(),
    startingFarePaise: 80000,
    currency: 'INR',
    boardingPoints: [{ pointId: new Types.ObjectId(), cityId: new Types.ObjectId(), name: 'Ameerpet', address: 'Metro', time: departureAt }],
    droppingPoints: [{ pointId: new Types.ObjectId(), cityId: new Types.ObjectId(), name: 'Majestic', address: 'Bus Station', time: departureAt }],
    departureAt,
    arrivalAt: new Date(departureAt.getTime() + 8 * 3_600_000),
    durationMinutes: 480,
    departureMinuteOfDay: 600,
    route: 'Hyderabad to Bengaluru',
    tripCode: `P9-${id.toHexString().slice(-4)}`,
    bus: { name: 'Volvo', registrationNumber: 'TS 09 P9 0001', busTypeKey: 'ac-seater', busTypeName: 'AC Seater', isAc: true, berthType: 'SEATER', amenities: [] },
    seatCounts: { total: 30, available: 28, locked: 0, booked: 2, blocked: 0 },
  });

  /** The answers that pass every question the driver has to answer. */
  const goodAnswers = (items: Array<Record<string, any>>) =>
    items
      .filter((i) => i.type !== 'auto')
      .map((i) => ({
        id: i.id,
        label: i.label,
        value: i.type === 'choice' ? i.opts.find((o: string) => o !== i.bad) : i.type === 'number' ? '1000' : 'Yes',
      }));

  beforeAll(async () => {
    context = await createAuthTestApp({
      MONGODB_URI: 'mongodb://localhost:27017/abra_phase9_test?directConnection=true',
    });
    admin = await seedAndSignIn(context, { roleKeys: ['ADMIN'] });
    support = await seedAndSignIn(context, { roleKeys: ['SUPPORT'], userType: 'STAFF' });
    ownerA = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId: operatorA });
    viewerA = await seedAndSignIn(context, { roleKeys: ['BOOKING_STAFF'], operatorId: operatorA });
    ownerB = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId: operatorB });
    driver = await seedAndSignIn(context, { roleKeys: ['DRIVER'], userType: 'DRIVER', operatorId: operatorA });
    otherDriver = await seedAndSignIn(context, { roleKeys: ['DRIVER'], userType: 'DRIVER', operatorId: operatorA });
    customer = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });

    await context.connection.collection('trips').insertMany([
      tripDoc(tripId, 'BOARDING', new Types.ObjectId(driver.id)),
      tripDoc(arrivedTripId, 'ARRIVED', new Types.ObjectId(driver.id)),
    ]);
    // Two bookings on the finished trip: 3 live passengers and 1 cancelled one; 2 no-shows and 1 SOS recorded by Phase 5
    await context.connection.collection('bookings').insertMany([
      { _id: new Types.ObjectId(), lockId: 'p9-lock-1', pnr: 'P9PNR1', tripId: arrivedTripId, operatorId: operatorA, status: 'COMPLETED', passengers: [{ status: 'ACTIVE' }, { status: 'ACTIVE' }, { status: 'CANCELLED' }] },
      { _id: new Types.ObjectId(), lockId: 'p9-lock-2', pnr: 'P9PNR2', tripId: arrivedTripId, operatorId: operatorA, status: 'COMPLETED', passengers: [{ status: 'ACTIVE' }] },
      { _id: new Types.ObjectId(), lockId: 'p9-lock-3', pnr: 'P9PNR3', tripId: arrivedTripId, operatorId: operatorA, status: 'FAILED', passengers: [{ status: 'ACTIVE' }, { status: 'ACTIVE' }] },
    ]);
    await context.connection.collection('check_in_records').insertMany([
      { tripId: arrivedTripId, bookingId: new Types.ObjectId(), pnr: 'P1', seatId: 'A1', passengerName: 'X', status: 'NO_SHOW' },
      { tripId: arrivedTripId, bookingId: new Types.ObjectId(), pnr: 'P2', seatId: 'A2', passengerName: 'Y', status: 'NO_SHOW' },
      { tripId: arrivedTripId, bookingId: new Types.ObjectId(), pnr: 'P3', seatId: 'A3', passengerName: 'Z', status: 'CHECKED_IN' },
    ]);
    await context.connection.collection('sos_alerts').insertOne({ tripId: arrivedTripId, status: 'RESOLVED', raisedBy: 'DRIVER' });
  });

  afterAll(async () => {
    await context.connection.dropDatabase();
    await context.close();
  });

  // ---------------------------------------------------------------- admin rules
  describe('admin: Abra defaults and the locked minimum', () => {
    it('lists the defaults with locked items for staff with driver-rules.read', async () => {
      const res = await get(admin, '/admin/driver-rules').expect(200);
      const rules = dataOf<any>(res);
      expect(rules.pre.some((i: any) => i.locked === true)).toBe(true);
      expect(rules.pre.find((i: any) => i.id === 'alcohol').locked).toBe(true);
      expect(rules.end.length).toBeGreaterThan(0);
      expect(rules.reports.map((r: any) => r.id)).toEqual(expect.arrayContaining(['daily', 'weekly', 'incident']));
    });

    it('refuses roles without the permission, and customers', async () => {
      await get(support, '/admin/driver-rules').expect(403);
      await post(support, '/admin/driver-rules/push-minimum').expect(403);
      await get(customer, '/admin/driver-rules').expect(403);
      await get(ownerA, '/admin/driver-rules').expect(403);
    });

    it('adds, changes and removes a default item; the locked minimum cannot be weakened or removed', async () => {
      const added = dataOf<any>(
        await post(admin, '/admin/driver-rules/defaults/items', { kind: 'pre', label: 'Mirrors adjusted', type: 'yesno', level: 'WARN', scope: 'ALL' }).expect(200),
      );
      const id = added.pre.find((i: any) => i.label === 'Mirrors adjusted').id;
      const changed = dataOf<any>(await patch(admin, `/admin/driver-rules/defaults/items/${id}?kind=pre`, { level: 'BLOCK' }).expect(200));
      expect(changed.pre.find((i: any) => i.id === id).level).toBe('BLOCK');
      await del(admin, `/admin/driver-rules/defaults/items/${id}?kind=pre`).expect(200);

      const bad = await del(admin, '/admin/driver-rules/defaults/items/licence_valid?kind=pre').expect(400);
      expect(messageOf(bad)).toContain('minimum');
      await patch(admin, '/admin/driver-rules/defaults/items/licence_valid?kind=pre', { level: 'WARN' }).expect(400);
      await patch(admin, '/admin/driver-rules/defaults/items/licence_valid/active?kind=pre').expect(400);
    });

    it('rejects bad input in plain words', async () => {
      const res = await post(admin, '/admin/driver-rules/defaults/items', { kind: 'pre', label: '' }).expect(400);
      expect(messageOf(res)).not.toBe('');
    });

    it('exports CSV, and writes an audit entry for a change', async () => {
      const res = await get(admin, '/admin/driver-rules/export').expect(200);
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.text).toContain('Before the trip');
      const audits = await context.connection.collection('audit_logs').find({ action: { $in: ['driver-rule.saved', 'driver-rule.removed'] } }).toArray();
      expect(audits.length).toBeGreaterThan(0);
    });
  });

  // ---------------------------------------------------------------- operator rules
  describe('client portal: each operator edits its own copy', () => {
    it('creates the operator copy from the Abra defaults on first read', async () => {
      const rules = dataOf<any>(await get(ownerA, '/client/driver-rules').expect(200));
      expect(rules.pre.find((i: any) => i.id === 'licence_valid').locked).toBe(true);
    });

    it('adds an own blocking item, saves it and keeps another operator unaffected', async () => {
      const added = dataOf<any>(
        await post(ownerA, '/client/driver-rules/items', { kind: 'pre', label: 'Fire extinguisher in place', type: 'yesno', level: 'BLOCK', scope: 'ALL' }).expect(200),
      );
      customItemId = added.pre.find((i: any) => i.label === 'Fire extinguisher in place').id;
      expect(added.pre.find((i: any) => i.id === customItemId).locked).toBe(false);
      const b = dataOf<any>(await get(ownerB, '/client/driver-rules').expect(200));
      expect(b.pre.some((i: any) => i.label === 'Fire extinguisher in place')).toBe(false);
    });

    it('cannot remove, switch off, weaken or re-scope the locked minimum; cannot unlock it either', async () => {
      await del(ownerA, '/client/driver-rules/items/licence_valid?kind=pre').expect(400);
      await patch(ownerA, '/client/driver-rules/items/licence_valid/active?kind=pre').expect(400);
      await patch(ownerA, '/client/driver-rules/items/licence_valid?kind=pre', { level: 'WARN' }).expect(400);
      const after = dataOf<any>(await patch(ownerA, '/client/driver-rules/items/licence_valid?kind=pre', { scope: 'LONG', locked: false }).expect(200));
      const item = after.pre.find((i: any) => i.id === 'licence_valid');
      expect(item.scope).toBe('ALL');
      expect(item.locked).toBe(true);
    });

    it('a view-only operator user can read but not change; the server refuses', async () => {
      await get(viewerA, '/client/driver-rules').expect(403); // BOOKING_STAFF has no driver-rules.read
      await post(viewerA, '/client/driver-rules/items', { kind: 'pre', label: 'x' }).expect(403);
      await post(viewerA, '/client/driver-rules/reset').expect(403);
      await get(viewerA, '/client/driver-reports').expect(200); // but may read reports
      await post(viewerA, '/client/driver-reports/000000000000000000000001/approve').expect(403);
    });

    it('exports CSV for the operator', async () => {
      const res = await get(ownerA, '/client/driver-rules/export').expect(200);
      expect(res.text).toContain('Fire extinguisher in place');
    });
  });

  // ---------------------------------------------------------------- driver checklists and start
  describe('driver: Before you start and the start hook', () => {
    it('shows the checklist with automatic checks evaluated', async () => {
      const list = dataOf<any>(await get(driver, `/driver/trips/${tripId.toHexString()}/checklist`).expect(200));
      expect(list.items.some((i: any) => i.type === 'auto' && i.autoResult && typeof i.autoResult.ok === 'boolean')).toBe(true);
      expect(list.items.some((i: any) => i.label === 'Fire extinguisher in place')).toBe(true);
    });

    it("another driver cannot open or send this trip's checklist", async () => {
      await get(otherDriver, `/driver/trips/${tripId.toHexString()}/checklist`).expect(403);
      await post(otherDriver, `/driver/trips/${tripId.toHexString()}/checklist`, { items: [] }).expect(403);
    });

    it('Start trip is refused with a plain reason while the checklist is not done', async () => {
      const res = await post(driver, `/driver/trips/${tripId.toHexString()}/start`).expect(400);
      expect(messageOf(res)).toContain('Before you start');
    });

    it('a blocking item left unanswered stops the start; the saved record keeps it refused', async () => {
      const list = dataOf<any>(await get(driver, `/driver/trips/${tripId.toHexString()}/checklist`).expect(200));
      const answers = goodAnswers(list.items).filter((a) => a.label !== 'Fire extinguisher in place');
      const res = await post(driver, `/driver/trips/${tripId.toHexString()}/checklist`, { items: answers }).expect(400);
      expect(messageOf(res)).toContain('Fire extinguisher in place');
      const start = await post(driver, `/driver/trips/${tripId.toHexString()}/start`).expect(400);
      expect(messageOf(start)).toContain('Fire extinguisher in place');
    });

    it('a failed blocking answer needs a written reason; the locked minimum cannot be overridden', async () => {
      const list = dataOf<any>(await get(driver, `/driver/trips/${tripId.toHexString()}/checklist`).expect(200));
      const answers = goodAnswers(list.items).map((a) => (a.label === 'Fire extinguisher in place' ? { ...a, value: 'No' } : a));
      const noReason = await post(driver, `/driver/trips/${tripId.toHexString()}/checklist`, { items: answers }).expect(400);
      expect(messageOf(noReason)).toContain('Fire extinguisher in place');
      // locked item (alcohol positive) is refused even with a reason
      const alcohol = goodAnswers(list.items).map((a) => (a.id === 'alcohol' ? { ...a, value: 'Positive' } : a));
      const locked = await post(driver, `/driver/trips/${tripId.toHexString()}/checklist`, { items: alcohol, override: { reason: 'I feel fine' } }).expect(400);
      expect(messageOf(locked)).toContain('cannot be overridden');
    });

    it('answering everything lets Start trip work (Phase 5 flow unchanged)', async () => {
      const list = dataOf<any>(await get(driver, `/driver/trips/${tripId.toHexString()}/checklist`).expect(200));
      const check = dataOf<any>(
        await post(driver, `/driver/trips/${tripId.toHexString()}/checklist`, { odometer: 1000, items: goodAnswers(list.items) }).expect(200),
      );
      expect(['PASSED', 'WARNINGS']).toContain(check.result);
      const started = dataOf<any>(await post(driver, `/driver/trips/${tripId.toHexString()}/start`).expect(200));
      expect(started.status).toBe('IN_TRANSIT');
      const audits = await context.connection.collection('audit_logs').find({ action: 'trip-check.completed' }).toArray();
      expect(audits.length).toBeGreaterThan(0);
    });

    it('End of trip saves the end check and ends the trip', async () => {
      const list = dataOf<any>(await get(driver, `/driver/trips/${tripId.toHexString()}/end-checklist`).expect(200));
      const res = dataOf<any>(
        await post(driver, `/driver/trips/${tripId.toHexString()}/end-checklist`, { odometer: 1450, items: goodAnswers(list.items) }).expect(200),
      );
      expect(res.check.kind).toBe('END');
      const trip = await context.connection.collection('trips').findOne({ _id: tripId });
      expect(trip?.status).toBe('ARRIVED');
      const checks = await context.connection.collection('tripChecks').find({ tripId }).toArray();
      expect(checks.map((c) => c.kind).sort()).toEqual(['END', 'PRE']);
    });
  });

  // ---------------------------------------------------------------- reports
  describe('driver reports: send, review, admin view', () => {
    let reportId = '';

    it('the driver sees what is due and the report types', async () => {
      const due = dataOf<any>(await get(driver, '/driver/reports/due').expect(200));
      expect(Array.isArray(due.dueList)).toBe(true);
      const types = dataOf<any[]>(await get(driver, '/driver/reports/types').expect(200));
      expect(types.map((t) => t.id)).toEqual(expect.arrayContaining(['daily', 'incident']));
    });

    it('the preview shows system numbers computed from real records', async () => {
      const preview = dataOf<any>(await get(driver, `/driver/reports/preview?type=daily&period=${period}`).expect(200));
      expect(preview.snapshot.totals.trips).toBeGreaterThanOrEqual(1);
      expect(preview.questions.some((q: any) => q.type === 'auto' && q.computedValue)).toBe(true);
    });

    it('saves a draft, refuses to send without a required answer, then sends', async () => {
      await post(driver, '/driver/reports', { typeId: 'daily', period, submit: false, answers: { fuel_l: 40 }, files: {} }).expect(200);
      const noAnswer = await post(driver, '/driver/reports', { typeId: 'daily', period, submit: true, answers: { fuel_l: 40 }, files: {} }).expect(400);
      expect(messageOf(noAnswer)).toContain('Any incident today?');
      await post(driver, '/driver/reports', { typeId: 'nonsense', period, submit: false, answers: {}, files: {} }).expect(400);
      await post(driver, '/driver/reports', { typeId: 'daily', period: 'yesterday', submit: false, answers: {}, files: {} }).expect(400);

      const sent = dataOf<any>(
        await post(driver, '/driver/reports', { typeId: 'daily', period, submit: true, answers: { fuel_l: 40, fuel_amt: 4000, incident: 'No', bus_problem: 'AC weak' }, files: {} }).expect(200),
      );
      reportId = sent._id ?? sent.id;
      expect(sent.status).toBe('SUBMITTED');
      expect(sent.snapshot.totals).toBeDefined();
    });

    it('the frozen numbers: only live passengers, real no-shows and SOS, no guessed distance', async () => {
      const stored = await context.connection.collection('driverReports').findOne({ _id: new Types.ObjectId(reportId) });
      const t = stored?.snapshot?.totals;
      expect(t.pax).toBe(3); // 2 + 1 live passengers; the cancelled one and the FAILED booking are left out
      expect(t.bookings).toBe(2);
      expect(t.noshow).toBe(2);
      expect(t.sos).toBe(1);
      expect(t.km).toBe(450); // from the odometer, 1450 - 1000 on the trip that ran; the other trip has no odometer, so 0 (never a made-up figure)
    });

    it('the driver cannot change a report after sending it', async () => {
      const res = await post(driver, '/driver/reports', { typeId: 'daily', period, submit: false, answers: { fuel_l: 1 }, files: {} }).expect(400);
      expect(messageOf(res)).toContain('already sent');
      await post(driver, `/driver/reports/${reportId}/send`).expect(400);
    });

    it('the owner sees it, another operator does not', async () => {
      const list = dataOf<any>(await get(ownerA, '/client/driver-reports').expect(200));
      expect(list.items.map((r: any) => r.id)).toContain(reportId);
      const stats = dataOf<any>(await get(ownerA, '/client/driver-reports/stats').expect(200));
      expect(stats.waitingReview).toBe(1);
      const other = dataOf<any>(await get(ownerB, '/client/driver-reports').expect(200));
      expect(other.items).toHaveLength(0);
      await get(ownerB, `/client/driver-reports/${reportId}`).expect(404);
      await post(ownerB, `/client/driver-reports/${reportId}/approve`).expect(404);
    });

    it('send back needs a reason; the driver can then send it again; the owner approves', async () => {
      await post(ownerA, `/client/driver-reports/${reportId}/return`, { comment: '' }).expect(400);
      await post(ownerA, `/client/driver-reports/${reportId}/return`, { comment: 'Add the fuel bill number' }).expect(200);
      const mine = dataOf<any[]>(await get(driver, '/driver/reports').expect(200));
      const back = mine.find((r) => (r.id ?? r._id) === reportId);
      expect(back.status).toBe('RETURNED');
      expect(back.reviewComment).toBe('Add the fuel bill number');
      const frozen = back.snapshot.totals.pax;

      await post(driver, '/driver/reports', { typeId: 'daily', period, submit: true, answers: { fuel_l: 40, incident: 'No', notes: 'Bill no 1234' }, files: {} }).expect(200);
      await post(ownerA, `/client/driver-reports/${reportId}/approve`).expect(200);
      const stored = await context.connection.collection('driverReports').findOne({ _id: new Types.ObjectId(reportId) });
      expect(stored?.status).toBe('APPROVED');
      expect(stored?.snapshot.totals.pax).toBe(frozen);
      await post(ownerA, `/client/driver-reports/${reportId}/approve`).expect(400); // not waiting any more
      const res = await post(driver, '/driver/reports', { typeId: 'daily', period, submit: false, answers: {}, files: {} }).expect(400);
      expect(messageOf(res)).toContain('approved');
    });

    it('writes audit entries and events for the review', async () => {
      const audits = await context.connection.collection('audit_logs').find({ action: { $in: ['driver-report.submitted', 'driver-report.returned', 'driver-report.approved'] } }).toArray();
      expect(new Set(audits.map((a) => a.action))).toEqual(new Set(['driver-report.submitted', 'driver-report.returned', 'driver-report.approved']));
      const events = await context.connection.collection('outbox_events').find({ type: { $in: ['report.submitted', 'report.resubmitted', 'report.reviewed'] } }).toArray();
      expect(events.length).toBeGreaterThanOrEqual(3);
    });

    it('the admin sees all operators: list, filters, stats, missing, records, export, remind', async () => {
      const list = dataOf<any>(await get(admin, '/admin/driver-reports').expect(200));
      expect(list.items.map((r: any) => r.id)).toContain(reportId);
      const filtered = dataOf<any>(await get(admin, '/admin/driver-reports?status=APPROVED').expect(200));
      expect(filtered.items.every((r: any) => r.status === 'APPROVED')).toBe(true);
      const none = dataOf<any>(await get(admin, '/admin/driver-reports?status=RETURNED').expect(200));
      expect(none.items).toHaveLength(0);
      const stats = dataOf<any>(await get(admin, '/admin/driver-reports/stats').expect(200));
      expect(stats).toEqual(expect.objectContaining({ waitingReview: 0, sentBack: 0 }));
      const missing = dataOf<any[]>(await get(admin, '/admin/driver-reports/missing').expect(200));
      expect(missing.every((m) => typeof m.period === 'string')).toBe(true);
      const one = dataOf<any>(await get(admin, `/admin/driver-reports/${reportId}`).expect(200));
      expect(one.snapshot.totals.pax).toBe(3);
      const checks = dataOf<any>(await get(admin, '/admin/trip-checks').expect(200));
      expect(checks.items.length).toBeGreaterThanOrEqual(2);
      const csv = await get(admin, '/admin/driver-reports/export').expect(200);
      expect(csv.headers['content-type']).toContain('text/csv');

      // SUPPORT may read but not tell the operator or export
      await get(support, '/admin/driver-reports').expect(200);
      await post(support, '/admin/driver-reports/remind', { operatorId: operatorA.toHexString(), driverName: 'x', reportType: 'Daily report', period }).expect(403);
      await get(support, '/admin/driver-reports/export').expect(403);

      await post(admin, '/admin/driver-reports/remind', { operatorId: operatorA.toHexString(), driverName: 'Ravi', reportType: 'Daily report', period }).expect(200);
      const reminded = await context.connection.collection('audit_logs').findOne({ action: 'driver-report.operator-reminded' });
      expect(reminded).not.toBeNull();
    });

    it('the owner reminds a driver and exports; the driver app refuses non-drivers', async () => {
      await post(ownerA, '/client/driver-reports/remind', { driverId: driver.id, driverName: 'Ravi', reportType: 'Daily report', period }).expect(200);
      const csv = await get(ownerA, '/client/driver-reports/export').expect(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      await get(ownerA, '/driver/reports/due').expect(403);
      await get(customer, '/driver/reports/due').expect(403);
    });
  });

  // ---------------------------------------------------------------- reset
  describe('reset to Abra defaults', () => {
    it('removes the operator own items and leaves the minimum', async () => {
      const reset = dataOf<any>(await post(ownerA, '/client/driver-rules/reset').expect(200));
      expect(reset.pre.some((i: any) => i.id === customItemId)).toBe(false);
      expect(reset.pre.find((i: any) => i.id === 'licence_valid').locked).toBe(true);
    });

    it('push the minimum puts a removed locked item back for every operator', async () => {
      const pushed = dataOf<any>(await post(admin, '/admin/driver-rules/push-minimum').expect(200));
      expect(typeof pushed.message).toBe('string');
    });
  });
});
