import { Types } from 'mongoose';
import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  type Tokens,
} from '../../authentication/tests/auth-e2e.harness';
import { AuditLogService } from '../../audit-logs/services/audit-log.service';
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
  const busId = new Types.ObjectId();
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
    busId,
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

    // Round 3: a valid licence for the driver and valid papers for the bus, so the automatic checks pass
    const crewId = new Types.ObjectId();
    const nextYear = new Date(Date.now() + 365 * 86_400_000);
    await context.connection.collection('operator_crew').insertOne({ _id: crewId, userId: new Types.ObjectId(driver.id), operatorId: operatorA });
    await context.connection.collection('crew_documents').insertOne({ crewId, docType: 'DRIVING_LICENCE', validTill: nextYear });
    await context.connection.collection('bus_documents').insertOne({ busId, docType: 'RC', docName: 'RC', validTill: nextYear });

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

    it('round 2: staff cannot switch off, unlock or delete the locked minimum on the Abra defaults', async () => {
      const off = await patch(admin, '/admin/driver-rules/defaults/items/licence_valid?kind=pre', { active: false }).expect(400);
      expect(messageOf(off)).toContain('cannot be turned off');
      const unlock = await patch(admin, '/admin/driver-rules/defaults/items/bus_docs_valid?kind=pre', { locked: false }).expect(400);
      expect(messageOf(unlock)).toContain('cannot be unlocked');
      const removed = await del(admin, '/admin/driver-rules/defaults/items/bus_docs_valid?kind=pre').expect(400);
      expect(messageOf(removed)).toContain('minimum');
      const toggle = await patch(admin, '/admin/driver-rules/defaults/items/licence_valid/active?kind=pre').expect(400);
      expect(messageOf(toggle)).not.toContain('Unlock it first');
      // nothing changed, and a new operator copy still gets the full minimum
      const rules = dataOf<any>(await get(admin, '/admin/driver-rules').expect(200));
      for (const id of ['licence_valid', 'bus_docs_valid']) {
        const item = rules.pre.find((i: any) => i.id === id);
        expect(item).toMatchObject({ locked: true, active: true, level: 'BLOCK' });
      }
      const copyB = dataOf<any>(await get(ownerB, '/client/driver-rules').expect(200));
      expect(copyB.pre.find((i: any) => i.id === 'licence_valid')).toMatchObject({ locked: true, active: true });
      expect(copyB.pre.some((i: any) => i.id === 'bus_docs_valid')).toBe(true);
      // an operator cannot do it on its own copy either (the copy is made on first read)
      await get(ownerA, '/client/driver-rules').expect(200);
      const opOff = await patch(ownerA, '/client/driver-rules/items/bus_docs_valid?kind=pre', { active: false }).expect(400);
      expect(messageOf(opOff)).toContain('cannot be turned off');
    });

    it('round 2: new rule ids are random and never repeat', async () => {
      const labels = Array.from({ length: 8 }, (_, i) => `Same-tick rule ${i}`);
      for (const label of labels) {
        await post(admin, '/admin/driver-rules/defaults/items', { kind: 'pre', label, type: 'yesno', level: 'WARN', scope: 'ALL' }).expect(200);
      }
      const rules = dataOf<any>(await get(admin, '/admin/driver-rules').expect(200));
      const mine = rules.pre.filter((i: any) => labels.includes(i.label));
      expect(mine.length).toBeGreaterThan(0);
      expect(new Set(rules.pre.map((i: any) => i.id)).size).toBe(rules.pre.length);
      for (const i of mine) await del(admin, `/admin/driver-rules/defaults/items/${i.id}?kind=pre`).expect(200);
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
      const unlock = await patch(ownerA, '/client/driver-rules/items/licence_valid?kind=pre', { locked: false }).expect(400);
      expect(messageOf(unlock)).toContain('cannot be unlocked');
      const unlockMore = await patch(ownerA, '/client/driver-rules/items/licence_valid?kind=pre', { scope: 'LONG', locked: false }).expect(400);
      expect(messageOf(unlockMore)).toContain('cannot be unlocked');
      const after = dataOf<any>(await patch(ownerA, '/client/driver-rules/items/licence_valid?kind=pre', { scope: 'LONG' }).expect(200));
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

  // ---------------------------------------------------------------- round 2
  describe('round 2: review is atomic with its audit and event', () => {
    const period2 = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
    const answers = { fuel_l: 30, incident: 'No' };
    let id1 = '';

    const sendReport = async (day: string) => {
      const sent = dataOf<any>(await post(driver, '/driver/reports', { typeId: 'daily', period: day, submit: true, answers, files: {} }).expect(200));
      return String(sent._id ?? sent.id);
    };
    const statusOf = async (id: string) => (await context.connection.collection('driverReports').findOne({ _id: new Types.ObjectId(id) }))?.status;
    const countOf = (action: string, id: string) =>
      context.connection.collection('audit_logs').countDocuments({ action, entityId: new Types.ObjectId(id) });

    it('a failing audit write leaves the report SUBMITTED, with no audit row and no event; the retry works', async () => {
      id1 = await sendReport(period2);
      const spy = jest.spyOn(AuditLogService.prototype, 'record').mockRejectedValueOnce(new Error('audit store down'));
      await post(ownerA, `/client/driver-reports/${id1}/approve`).expect(500);
      spy.mockRestore();
      expect(await statusOf(id1)).toBe('SUBMITTED');
      expect(await countOf('driver-report.approved', id1)).toBe(0);
      expect(await context.connection.collection('outbox_events').countDocuments({ type: 'report.reviewed', aggregateId: id1 })).toBe(0);
      await post(ownerA, `/client/driver-reports/${id1}/approve`).expect(200);
      expect(await statusOf(id1)).toBe('APPROVED');
      expect(await countOf('driver-report.approved', id1)).toBe(1);
    });

    it('a failing audit write on send back leaves the report SUBMITTED and the driver text unchanged; the retry works', async () => {
      const id2 = await sendReport(new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10));
      const spy = jest.spyOn(AuditLogService.prototype, 'record').mockRejectedValueOnce(new Error('audit store down'));
      await post(ownerA, `/client/driver-reports/${id2}/return`, { comment: 'Add the bill' }).expect(500);
      spy.mockRestore();
      const stored = await context.connection.collection('driverReports').findOne({ _id: new Types.ObjectId(id2) });
      expect(stored?.status).toBe('SUBMITTED');
      expect(stored?.reviewComment ?? '').toBe('');
      await post(ownerA, `/client/driver-reports/${id2}/return`, { comment: 'Add the bill' }).expect(200);
      expect(await statusOf(id2)).toBe('RETURNED');
      expect(await countOf('driver-report.returned', id2)).toBe(1);
    });

    it('two people approving at once: exactly one wins and there is one audit row', async () => {
      const id3 = await sendReport(new Date(Date.now() - 4 * 86_400_000).toISOString().slice(0, 10));
      const results = await Promise.all([post(ownerA, `/client/driver-reports/${id3}/approve`), post(ownerA, `/client/driver-reports/${id3}/approve`)]);
      const codes = results.map((r) => r.status).sort();
      expect(codes).toEqual([200, 400]);
      expect(await statusOf(id3)).toBe('APPROVED');
      expect(await countOf('driver-report.approved', id3)).toBe(1);
    });
  });

  describe('round 2: Before you start and End of trip only in the right trip states', () => {
    const goodFor = async (id: Types.ObjectId, path: 'checklist' | 'end-checklist', mutate?: (a: any[]) => any[]) => {
      const list = dataOf<any>(await get(driver, `/driver/trips/${id.toHexString()}/${path}`).expect(200));
      const base = goodAnswers(list.items);
      return { odometer: 5000, items: mutate ? mutate(base) : base };
    };
    const checksOf = (id: Types.ObjectId, kind: string) => context.connection.collection('tripChecks').find({ tripId: id, kind }).toArray();
    const setStatus = (id: Types.ObjectId, status: string) => context.connection.collection('trips').updateOne({ _id: id }, { $set: { status } });

    it('a re-send before departure replaces the answers but keeps the earlier submission with its override and failed items', async () => {
      const id = new Types.ObjectId();
      await context.connection.collection('trips').insertOne(tripDoc(id, 'SCHEDULED', new Types.ObjectId(driver.id)));
      const failed = await goodFor(id, 'checklist', (a) => a.map((x) => (x.label === 'Fire extinguisher in place' ? { ...x, value: 'No' } : x)));
      const first = dataOf<any>(await post(driver, `/driver/trips/${id.toHexString()}/checklist`, { ...failed, override: { reason: 'Extinguisher on its way' } }).expect(200));
      expect(first.result).toBe('OVERRIDDEN');
      await setStatus(id, 'BOARDING'); // still before departure
      const good = await goodFor(id, 'checklist');
      const second = dataOf<any>(await post(driver, `/driver/trips/${id.toHexString()}/checklist`, good).expect(200));
      expect(['PASSED', 'WARNINGS']).toContain(second.result);
      const rows = await checksOf(id, 'PRE');
      expect(rows).toHaveLength(1);
      expect(rows[0]!.history).toHaveLength(1);
      expect(rows[0]!.history[0].result).toBe('OVERRIDDEN');
      expect(rows[0]!.history[0].override.reason).toBe('Extinguisher on its way');
      expect(rows[0]!.history[0].items.find((i: any) => i.label === 'Fire extinguisher in place').state).toBe('FAIL');
    });

    it('after the bus has left, Before you start is refused and the saved record stays as it was', async () => {
      const id = new Types.ObjectId();
      await context.connection.collection('trips').insertOne(tripDoc(id, 'SCHEDULED', new Types.ObjectId(driver.id)));
      const failed = await goodFor(id, 'checklist', (a) => a.map((x) => (x.label === 'Fire extinguisher in place' ? { ...x, value: 'No' } : x)));
      await post(driver, `/driver/trips/${id.toHexString()}/checklist`, { ...failed, override: { reason: 'Going anyway' } }).expect(200);
      for (const status of ['DEPARTED', 'IN_TRANSIT', 'DELAYED', 'ARRIVED', 'CANCELLED']) {
        await setStatus(id, status);
        const res = await post(driver, `/driver/trips/${id.toHexString()}/checklist`, await goodFor(id, 'checklist')).expect(400);
        expect(messageOf(res)).toContain('can no longer be sent');
      }
      const rows = await checksOf(id, 'PRE');
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ result: 'OVERRIDDEN', override: { reason: 'Going anyway' } });
      expect(rows[0]!.history).toHaveLength(0);
    });

    it('End of trip is refused before the bus leaves and saves nothing', async () => {
      const id = new Types.ObjectId();
      await context.connection.collection('trips').insertOne(tripDoc(id, 'BOARDING', new Types.ObjectId(driver.id)));
      const body = await goodFor(id, 'end-checklist');
      const res = await post(driver, `/driver/trips/${id.toHexString()}/end-checklist`, body).expect(400);
      expect(messageOf(res)).toContain('has not left yet');
      expect(await checksOf(id, 'END')).toHaveLength(0);
      expect((await context.connection.collection('trips').findOne({ _id: id }))?.status).toBe('BOARDING');
    });

    it('End of trip is saved once the trip ended and cannot be sent twice', async () => {
      const id = new Types.ObjectId();
      await context.connection.collection('trips').insertOne(tripDoc(id, 'IN_TRANSIT', new Types.ObjectId(driver.id)));
      const body = await goodFor(id, 'end-checklist');
      const ok = dataOf<any>(await post(driver, `/driver/trips/${id.toHexString()}/end-checklist`, body).expect(200));
      expect(ok.check.kind).toBe('END');
      expect((await context.connection.collection('trips').findOne({ _id: id }))?.status).toBe('ARRIVED');
      const again = await post(driver, `/driver/trips/${id.toHexString()}/end-checklist`, { ...body, odometer: 9999 }).expect(400);
      expect(messageOf(again)).toContain('already sent');
      const rows = await checksOf(id, 'END');
      expect(rows).toHaveLength(1);
      expect(rows[0]!.odometer).toBe(5000);
    });
  });

  describe('round 3: End of trip sent twice at once, and automatic checks with missing data', () => {
    const checksOf = (id: Types.ObjectId, kind: string) => context.connection.collection('tripChecks').find({ tripId: id, kind }).toArray();
    const tripWithOwnBus = async (status = 'BOARDING') => {
      const id = new Types.ObjectId();
      await context.connection.collection('trips').insertOne({ ...tripDoc(id, status, new Types.ObjectId(driver.id)), busId: new Types.ObjectId() });
      return id;
    };
    const preBody = async (id: Types.ObjectId, mutate?: (a: any[]) => any[]) => {
      const list = dataOf<any>(await get(driver, `/driver/trips/${id.toHexString()}/checklist`).expect(200));
      const base = goodAnswers(list.items);
      return { odometer: 100, items: mutate ? mutate(base) : base, list };
    };

    it('A: two End-of-trip sheets at the same moment give one 200, one 400 and one END record', async () => {
      const id = new Types.ObjectId();
      await context.connection.collection('trips').insertOne(tripDoc(id, 'IN_TRANSIT', new Types.ObjectId(driver.id)));
      const list = dataOf<any>(await get(driver, `/driver/trips/${id.toHexString()}/end-checklist`).expect(200));
      const body = { odometer: 7000, items: goodAnswers(list.items) };
      const results = await Promise.all([
        post(driver, `/driver/trips/${id.toHexString()}/end-checklist`, body),
        post(driver, `/driver/trips/${id.toHexString()}/end-checklist`, body),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
      expect(messageOf(results.find((r) => r.status === 400)!)).toContain('already sent');
      expect(await checksOf(id, 'END')).toHaveLength(1);
      expect((await context.connection.collection('trips').findOne({ _id: id }))?.status).toBe('ARRIVED');
    });

    it('A: the database itself refuses a second END record or a second PRE record for one trip', async () => {
      const id = new Types.ObjectId();
      const base = { tripId: id, operatorId: operatorA, driverId: new Types.ObjectId(driver.id), driver: 'D', route: 'R', result: 'PASSED', items: [], warnings: [], history: [] };
      const col = context.connection.collection('tripChecks');
      await col.insertOne({ ...base, kind: 'END' });
      await col.insertOne({ ...base, kind: 'PRE' });
      await expect(col.insertOne({ ...base, kind: 'END' })).rejects.toMatchObject({ code: 11000 });
      await expect(col.insertOne({ ...base, kind: 'PRE' })).rejects.toMatchObject({ code: 11000 });
    });

    it('A (round 4): 3 and 5 simultaneous first "Before you start" sheets on 40 trips each: every send is 200, nothing is lost, one record', async () => {
      for (const sends of [3, 5]) {
        for (let n = 0; n < 40; n++) {
          const id = await tripWithOwnBus();
          const busId = (await context.connection.collection('trips').findOne({ _id: id }))!.busId;
          await context.connection.collection('bus_documents').insertOne({ busId, docType: 'RC', validTill: new Date(Date.now() + 86_400_000 * 100) });
          const { list, items } = await preBody(id);
          // every send carries a different odometer, so each one can be recognised afterwards
          const odometers = Array.from({ length: sends }, (_, k) => 1000 + k);
          const results = await Promise.all(
            odometers.map((odometer) => post(driver, `/driver/trips/${id.toHexString()}/checklist`, { odometer, items })),
          );
          expect({ trip: n, sends, statuses: results.map((r) => r.status) }).toEqual({ trip: n, sends, statuses: Array(sends).fill(200) });
          const rows = await checksOf(id, 'PRE');
          expect(rows).toHaveLength(1);
          const row = rows[0]!;
          expect(row.history).toHaveLength(sends - 1);
          const seen = [...row.history.map((h: any) => h.odometer), row.odometer].sort();
          expect(seen).toEqual(odometers);
          expect(row.history.every((h: any) => Array.isArray(h.items) && h.items.length > 0 && h.result === 'PASSED')).toBe(true);
        }
      }
    }, 180_000);

    it('A (round 4): simultaneous re-sends with an override reason keep every earlier reason and failed item', async () => {
      const id = await tripWithOwnBus();
      const busId = (await context.connection.collection('trips').findOne({ _id: id }))!.busId;
      await context.connection.collection('bus_documents').insertOne({ busId, docType: 'RC', validTill: new Date(Date.now() + 86_400_000 * 100) });
      const { items, list } = await preBody(id);
      // fail one blocking, non-locked question so that an override reason is accepted and stored
      const blocker = list.items.find((i: any) => i.type !== 'auto' && i.level === 'BLOCK' && !i.locked && i.type === 'yesno')!;
      const failed = items.map((x) => (x.id === blocker.id ? { ...x, value: blocker.bad ?? 'No' } : x));
      const first = await post(driver, `/driver/trips/${id.toHexString()}/checklist`, { odometer: 1, items: failed, override: { reason: 'Reason 0' } });
      expect(first.status).toBe(200);
      const results = await Promise.all(
        [1, 2, 3, 4].map((k) => post(driver, `/driver/trips/${id.toHexString()}/checklist`, { odometer: 1 + k, items: failed, override: { reason: `Reason ${k}` } })),
      );
      expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
      const rows = await checksOf(id, 'PRE');
      expect(rows).toHaveLength(1);
      const row = rows[0]!;
      const reasons = [...row.history.map((h: any) => h.override?.reason), row.override?.reason].sort();
      expect(reasons).toEqual(['Reason 0', 'Reason 1', 'Reason 2', 'Reason 3', 'Reason 4']);
      expect(row.history[0].override.reason).toBe('Reason 0');
      expect(row.history.every((h: any) => h.items.some((i: any) => i.state === 'FAIL'))).toBe(true);
    });

    it('licence_valid with no licence expiry date on file FAILS and blocks the start, with the plain message', async () => {
      const lonelyDriver = await seedAndSignIn(context, { roleKeys: ['DRIVER'], userType: 'DRIVER', operatorId: operatorA });
      const id = new Types.ObjectId();
      await context.connection.collection('trips').insertOne({ ...tripDoc(id, 'BOARDING', new Types.ObjectId(lonelyDriver.id)), busId });
      const list = dataOf<any>(await get(lonelyDriver, `/driver/trips/${id.toHexString()}/checklist`).expect(200));
      const licence = list.items.find((i: any) => i.id === 'licence_valid');
      expect(licence.autoResult).toEqual({ ok: false, msg: 'No licence expiry date on file. Ask your operator to add it.' });
      const res = await post(lonelyDriver, `/driver/trips/${id.toHexString()}/checklist`, { items: goodAnswers(list.items) }).expect(400);
      expect(messageOf(res)).toContain('cannot be overridden');
      const override = await post(lonelyDriver, `/driver/trips/${id.toHexString()}/checklist`, { items: goodAnswers(list.items), override: { reason: 'I know' } }).expect(400);
      expect(messageOf(override)).toContain('cannot be overridden');
      const start = await post(lonelyDriver, `/driver/trips/${id.toHexString()}/start`).expect(400);
      expect(messageOf(start)).toContain('Your driving licence is valid');
      // A licence record without any date counts as no date on file
      const crewId = new Types.ObjectId();
      await context.connection.collection('operator_crew').insertOne({ _id: crewId, userId: new Types.ObjectId(lonelyDriver.id), operatorId: operatorA });
      await context.connection.collection('crew_documents').insertOne({ crewId, docType: 'DRIVING_LICENCE' });
      const again = dataOf<any>(await get(lonelyDriver, `/driver/trips/${id.toHexString()}/checklist`).expect(200));
      expect(again.items.find((i: any) => i.id === 'licence_valid').autoResult.msg).toBe('No licence expiry date on file. Ask your operator to add it.');
    });

    it('bus_docs_valid with no bus papers with a date on file FAILS and blocks the start, with the plain message', async () => {
      const id = await tripWithOwnBus();
      const busOnly = (await context.connection.collection('trips').findOne({ _id: id }))!.busId;
      const list = dataOf<any>(await get(driver, `/driver/trips/${id.toHexString()}/checklist`).expect(200));
      expect(list.items.find((i: any) => i.id === 'bus_docs_valid').autoResult).toEqual({ ok: false, msg: 'No bus papers on file for this bus. Ask your operator to add them.' });
      const res = await post(driver, `/driver/trips/${id.toHexString()}/checklist`, { items: goodAnswers(list.items), override: { reason: 'later' } }).expect(400);
      expect(messageOf(res)).toContain('cannot be overridden');
      expect(messageOf(await post(driver, `/driver/trips/${id.toHexString()}/start`).expect(400))).toContain('Bus papers are valid');
      // a paper without a date is the same as no paper
      await context.connection.collection('bus_documents').insertOne({ busId: busOnly, docType: 'RC' });
      const undated = dataOf<any>(await get(driver, `/driver/trips/${id.toHexString()}/checklist`).expect(200));
      expect(undated.items.find((i: any) => i.id === 'bus_docs_valid').autoResult.ok).toBe(false);
      // once the operator enters a valid paper the check passes
      await context.connection.collection('bus_documents').insertOne({ busId: busOnly, docType: 'INSURANCE', validTill: new Date(Date.now() + 86_400_000 * 50) });
      const fixed = dataOf<any>(await get(driver, `/driver/trips/${id.toHexString()}/checklist`).expect(200));
      expect(fixed.items.find((i: any) => i.id === 'bus_docs_valid').autoResult).toMatchObject({ ok: true, msg: 'Papers on file and valid' });
    });

    it('valid data behaves as before: valid licence and papers pass, an expired licence and expired papers fail with the old messages', async () => {
      const id = new Types.ObjectId();
      await context.connection.collection('trips').insertOne(tripDoc(id, 'SCHEDULED', new Types.ObjectId(driver.id)));
      const list = dataOf<any>(await get(driver, `/driver/trips/${id.toHexString()}/checklist`).expect(200));
      expect(list.items.find((i: any) => i.id === 'licence_valid').autoResult).toMatchObject({ ok: true });
      expect(list.items.find((i: any) => i.id === 'licence_valid').autoResult.msg).toContain('Valid till');
      expect(list.items.find((i: any) => i.id === 'bus_docs_valid').autoResult).toEqual({ ok: true, msg: 'Papers on file and valid' });
      const expiredBus = new Types.ObjectId();
      await context.connection.collection('bus_documents').insertOne({ busId: expiredBus, docType: 'PERMIT', docName: 'Permit', validTill: new Date(Date.now() - 86_400_000) });
      const id2 = new Types.ObjectId();
      await context.connection.collection('trips').insertOne({ ...tripDoc(id2, 'SCHEDULED', new Types.ObjectId(driver.id)), busId: expiredBus });
      const l2 = dataOf<any>(await get(driver, `/driver/trips/${id2.toHexString()}/checklist`).expect(200));
      expect(l2.items.find((i: any) => i.id === 'bus_docs_valid').autoResult).toEqual({ ok: false, msg: 'Expired: Permit. Upload the new copy.' });
    });

    it('location_on is a question the driver answers: Yes passes, No or no answer blocks, and it cannot be overridden', async () => {
      const id = await tripWithOwnBus();
      const busOnly = (await context.connection.collection('trips').findOne({ _id: id }))!.busId;
      await context.connection.collection('bus_documents').insertOne({ busId: busOnly, docType: 'RC', validTill: new Date(Date.now() + 86_400_000 * 50) });
      const { list } = await preBody(id);
      const loc = list.items.find((i: any) => i.id === 'location_on');
      expect(loc).toMatchObject({ type: 'yesno', bad: 'No', locked: true, level: 'BLOCK', label: 'Location sharing is on' });
      expect(loc.autoResult).toBeUndefined();
      expect(loc.hint).toBe('Is location sharing on? Switch it on in your phone settings, then answer Yes.');
      const full = goodAnswers(list.items);
      expect(full.some((a) => a.id === 'location_on' && a.value === 'Yes')).toBe(true);
      const unanswered = await post(driver, `/driver/trips/${id.toHexString()}/checklist`, { items: full.filter((a) => a.id !== 'location_on') }).expect(400);
      expect(messageOf(unanswered)).toContain('Location sharing is on');
      const no = await post(driver, `/driver/trips/${id.toHexString()}/checklist`, { items: full.map((a) => (a.id === 'location_on' ? { ...a, value: 'No' } : a)), override: { reason: 'later' } }).expect(400);
      expect(messageOf(no)).toContain('cannot be overridden');
      expect(messageOf(await post(driver, `/driver/trips/${id.toHexString()}/start`).expect(400))).toContain('Location sharing is on');
      const ok = dataOf<any>(await post(driver, `/driver/trips/${id.toHexString()}/checklist`, { items: full }).expect(200));
      expect(ok.items.find((i: any) => i.id === 'location_on')).toMatchObject({ state: 'PASS', value: 'Yes' });
      expect((dataOf<any>(await post(driver, `/driver/trips/${id.toHexString()}/start`).expect(200))).status).toBe('IN_TRANSIT');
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

  // ---------------------------------------------------------------- coverage (R13): every remaining endpoint
  describe('coverage: report types, questions, order, trip-check records and draft updates', () => {
    const reportByName = (rules: any, name: string) => rules.reports.find((r: any) => r.name === name);

    it('admin: adds a report type, switches it off and on, adds, orders and removes questions, then removes it', async () => {
      await post(support, '/admin/driver-rules/defaults/reports', { name: 'Fuel log' }).expect(403);
      const noName = await post(admin, '/admin/driver-rules/defaults/reports', { name: '' }).expect(400);
      expect(JSON.stringify(noName.body)).toContain('Report name is required');

      const created = dataOf<any>(await post(admin, '/admin/driver-rules/defaults/reports', { name: 'Fuel log', freq: 'WEEKLY', dueDay: 'Mon', dueTime: '10:00' }).expect(200));
      const rt = reportByName(created, 'Fuel log');
      expect(rt).toMatchObject({ freq: 'WEEKLY', active: true });

      const off = dataOf<any>(await patch(admin, `/admin/driver-rules/defaults/reports/${rt.id}/active`).expect(200));
      expect(reportByName(off, 'Fuel log').active).toBe(false);
      const on = dataOf<any>(await patch(admin, `/admin/driver-rules/defaults/reports/${rt.id}/active`).expect(200));
      expect(reportByName(on, 'Fuel log').active).toBe(true);

      await post(admin, `/admin/driver-rules/defaults/reports/${rt.id}/questions`, { label: '' }).expect(400);
      await post(admin, `/admin/driver-rules/defaults/reports/${rt.id}/questions`, { label: 'Litres filled', type: 'number', required: true }).expect(200);
      const two = dataOf<any>(await post(admin, `/admin/driver-rules/defaults/reports/${rt.id}/questions`, { label: 'Pump receipt', type: 'photo' }).expect(200));
      const fields = reportByName(two, 'Fuel log').fields;
      const litres = fields.find((f: any) => f.label === 'Litres filled');
      const receipt = fields.find((f: any) => f.label === 'Pump receipt');
      expect(litres.required).toBe(true);

      const reordered = dataOf<any>(
        await patch(admin, `/admin/driver-rules/defaults/reports/${rt.id}/questions/order`, { questionIds: [receipt.id, litres.id] }).expect(200),
      );
      const order = reportByName(reordered, 'Fuel log').fields.map((f: any) => f.id);
      expect(order.indexOf(receipt.id)).toBeLessThan(order.indexOf(litres.id));

      const withoutReceipt = dataOf<any>(await del(admin, `/admin/driver-rules/defaults/reports/${rt.id}/questions/${receipt.id}`).expect(200));
      expect(reportByName(withoutReceipt, 'Fuel log').fields.some((f: any) => f.id === receipt.id)).toBe(false);

      const gone = dataOf<any>(await del(admin, `/admin/driver-rules/defaults/reports/${rt.id}`).expect(200));
      expect(reportByName(gone, 'Fuel log')).toBeUndefined();
      await patch(admin, '/admin/driver-rules/defaults/reports/nope/active').expect((r) => expect([400, 404]).toContain(r.status));
    });

    it('admin: reorders the Before-the-trip defaults, and support is refused', async () => {
      const rules = dataOf<any>(await get(admin, '/admin/driver-rules').expect(200));
      const ids = rules.pre.map((i: any) => i.id);
      const reversed = [...ids].reverse();
      await patch(support, '/admin/driver-rules/defaults/order', { kind: 'pre', itemIds: reversed }).expect(403);
      const after = dataOf<any>(await patch(admin, '/admin/driver-rules/defaults/order', { kind: 'pre', itemIds: reversed }).expect(200));
      expect(after.pre.map((i: any) => i.id)).toEqual(reversed);
      await patch(admin, '/admin/driver-rules/defaults/order', { kind: 'pre', itemIds: ids }).expect(200);
    });

    it('operator: adds, edits, switches off and removes its own report type and questions; another operator is unaffected', async () => {
      await post(viewerA, '/client/driver-rules/reports', { name: 'Toll receipts' }).expect(403);
      const created = dataOf<any>(await post(ownerA, '/client/driver-rules/reports', { name: 'Toll receipts', freq: 'EVENT' }).expect(200));
      const rt = reportByName(created, 'Toll receipts');
      const renamed = dataOf<any>(await patch(ownerA, `/client/driver-rules/reports/${rt.id}`, { name: 'Toll and parking receipts' }).expect(200));
      expect(reportByName(renamed, 'Toll and parking receipts')).toBeDefined();
      const off = dataOf<any>(await patch(ownerA, `/client/driver-rules/reports/${rt.id}/active`).expect(200));
      expect(reportByName(off, 'Toll and parking receipts').active).toBe(false);
      const q = dataOf<any>(await post(ownerA, `/client/driver-rules/reports/${rt.id}/questions`, { label: 'Amount paid', type: 'number' }).expect(200));
      expect(reportByName(q, 'Toll and parking receipts').fields.some((f: any) => f.label === 'Amount paid')).toBe(true);

      const b = dataOf<any>(await get(ownerB, '/client/driver-rules').expect(200));
      expect(reportByName(b, 'Toll and parking receipts')).toBeUndefined();
      await patch(ownerB, `/client/driver-rules/reports/${rt.id}`, { name: 'Hijack' }).expect((r) => expect([400, 404]).toContain(r.status));

      const gone = dataOf<any>(await del(ownerA, `/client/driver-rules/reports/${rt.id}`).expect(200));
      expect(reportByName(gone, 'Toll and parking receipts')).toBeUndefined();
    });

    it('operator: reorders its own checklist, and a view-only user is refused', async () => {
      const rules = dataOf<any>(await get(ownerA, '/client/driver-rules').expect(200));
      const reversed = rules.end.map((i: any) => i.id).reverse();
      await patch(viewerA, '/client/driver-rules/order', { kind: 'end', itemIds: reversed }).expect(403);
      const after = dataOf<any>(await patch(ownerA, '/client/driver-rules/order', { kind: 'end', itemIds: reversed }).expect(200));
      expect(after.end.map((i: any) => i.id)).toEqual(reversed);
    });

    it('trip-check records open for the admin and for the owner; another operator and bad ids get 404', async () => {
      const list = dataOf<any>(await get(admin, '/admin/trip-checks').expect(200));
      const rows = Array.isArray(list) ? list : list.items ?? list.rows ?? list.data;
      expect(rows.length).toBeGreaterThan(0);
      const id = rows[0].id ?? rows[0]._id;
      const one = dataOf<any>(await get(admin, `/admin/trip-checks/${id}`).expect(200));
      expect(['PRE', 'END']).toContain(one.kind);
      expect(String(one.operatorId)).toBe(operatorA.toHexString());
      await get(customer, `/admin/trip-checks/${id}`).expect(403);
      await get(ownerA, `/admin/trip-checks/${id}`).expect(403);

      const own = dataOf<any>(await get(ownerA, `/client/trip-checks/${id}`).expect(200));
      expect(own.id).toBe(String(id));
      await get(ownerB, `/client/trip-checks/${id}`).expect(404);
      await get(ownerA, '/client/trip-checks/not-an-id').expect(404);
      await get(admin, '/admin/trip-checks/000000000000000000000001').expect(404);
    });

    it('events reach the outbox: started with a warning, started past an overridden check, and the report reminders', async () => {
      const warnId = new Types.ObjectId();
      const overId = new Types.ObjectId();
      await context.connection.collection('trips').insertMany([
        tripDoc(warnId, 'SCHEDULED', new Types.ObjectId(driver.id)),
        tripDoc(overId, 'SCHEDULED', new Types.ObjectId(driver.id)),
      ]);
      const withItems = dataOf<any>(
        await post(ownerA, '/client/driver-rules/items', { kind: 'pre', label: 'Wipers work', type: 'yesno', level: 'WARN', scope: 'ALL' }).expect(200),
      );
      const wipers = withItems.pre.find((i: any) => i.label === 'Wipers work').id;
      const withBlock = dataOf<any>(
        await post(ownerA, '/client/driver-rules/items', { kind: 'pre', label: 'Spare tyre on board', type: 'yesno', level: 'BLOCK', scope: 'ALL' }).expect(200),
      );
      const spare = withBlock.pre.find((i: any) => i.label === 'Spare tyre on board').id;

      const listW = dataOf<any>(await get(driver, `/driver/trips/${warnId.toHexString()}/checklist`).expect(200));
      const answersW = goodAnswers(listW.items).map((a) => (a.id === wipers ? { ...a, value: 'No' } : a));
      const warned = dataOf<any>(await post(driver, `/driver/trips/${warnId.toHexString()}/checklist`, { items: answersW }).expect(200));
      expect(warned.result).toBe('WARNINGS');

      const listO = dataOf<any>(await get(driver, `/driver/trips/${overId.toHexString()}/checklist`).expect(200));
      const answersO = goodAnswers(listO.items).map((a) => (a.id === spare ? { ...a, value: 'No' } : a));
      const overridden = dataOf<any>(
        await post(driver, `/driver/trips/${overId.toHexString()}/checklist`, { items: answersO, override: { reason: 'Spare is at the next depot, 20 km on' } }).expect(200),
      );
      expect(overridden.result).toBe('OVERRIDDEN');

      const outbox = context.connection.collection('outbox_events');
      const warnEvent = await outbox.findOne({ type: 'trip-check.warning', aggregateId: String(warned._id ?? warned.id) });
      expect(warnEvent?.payload).toMatchObject({ tripId: warnId.toHexString(), operatorId: operatorA.toHexString() });
      const overEvent = await outbox.findOne({ type: 'trip-check.override', aggregateId: String(overridden._id ?? overridden.id) });
      expect(overEvent?.payload).toMatchObject({ tripId: overId.toHexString(), reason: 'Spare is at the next depot, 20 km on' });
      expect(await context.connection.collection('audit_logs').countDocuments({ action: 'trip-check.started-with-override' })).toBeGreaterThan(0);
      expect(await outbox.countDocuments({ type: 'report.reminder' })).toBeGreaterThanOrEqual(2); // admin "Tell the operator" and owner "Remind the driver"
    });

    it('PATCH /driver/reports/:id updates that draft only; another driver, an unknown id or a changed date are refused', async () => {
      const weekPeriod = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
      const draft = dataOf<any>(
        await post(driver, '/driver/reports', { typeId: 'incident', period: weekPeriod, submit: false, answers: {}, files: {} }).expect(200),
      );
      const draftId = draft._id ?? draft.id;
      const body = { typeId: 'incident', period: weekPeriod, submit: false, answers: { what: 'Tyre puncture near Kurnool' }, files: {} };
      const updated = dataOf<any>(await patch(driver, `/driver/reports/${draftId}`, body).expect(200));
      expect(String(updated._id ?? updated.id)).toBe(String(draftId));
      expect(updated.answers.what).toBe('Tyre puncture near Kurnool');

      await patch(otherDriver, `/driver/reports/${draftId}`, body).expect(404);
      await patch(driver, '/driver/reports/000000000000000000000001', body).expect(404);
      const moved = await patch(driver, `/driver/reports/${draftId}`, { ...body, period: period }).expect(400);
      expect(messageOf(moved)).toContain('cannot be changed');
      await patch(ownerA, `/driver/reports/${draftId}`, body).expect(403);
    });
  });
});
