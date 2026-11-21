/* eslint-disable max-lines -- one journey: keys, signatures, the seat race, wallet, refunds and webhooks share one seeded trip */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
import { createHmac, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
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
import { seedAndSignIn } from '../../rbac/tests/rbac-e2e.harness';
import { signRequest } from '../../api-clients/api_clients_core.service';
import { PartnerWebhooksCoreService } from '../../partner-webhooks/partner_webhooks_core.service';
import { RefundsAdminService } from '../../refunds/refunds_admin_manage.service';

const API = '/api/v1';

interface Key {
  keyId: string;
  secret: string;
  id: string;
}

describe('Partner API e2e (abra_partner_api_test)', () => {
  let context: AuthTestContext;
  let admin: { tokens: Tokens };
  let operator: { tokens: Tokens };
  let customer: { tokens: Tokens };
  let customer2: { tokens: Tokens };
  const operatorId = new Types.ObjectId();
  const tripId = new Types.ObjectId();
  let partnerA = '';
  let partnerB = '';
  let keyA: Key;
  let keyB: Key;
  let received: Array<{ headers: Record<string, string | string[] | undefined>; body: string }> =
    [];
  let answerWith = 200;
  let server: Server;
  let hookUrl = '';

  const seats = () => context.connection.collection('seat_inventory');
  const passenger = (seatId: string) => ({
    seatId,
    name: `Traveller ${seatId}`,
    age: 34,
    gender: 'MALE',
  });
  const contact = { mobile: '9876501234', email: 'traveller@example.com' };

  /** A signed partner call, exactly as a partner server would make it. */
  function call(
    key: Key,
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    extra: Record<string, string> = {},
    ip?: string,
  ) {
    const raw = body === undefined ? '' : JSON.stringify(body);
    const timestamp = extra['x-abra-timestamp'] ?? String(Math.floor(Date.now() / 1000));
    const full = `${API}${path}`;
    const nonce = extra['x-abra-nonce'] ?? randomBytes(12).toString('hex');
    const signature =
      extra['x-abra-signature'] ?? signRequest(key.secret, timestamp, nonce, method, full, raw);
    const agent = client(context, ip);
    const req = (method === 'GET' ? agent.get(full) : agent.post(full))
      .set('x-abra-key', extra['x-abra-key'] ?? key.keyId)
      .set('x-abra-timestamp', timestamp)
      .set('x-abra-nonce', nonce)
      .set('x-abra-signature', signature);
    for (const [name, value] of Object.entries(extra))
      if (!name.startsWith('x-abra-')) req.set(name, value);
    if (body !== undefined) req.set('content-type', 'application/json').send(raw);
    return req;
  }

  const adminPost = (path: string, body: unknown = {}) =>
    client(context)
      .post(`${API}${path}`)
      .set(...bearer(admin.tokens))
      .send(body as object);
  const adminGet = (path: string) =>
    client(context)
      .get(`${API}${path}`)
      .set(...bearer(admin.tokens));

  async function newPartner(name: string, email: string): Promise<string> {
    const created = dataOf<{ id: string }>(
      await adminPost('/admin/partners', {
        companyName: name,
        contactName: 'Ravi Kumar',
        email,
        phone: '9876500000',
        useCase: 'Travel agency',
      }).expect(201),
    );
    return created.id;
  }

  async function newKey(
    partnerId: string,
    scopes: string[],
    rateLimitPerMinute?: number,
  ): Promise<Key> {
    return dataOf<Key>(
      await adminPost(`/admin/partners/${partnerId}/api-clients`, {
        name: 'Booking server',
        scopes,
        ...(rateLimitPerMinute ? { rateLimitPerMinute } : {}),
      }).expect(201),
    );
  }

  async function holdAndBook(
    key: Key,
    seatIds: string[],
  ): Promise<{ lockId: string; bookingId: string; amountPaise: number }> {
    const hold = dataOf<{ lockId: string }>(
      await call(key, 'POST', '/partner/seat-holds', {
        tripId: tripId.toHexString(),
        seatIds,
      }).expect(201),
    );
    const booking = dataOf<{ bookingId: string; amountPaise: number }>(
      await call(key, 'POST', '/partner/bookings', {
        lockId: hold.lockId,
        passengers: seatIds.map(passenger),
        contact,
      }).expect(201),
    );
    return { lockId: hold.lockId, ...booking };
  }

  const balance = async (partnerId: string) =>
    ((
      await context.connection
        .collection('partners')
        .findOne({ _id: new Types.ObjectId(partnerId) })
    )?.walletBalancePaise as number) ?? 0;

  beforeAll(async () => {
    context = await createAuthTestApp({
      MONGODB_URI: 'mongodb://localhost:27017/abra_partner_api_test?directConnection=true',
    });
    admin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    operator = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'], operatorId } as never);
    customer = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });
    customer2 = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });
    await context.connection
      .collection('refund_slabs')
      .insertOne({ hoursBefore: 0, refundPct: 80, deletedAt: null });
    await context.connection.collection('trips').insertOne({
      _id: tripId,
      operatorId,
      status: 'SCHEDULED',
      departureAt: new Date(Date.now() + 72 * 3_600_000),
      bus: { berthType: 'SEATER' },
      boardingPoints: [],
      droppingPoints: [],
      seatCounts: { total: 20, available: 20, locked: 0, booked: 0, blocked: 0 },
    });
    await seats().insertMany(
      Array.from({ length: 20 }, (_, i) => ({
        tripId,
        operatorId,
        seatNumber: String(i + 1),
        deck: 'LOWER',
        seatType: 'SEATER',
        status: 'AVAILABLE',
        pricePaise: 50_000,
      })),
    );
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')));
      req.on('end', () => {
        received.push({ headers: req.headers, body });
        res.statusCode = answerWith;
        res.end('ok');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    hookUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/abra-hooks`;
  }, 180_000);

  afterAll(async () => {
    server?.close();
    await context.close();
  }, 60_000);

  it('admin: adds partners, credits the wallet and makes keys whose secret is shown once; nobody else can', async () => {
    partnerA = await newPartner('Yatra Agents Pvt Ltd', 'ops@yatra-agents.example');
    partnerB = await newPartner('Bus Point Travels', 'it@buspoint.example');
    const dup = await adminPost('/admin/partners', {
      companyName: 'Again',
      contactName: 'Ravi',
      email: 'ops@yatra-agents.example',
      phone: '9876500000',
    }).expect(409);
    expect(errorCodeOf(dup)).toBe('ALREADY_REGISTERED');

    const credited = dataOf<any>(
      await adminPost(`/admin/partners/${partnerA}/wallet/credit`, {
        amountPaise: 300_000,
        reference: 'NEFT-UTR-88112',
      }).expect(200),
    );
    expect(credited.walletBalancePaise).toBe(300_000);
    await adminPost(`/admin/partners/${partnerB}/wallet/credit`, {
      amountPaise: 10_000,
      reference: 'NEFT-UTR-99001',
    }).expect(200);

    keyA = await newKey(partnerA, [
      'trip:read',
      'booking:create',
      'booking:read',
      'booking:cancel',
      'refund:read',
      'webhook:manage',
    ]);
    keyB = await newKey(partnerB, ['trip:read', 'booking:create', 'booking:read']);
    expect(keyA.keyId).toMatch(/^abk_[a-f0-9]{24}$/);
    expect(keyA.secret).toMatch(/^abs_/);
    const listed = dataOf<any[]>(
      await adminGet(`/admin/partners/${partnerA}/api-clients`).expect(200),
    );
    expect(listed).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain(keyA.secret);
    const stored = await context.connection
      .collection('api_clients')
      .findOne({ keyId: keyA.keyId });
    expect(JSON.stringify(stored)).not.toContain(keyA.secret);

    const audit = await context.connection
      .collection('audit_logs')
      .find({ entityType: { $in: ['partner', 'api-client'] } })
      .toArray();
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['partner.created', 'partner.wallet-credited', 'api-client.created']),
    );
    expect(JSON.stringify(audit)).not.toContain(keyA.secret);

    // Operator staff and customers never reach the admin partners pages
    await client(context)
      .get(`${API}/admin/partners`)
      .set(...bearer(operator.tokens))
      .expect(403);
    await client(context)
      .get(`${API}/admin/partners`)
      .set(...bearer(customer.tokens))
      .expect(403);
    await client(context).get(`${API}/admin/partners`).expect(401);
  });

  it('refuses unsigned, wrongly signed, stale, replayed and out-of-scope requests', async () => {
    const path = `/partner/trips/${tripId.toHexString()}/seats`;
    const ok = dataOf<any>(await call(keyA, 'GET', path).expect(200));
    expect(ok.seats).toHaveLength(20);

    await client(context).get(`${API}${path}`).expect(401);
    expect(
      errorCodeOf(
        await call(keyA, 'GET', path, undefined, { 'x-abra-signature': 'sha256=00' }).expect(401),
      ),
    ).toBe('UNAUTHENTICATED');
    // Signed with another partner's secret
    expect(errorCodeOf(await call({ ...keyA, secret: keyB.secret }, 'GET', path).expect(401))).toBe(
      'UNAUTHENTICATED',
    );
    const stale = String(Math.floor(Date.now() / 1000) - 600);
    await call(keyA, 'GET', path, undefined, { 'x-abra-timestamp': stale }).expect(401);
    // The very same signed request twice: the second is refused
    const ts = String(Math.floor(Date.now() / 1000));
    const nonce = 'replay-check-nonce-0001';
    const sig = signRequest(keyA.secret, ts, nonce, 'GET', `${API}${path}`, '');
    await call(keyA, 'GET', path, undefined, {
      'x-abra-timestamp': ts,
      'x-abra-nonce': nonce,
      'x-abra-signature': sig,
    }).expect(200);
    await call(keyA, 'GET', path, undefined, {
      'x-abra-timestamp': ts,
      'x-abra-nonce': nonce,
      'x-abra-signature': sig,
    }).expect(401);
    // Without a nonce
    await call(keyA, 'GET', path, undefined, { 'x-abra-nonce': '' }).expect(401);
    // A body changed after signing is refused
    const holdBody = { tripId: tripId.toHexString(), seatIds: ['20'] };
    const signed = signRequest(
      keyA.secret,
      ts,
      'changed-body-nonce-01',
      'POST',
      `${API}/partner/seat-holds`,
      JSON.stringify(holdBody),
    );
    await client(context)
      .post(`${API}/partner/seat-holds`)
      .set('x-abra-key', keyA.keyId)
      .set('x-abra-timestamp', ts)
      .set('x-abra-nonce', 'changed-body-nonce-01')
      .set('x-abra-signature', signed)
      .set('content-type', 'application/json')
      .send(JSON.stringify({ ...holdBody, seatIds: ['19'] }))
      .expect(401);
    // Partner B has no cancel or webhook scope
    expect(errorCodeOf(await call(keyB, 'GET', '/partner/webhooks').expect(403))).toBe(
      'SCOPE_MISSING',
    );
  });

  it('a customer and a partner asking for the same seat at the same moment: exactly one wins, every time', async () => {
    for (const seat of ['5', '6', '7', '8']) {
      const [partnerTry, customerTry] = await Promise.all([
        call(keyA, 'POST', '/partner/seat-holds', {
          tripId: tripId.toHexString(),
          seatIds: [seat],
        }),
        client(context)
          .post(`${API}/trips/${tripId.toHexString()}/seat-locks`)
          .set(...bearer(customer.tokens))
          .send({ seatIds: [seat] }),
      ]);
      const statuses = [partnerTry.status, customerTry.status].sort();
      expect(statuses).toEqual([201, 409]);
      const loser = partnerTry.status === 409 ? partnerTry : customerTry;
      expect(errorCodeOf(loser)).toBe('SEAT_NOT_AVAILABLE');
      const row = await seats().findOne({ tripId, seatNumber: seat });
      expect(row?.status).toBe('LOCKED');
    }
    // A seat held by a partner cannot be taken by a customer, and the other way round
    await call(keyA, 'POST', '/partner/seat-holds', {
      tripId: tripId.toHexString(),
      seatIds: ['9'],
    }).expect(201);
    await client(context)
      .post(`${API}/trips/${tripId.toHexString()}/seat-locks`)
      .set(...bearer(customer2.tokens))
      .send({ seatIds: ['9'] })
      .expect(409);
    await client(context)
      .post(`${API}/trips/${tripId.toHexString()}/seat-locks`)
      .set(...bearer(customer2.tokens))
      .send({ seatIds: ['10'] })
      .expect(201);
    await call(keyB, 'POST', '/partner/seat-holds', {
      tripId: tripId.toHexString(),
      seatIds: ['10'],
    }).expect(409);
    // Two holds of the same partner on one trip stand side by side (it books for many travellers)
    const seat9 = await seats().findOne({ tripId, seatNumber: '9' });
    expect(seat9?.status).toBe('LOCKED');
  });

  it('books, pays from the wallet once and confirms; a short wallet charges nothing', async () => {
    const before = await balance(partnerA);
    const booked = await holdAndBook(keyA, ['1', '2']);
    // 2 x Rs 500 operator fare (no commission rule) + 5% GST + the standard fee: worked out by the server
    expect(booked.amountPaise).toBeGreaterThanOrEqual(100_000);
    const confirmed = dataOf<any>(
      await call(keyA, 'POST', `/partner/bookings/${booked.bookingId}/confirm`).expect(200),
    );
    expect(confirmed.status).toBe('CONFIRMED');
    expect(await balance(partnerA)).toBe(before - booked.amountPaise);
    expect((await seats().findOne({ tripId, seatNumber: '1' }))?.status).toBe('BOOKED');
    // Again: same answer, charged once
    await call(keyA, 'POST', `/partner/bookings/${booked.bookingId}/confirm`).expect(200);
    expect(await balance(partnerA)).toBe(before - booked.amountPaise);
    const payments = await context.connection
      .collection('payments')
      .find({ bookingId: new Types.ObjectId(booked.bookingId) })
      .toArray();
    expect(payments).toHaveLength(1);
    expect(payments[0]?.gateway).toBe('PARTNER_WALLET');
    expect(payments[0]?.amountPaise).toBe(booked.amountPaise);
    const ledger = dataOf<any>(await call(keyA, 'GET', '/partner/wallet').expect(200));
    expect(ledger.balancePaise).toBe(before - booked.amountPaise);
    expect(ledger.entries[0]).toMatchObject({
      type: 'DEBIT',
      amountPaise: booked.amountPaise,
      bookingId: booked.bookingId,
    });
    const row = await context.connection
      .collection('bookings')
      .findOne({ _id: new Types.ObjectId(booked.bookingId) });
    expect(row?.channel).toBe('PARTNER_API');
    expect(String(row?.partnerId)).toBe(partnerA);
    const confirmedEvents = await context.connection
      .collection('outbox_events')
      .countDocuments({ type: 'booking.confirmed', aggregateId: booked.bookingId });
    expect(confirmedEvents).toBe(1);
    const tripRow = await context.connection.collection('trips').findOne({ _id: tripId });
    const bookedSeats = await seats().countDocuments({ tripId, status: 'BOOKED' });
    expect(tripRow?.seatCounts.booked).toBe(bookedSeats);

    // Partner B has Rs 100: the booking stays waiting, nothing is charged, the seats stay held
    const poor = await holdAndBook(keyB, ['11']);
    const short = await call(keyB, 'POST', `/partner/bookings/${poor.bookingId}/confirm`).expect(
      422,
    );
    expect(errorCodeOf(short)).toBe('PAYMENT_AMOUNT_MISMATCH');
    expect(await balance(partnerB)).toBe(10_000);
    expect((await seats().findOne({ tripId, seatNumber: '11' }))?.status).toBe('LOCKED');
    expect(
      await context.connection
        .collection('payments')
        .countDocuments({ bookingId: new Types.ObjectId(poor.bookingId) }),
    ).toBe(0);
    // Coupons are for customers only
    const hold = dataOf<{ lockId: string }>(
      await call(keyB, 'POST', '/partner/seat-holds', {
        tripId: tripId.toHexString(),
        seatIds: ['12'],
      }).expect(201),
    );
    const coupon = await call(keyB, 'POST', '/partner/bookings', {
      lockId: hold.lockId,
      passengers: [passenger('12')],
      contact,
      couponCode: 'X',
    }).expect(400);
    expect(errorCodeOf(coupon)).toBe('VALIDATION_FAILED');
  });

  it('a partner sees only its own bookings', async () => {
    const mine = dataOf<any[]>(await call(keyA, 'GET', '/partner/bookings').expect(200));
    expect(mine.length).toBeGreaterThan(0);
    const one = mine[0];
    await call(keyA, 'GET', `/partner/bookings/${one.bookingId}`).expect(200);
    expect(
      errorCodeOf(await call(keyB, 'GET', `/partner/bookings/${one.bookingId}`).expect(404)),
    ).toBe('RESOURCE_NOT_FOUND');
    await call(keyB, 'POST', `/partner/bookings/${one.bookingId}/confirm`).expect(404);
    const theirs = dataOf<any[]>(await call(keyB, 'GET', '/partner/bookings').expect(200));
    expect(theirs.every((b) => b.bookingId !== one.bookingId)).toBe(true);
    // A customer's booking is invisible to partners
    const customerBooking = await context.connection
      .collection('bookings')
      .findOne({ partnerId: { $exists: false } });
    if (customerBooking)
      await call(keyA, 'GET', `/partner/bookings/${customerBooking._id.toHexString()}`).expect(404);
  });

  it('cancel: the seat goes back on sale, the approved refund returns to the wallet, webhooks arrive signed', async () => {
    const hook = dataOf<any>(
      await call(keyA, 'POST', '/partner/webhooks', {
        url: hookUrl,
        events: ['booking.confirmed', 'booking.cancelled', 'refund.updated'],
      }).expect(201),
    );
    expect(hook.secret).toMatch(/^whsec_/);

    const booked = await holdAndBook(keyA, ['3']);
    await call(keyA, 'POST', `/partner/bookings/${booked.bookingId}/confirm`).expect(200);
    const afterPay = await balance(partnerA);

    const cancelled = dataOf<any>(
      await call(keyA, 'POST', `/partner/bookings/${booked.bookingId}/cancel`, {
        reason: 'Traveller changed plans',
      }).expect(200),
    );
    expect(cancelled.activeSeatIds).toEqual([]);
    expect(cancelled.refund.status).toBe('INITIATED');
    expect((await seats().findOne({ tripId, seatNumber: '3' }))?.status).toBe('AVAILABLE');
    const refundId = cancelled.refund.id as string;
    // Abra approves; the refund worker puts the money back in the wallet
    await adminPost(`/admin/refunds/${refundId}/approve`, {}).expect(200);
    await context.app.get(RefundsAdminService).sendDue(new Date(Date.now() + 1_000));
    const refunds = dataOf<any[]>(
      await call(keyA, 'GET', `/partner/bookings/${booked.bookingId}/refunds`).expect(200),
    );
    expect(refunds[0].status).toBe('COMPLETED');
    expect(await balance(partnerA)).toBe(afterPay + (refunds[0].amountPaise as number));
    // Sending the refund again never credits twice
    await context.app.get(RefundsAdminService).sendDue(new Date(Date.now() + 2_000));
    expect(await balance(partnerA)).toBe(afterPay + (refunds[0].amountPaise as number));
    const refundLines = await context.connection
      .collection('partner_wallet_entries')
      .countDocuments({ type: 'REFUND', bookingId: new Types.ObjectId(booked.bookingId) });
    expect(refundLines).toBe(1);

    // The worker hands each event of this booking to the webhook handler (as the outbox relay would)
    const webhooks = context.app.get(PartnerWebhooksCoreService);
    const events = await context.connection
      .collection('outbox_events')
      .find({ aggregateId: booked.bookingId })
      .toArray();
    expect(events.map((e) => e.type)).toEqual(
      expect.arrayContaining(['booking.confirmed', 'booking.cancelled']),
    );
    for (const e of events) {
      const message = {
        eventId: String(e.eventId ?? e._id),
        type: e.type,
        aggregateType: 'booking',
        aggregateId: booked.bookingId,
        occurredAt: new Date().toISOString(),
        payload: e.payload,
      };
      await webhooks.handle(message);
      await webhooks.handle(message); // a repeated event is sent once
    }
    received = [];
    const sent = await webhooks.sendDue(new Date(Date.now() + 1_000));
    expect(sent.delivered).toBeGreaterThanOrEqual(2);
    expect(sent.failed).toBe(0);
    const types = received.map((r) => r.headers['x-abra-event-type']);
    expect(new Set(types).size).toBe(types.length);
    for (const r of received) {
      const expected = createHmac('sha256', hook.secret as string)
        .update(`${String(r.headers['x-abra-timestamp'])}.${r.body}`)
        .digest('hex');
      expect(r.headers['x-abra-signature']).toBe(`sha256=${expected}`);
      const body = JSON.parse(r.body);
      expect(body.data.bookingId).toBe(booked.bookingId);
      expect(body.data).not.toHaveProperty('contactPhone');
    }

    // A partner server that is down: tried again later, then the admin can send it again
    const another = await holdAndBook(keyA, ['4']);
    await call(keyA, 'POST', `/partner/bookings/${another.bookingId}/confirm`).expect(200);
    const event = await context.connection
      .collection('outbox_events')
      .findOne({ aggregateId: another.bookingId, type: 'booking.confirmed' });
    await webhooks.handle({
      eventId: String(event?.eventId ?? event?._id),
      type: 'booking.confirmed',
      aggregateType: 'booking',
      aggregateId: another.bookingId,
      occurredAt: new Date().toISOString(),
      payload: event?.payload,
    });
    answerWith = 503;
    const failedOnce = await webhooks.sendDue(new Date(Date.now() + 1_000));
    expect(failedOnce.retrying).toBe(1);
    const delivery = await context.connection
      .collection('partner_webhook_deliveries')
      .findOne({ eventType: 'booking.confirmed', 'payload.bookingId': another.bookingId });
    expect(delivery?.status).toBe('PENDING');
    expect(delivery?.responseStatus).toBe(503);
    expect((delivery?.nextAttemptAt as Date).getTime()).toBeGreaterThan(Date.now() + 50_000);
    answerWith = 200;
    await adminPost(`/admin/webhook-deliveries/${String(delivery?._id)}/retry`).expect(200);
    const retried = await webhooks.sendDue(new Date(Date.now() + 1_000));
    expect(retried.delivered).toBe(1);
    const listed = await adminGet(
      `/admin/webhook-deliveries?partnerId=${partnerA}&status=DELIVERED`,
    ).expect(200);
    expect(listed.body.meta.total).toBeGreaterThanOrEqual(3);
  });

  it('rotating keeps the old key working for the grace period; revoking and suspending stop it at once', async () => {
    const path = `/partner/trips/${tripId.toHexString()}/seats`;
    const rotated = dataOf<Key>(
      await adminPost(`/admin/api-clients/${keyB.id}/rotate`).expect(200),
    );
    expect(rotated.keyId).not.toBe(keyB.keyId);
    await call(keyB, 'GET', path).expect(200);
    await call(rotated, 'GET', path).expect(200);
    await adminPost(`/admin/api-clients/${keyB.id}/revoke`, {
      reason: 'Rotated, old one leaked',
    }).expect(200);
    await call(keyB, 'GET', path).expect(401);
    await call(rotated, 'GET', path).expect(200);
    await adminPost(`/admin/partners/${partnerB}/status`, {
      status: 'SUSPENDED',
      reason: 'Unpaid invoice',
    }).expect(200);
    expect(errorCodeOf(await call(rotated, 'GET', path).expect(403))).toBe('PERMISSION_DENIED');
    await adminPost(`/admin/partners/${partnerB}/status`, {
      status: 'ACTIVE',
      reason: 'Paid',
    }).expect(200);
    await call(rotated, 'GET', path).expect(200);
  });

  it('enforces the per-key rate limit and records every call for API monitoring', async () => {
    const slow = await newKey(partnerA, ['trip:read'], 10);
    const path = `/partner/trips/${tripId.toHexString()}/seats`;
    for (let i = 0; i < 10; i++) await call(slow, 'GET', path).expect(200);
    const limited = await call(slow, 'GET', path).expect(429);
    expect(errorCodeOf(limited)).toBe('RATE_LIMITED');
    const monitoring = dataOf<any>(
      await adminGet(`/admin/api-monitoring?partnerId=${partnerA}`).expect(200),
    );
    const byStatus = Object.fromEntries(
      (monitoring.byStatus as any[]).map((s) => [s.statusCode, s.count]),
    );
    expect(byStatus[429]).toBe(1);
    expect(byStatus[200]).toBeGreaterThanOrEqual(10);
    expect(byStatus[401]).toBeGreaterThanOrEqual(1);
    expect(monitoring.recent[0]).toHaveProperty('route');
  });
});
