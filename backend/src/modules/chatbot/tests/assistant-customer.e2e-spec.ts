import { randomInt } from 'node:crypto';
import { Types } from 'mongoose';
import { dataOf } from '../../authentication/tests/auth-e2e.harness';
import {
  API,
  type AssistantWorld,
  type ChatBody,
  type Who,
  createAssistantWorld,
} from './assistant-e2e.fixture';

/**
 * The customer assistant over HTTP, against the real application, MongoDB and Redis, with the
 * development assistant (deterministic, no AI key): it calls the same tools with the same
 * permissions a model would. Checked: each tool answers from real data, another customer's booking
 * is never reachable, nothing changes until the customer confirms (then the change is made by the
 * Cancel flow and audited), the session memory, the language and the streamed answer.
 */
describe('Assistant customer e2e (abra_assistant_customer_test)', () => {
  let w: AssistantWorld;
  let anna: Who, ben: Who;
  let pnr = '',
    bookingId = '',
    tomorrow = '';
  let tomorrowTrip: Types.ObjectId;
  const api = () => w.api();
  const as = (who: Who) => w.as(who);
  const chat = (who: Who, content: string, extra: Record<string, unknown> = {}) =>
    w.chat(who, content, extra);
  const ask = (who: Who, content: string, extra: Record<string, unknown> = {}) =>
    w.ask(who, content, extra);
  const confirm = (who: Who, id: string) => w.confirm(who, id);
  const db = (name: string) => w.db(name);
  const setting = (body: object) => w.setting(body);
  const audit = () => w.audit();
  const context = () => w.context;

  beforeAll(async () => {
    w = await createAssistantWorld('abra_assistant_customer_test');
    ({ anna, ben, pnr, bookingId, tomorrow, tomorrowTrip } = w);
  }, 180_000);

  afterAll(async () => {
    await w.context.close();
  }, 60_000);

  // ===== Customer ===========================================================================

  describe('customer', () => {
    it('finds buses from one city to another on a date, from the real search', async () => {
      const result = await ask(anna, 'buses from Hyderabad to Bengaluru tomorrow');
      expect(result.toolsUsed).toEqual(['search_trips']);
      expect(result.reply).toContain(`from Hyderabad to Bengaluru on ${tomorrow}`);
      expect(result.reply).toContain('6 seats left');
    });

    it('lists my bookings and one booking, by PNR', async () => {
      const list = await ask(anna, 'show my bookings');
      expect(list.toolsUsed).toEqual(['my_bookings']);
      expect(list.reply).toContain(pnr);
      const one = await ask(anna, `booking details ${pnr}`);
      expect(one.toolsUsed).toEqual(['booking_details']);
      expect(one.reply).toContain(`Booking ${pnr}`);
      expect(one.reply).toContain('Seats: 1, 2');
    });

    it("never shows another customer's booking, even with its PNR", async () => {
      const result = await ask(ben, `booking details ${pnr}`);
      expect(result.toolsUsed).toEqual(['booking_details']);
      expect(result.reply).toContain(`No booking with PNR ${pnr} was found in your account`);
      expect(result.reply).not.toContain('Seats: 1, 2');
      const tracking = await ask(ben, `where is my bus ${pnr}?`);
      expect(tracking.reply).toContain('No booking with PNR');
      const refunds = await ask(ben, `refund status ${pnr}`);
      expect(refunds.reply).toContain('No booking with PNR');
    });

    it('says where the bus is: not live yet, then from the live position (no coordinates)', async () => {
      const before = await ask(anna, 'where is my bus?');
      expect(before.toolsUsed).toEqual(['where_is_my_bus']);
      expect(before.reply).toContain('has not shared its live location yet');
      await db('live_tracking').insertOne({
        tripId: tomorrowTrip,
        operatorId: w.operatorOne,
        busRegistration: 'KA01AB1234',
        route: { from: 'Hyderabad', to: 'Bengaluru' },
        driverName: 'Secret Driver Name',
        latitude: 17.123456,
        longitude: 78.654321,
        address: 'Outer Ring Road',
        state: 'MOVING',
        recordedAt: new Date(),
        nextStopName: 'Second Stage',
        etaMinutes: 12,
      });
      const live = await ask(anna, 'where is my bus?');
      // Times to stops come from the timetable of a running trip; this trip leaves tomorrow, so
      // there is a next stop but no time to it yet (a number sent by an app is not trusted)
      expect(live.reply).toContain('Next stop: Second Stage.');
      expect(live.reply).toContain('just now');
      expect(live.reply).toContain('Outer Ring Road');
      expect(JSON.stringify(live)).not.toContain('17.123456');
      expect(JSON.stringify(live)).not.toContain('Secret Driver Name');
    });

    it('quotes a cancellation without changing anything', async () => {
      const result = await ask(anna, `how much do I get if I cancel ${pnr}?`);
      expect(result.toolsUsed).toEqual(['cancellation_quote']);
      expect(result.reply).toContain('75%');
      expect(result.reply).toContain('Nothing has been cancelled');
      expect((await db('bookings').findOne({ pnr }))?.status).toBe('CONFIRMED');
    });

    it('gives the SOS steps and the emergency numbers, always pointing to the SOS button', async () => {
      const result = await ask(anna, 'I feel unsafe on the bus');
      expect(result.toolsUsed).toEqual(['safety_help']);
      expect(result.reply).toContain('SOS');
      expect(result.reply).toContain('112');
      expect(result.reply).toContain('cannot call for help myself');
      // Asking for help writes nothing (the settings document is the admin page's job)
      expect(await db('safety_settings').countDocuments({})).toBe(0);
    });

    it('cannot reach the tools of operators or Abra staff', async () => {
      const result = await ask(anna, `find booking ${pnr} and bookings today and refunds waiting`);
      expect(result.toolsUsed).not.toContain('find_booking');
      expect(result.toolsUsed).not.toContain('bookings_today');
      expect(result.toolsUsed).not.toContain('refunds_waiting');
    });

    it('proposes no cancellation while actions are not allowed', async () => {
      const result = await ask(anna, `cancel ${pnr}`);
      expect(result.proposals).toEqual([]);
    });
  });

  // ===== Changes need a confirmation ===========================================================

  describe('with actions allowed', () => {
    const session = `anna-session-${randomInt(1_000_000)}`;

    beforeAll(async () => {
      await setting({ values: { allowActions: true }, reason: 'assistant tools e2e' }).expect(200);
    });

    it("does not propose to cancel another customer's booking", async () => {
      const result = await ask(ben, `cancel ${pnr}`);
      expect(result.proposals).toEqual([]);
      expect(result.reply).toContain('No booking with PNR');
    });

    it('remembers the booking within one chat session, and proposes; nothing changes yet', async () => {
      await ask(anna, `booking details ${pnr}`, { sessionId: session });
      const result = await ask(anna, 'please cancel seat 1 of it', { sessionId: session });
      expect(result.toolsUsed).toEqual(['propose_cancel_booking']);
      expect(result.proposals).toHaveLength(1);
      expect(result.proposals[0]!.description).toContain(`Cancel seat 1 of booking ${pnr}`);
      expect(new Date(result.proposals[0]!.expiresAt).getTime()).toBeGreaterThan(Date.now());
      expect(result.reply).toContain('Nothing changes until you confirm');
      expect((await db('bookings').findOne({ pnr }))?.status).toBe('CONFIRMED');
      expect(
        (await db('seat_inventory').findOne({ tripId: tomorrowTrip, seatNumber: '1' }))?.status,
      ).not.toBe('AVAILABLE');
      // The memory is the person's own: Ben with the same session id has none of it
      const bens = await ask(ben, 'please cancel it', { sessionId: session });
      expect(bens.proposals).toEqual([]);
      // Never written to the database as text
      const turns = await db('assistant_turns')
        .find({ userId: new Types.ObjectId(anna.id) })
        .toArray();
      expect(JSON.stringify(turns)).not.toContain('please cancel');
      expect(turns.some((turn) => turn.rememberedMessages === 2)).toBe(true);
    });

    it('cannot be confirmed by someone else, nor after it expired', async () => {
      const first = await ask(anna, `cancel seat 2 of ${pnr}`);
      const id = first.proposals[0]!.id;
      await confirm(ben, id).expect(404);
      await db('assistant_actions').updateOne(
        { _id: new Types.ObjectId(id) },
        { $set: { expiresAt: new Date(Date.now() - 1000) } },
      );
      await confirm(anna, id).expect(404);
      expect((await db('bookings').findOne({ pnr }))?.status).toBe('CONFIRMED');
    });

    it('confirming cancels through the Cancel flow, once, with both audit entries', async () => {
      const result = await ask(anna, `cancel seat 1 of ${pnr}`);
      const id = result.proposals[0]!.id;
      const done = dataOf<{ status: string; message: string }>(await confirm(anna, id).expect(200));
      expect(done.status).toBe('DONE');
      expect(done.message).toContain('Cancelled seat 1.');
      expect(done.message).toContain('Refund');
      const booking = await db('bookings').findOne({ pnr });
      expect(booking?.status).toBe('PARTIALLY_CANCELLED');
      expect(
        (await db('seat_inventory').findOne({ tripId: tomorrowTrip, seatNumber: '1' }))?.status,
      ).toBe('AVAILABLE');
      await confirm(anna, id).expect(404);
      const entries = await audit();
      expect(
        entries.some((e) => e.action === 'assistant.action.confirmed' && e.entityId === id),
      ).toBe(true);
      expect(
        entries.some((e) => e.action === 'booking.seats-cancelled' && e.entityId === bookingId),
      ).toBe(true);
    });

    it('shows the refund status of my own cancelled seat', async () => {
      const result = await ask(anna, `refund status ${pnr}`);
      expect(result.toolsUsed).toEqual(['refund_status']);
      expect(result.reply).toMatch(new RegExp(`Refund \\S+ of ₹[\\d,.]+ for ${pnr} is initiated`));
    });

    it('two confirms at the same moment make the change once', async () => {
      const result = await ask(anna, `cancel seat 2 of ${pnr}`);
      const id = result.proposals[0]!.id;
      const [first, second] = await Promise.all([confirm(anna, id), confirm(anna, id)]);
      expect([first.status, second.status].sort()).toEqual([200, 404]);
      expect(await db('refunds').countDocuments({ bookingId: new Types.ObjectId(bookingId) })).toBe(
        2,
      );
      expect((await db('bookings').findOne({ pnr }))?.status).toBe('REFUND_PENDING'); // all seats cancelled, money due
    });

    it('forgets a session when the app asks', async () => {
      await api()
        .delete(`${API}/assistant/sessions/${session}`)
        .set(...as(anna))
        .expect(200);
      await ask(anna, 'who am i?', { sessionId: session });
      const latest = await db('assistant_turns')
        .find({ userId: new Types.ObjectId(anna.id) })
        .sort({ _id: -1 })
        .limit(1)
        .next();
      expect(latest?.rememberedMessages).toBeUndefined();
    });
  });

  // ===== Language and streaming ==============================================================

  describe('language and streaming', () => {
    it("answers in the app's language, else Accept-Language, else the person's language", async () => {
      expect((await ask(anna, 'who am i?', { language: 'hi' })).language).toBe('hi');
      const header = dataOf<ChatBody>(
        await chat(anna, 'who am i?').set('Accept-Language', 'te-IN,te;q=0.9').expect(200),
      );
      expect(header.language).toBe('te');
      await context().users.updateOne(
        { _id: new Types.ObjectId(ben.id) },
        { $set: { preferredLanguage: 'kn' } },
      );
      expect((await ask(ben, 'who am i?')).language).toBe('kn');
      const turn = await db('assistant_turns').findOne({
        userId: new Types.ObjectId(ben.id),
        language: 'kn',
      });
      expect(turn).not.toBeNull();
    });

    it('streams the answer as server-sent events, ending with the whole result', async () => {
      const response = await api()
        .post(`${API}/assistant/chat/stream`)
        .set(...as(anna))
        .send({ messages: [{ role: 'user', content: 'who am i?' }] })
        .buffer(true)
        .parse((res, callback) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => (body += chunk));
          res.on('end', () => callback(null, body));
        })
        .expect(200);
      expect(response.headers['content-type']).toContain('text/event-stream');
      const events = String(response.body)
        .split('\n\n')
        .filter(Boolean)
        .map((block) => ({
          event: /^event: (.+)$/m.exec(block)?.[1],
          data: JSON.parse(/^data: (.+)$/m.exec(block)?.[1] ?? 'null') as Record<string, unknown>,
        }));
      const deltas = events
        .filter((e) => e.event === 'delta')
        .map((e) => String(e.data.text))
        .join('');
      const done = events.find((e) => e.event === 'done')!.data as unknown as ChatBody;
      expect(deltas).toBe(done.reply);
      expect(done.reply).toContain('CUSTOMER');
      expect(done.turnId).toMatch(/^[0-9a-f]{24}$/);
    });

    it('refuses before streaming with a normal error, and checks the session id', async () => {
      await api()
        .post(`${API}/assistant/chat/stream`)
        .send({ messages: [{ role: 'user', content: 'hi' }] })
        .expect(401);
      await chat(anna, 'hi', { sessionId: 'bad id!' }).expect(400);
    });
  });
});
