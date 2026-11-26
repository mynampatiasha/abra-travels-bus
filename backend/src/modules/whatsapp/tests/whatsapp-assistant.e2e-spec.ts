import { createHmac, randomInt } from 'node:crypto';
import request from 'supertest';
import { Types } from 'mongoose';
import { type DevelopmentWhatsAppProvider } from '../../../integrations/whatsapp/development-whatsapp.provider';
import { dataOf } from '../../authentication/tests/auth-e2e.harness';
import { AssistantTexts, bundledLookup } from '../../chatbot/assistant_texts';
import {
  API,
  type AssistantWorld,
  createAssistantWorld,
} from '../../chatbot/tests/assistant-e2e.fixture';

/**
 * The assistant on WhatsApp over HTTP, against the real application, MongoDB and Redis: Meta's
 * webhook calls are faked and signed with the app secret saved in Settings, the replies go to the
 * development WhatsApp provider (a test double that records and sends nothing). The assistant is
 * the development assistant, so answers are deterministic and come from the real tools.
 * Nothing here claims that a real WhatsApp message was sent.
 */
describe('Assistant on WhatsApp e2e (abra_whatsapp_assistant_test)', () => {
  let w: AssistantWorld;
  let provider: DevelopmentWhatsAppProvider;
  const APP_SECRET = `e2eAppSecret${randomInt(1_000_000_000)}abcdef`;
  const VERIFY_TOKEN = `abra_verify_${randomInt(1_000_000)}`;
  const PHONE_NUMBER_ID = '106540352242922';
  const annaPhone = `+9198${randomInt(10_000_000, 99_999_999)}`;
  const en = bundledLookup('en');
  let sequence = 0;

  const sign = (body: string, secret = APP_SECRET) =>
    `sha256=${createHmac('sha256', secret).update(Buffer.from(body)).digest('hex')}`;
  const payloadOf = (from: string, message: Record<string, unknown>) =>
    JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'WABA-E2E',
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                metadata: { phone_number_id: PHONE_NUMBER_ID },
                contacts: [{ wa_id: from.replace('+', ''), profile: { name: 'WhatsApp Name' } }],
                messages: [{ from: from.replace('+', ''), ...message }],
              },
            },
          ],
        },
      ],
    });
  const textFrom = (from: string, text: string, at: Date = new Date()) => {
    sequence += 1;
    return payloadOf(from, {
      id: `wamid.e2e.${Date.now()}.${sequence}`,
      timestamp: String(Math.floor(at.getTime() / 1000)),
      type: 'text',
      text: { body: text },
    });
  };
  const post = (body: string, signature: string | null = sign(body)) => {
    const call = request(w.context.server)
      .post(`${API}/webhooks/whatsapp/meta`)
      .set('Content-Type', 'application/json');
    return (signature ? call.set('X-Hub-Signature-256', signature) : call).send(body);
  };
  const say = async (from: string, text: string, at?: Date) => {
    const before = provider.textsTo(from).length;
    await post(textFrom(from, text, at)).expect(200);
    const texts = provider.textsTo(from);
    return texts.length > before ? texts.at(-1)!.text : undefined;
  };

  beforeAll(async () => {
    w = await createAssistantWorld('abra_whatsapp_assistant_test');
    provider = w.context.whatsApp as DevelopmentWhatsAppProvider;
    await w
      .api()
      .put(`${API}/settings/integrations/whatsapp`)
      .set(...w.as(w.superAdmin))
      .send({
        appSecret: APP_SECRET,
        webhookVerifyToken: VERIFY_TOKEN,
        phoneNumberId: PHONE_NUMBER_ID,
        reason: 'WhatsApp assistant e2e',
      })
      .expect(200);
    await w.setting({ values: { allowActions: true }, reason: 'WhatsApp e2e' }).expect(200);
    await w
      .db('users')
      .updateOne(
        { _id: new Types.ObjectId(w.anna.id) },
        { $set: { phone: annaPhone, phoneVerifiedAt: new Date(), name: 'Anna Traveller' } },
      );
  }, 180_000);

  afterAll(async () => {
    await w.context.close();
  }, 60_000);

  describe('webhook', () => {
    it("answers Meta's subscription check only for the saved verify token", async () => {
      const ok = await request(w.context.server)
        .get(`${API}/webhooks/whatsapp/meta`)
        .query({
          'hub.mode': 'subscribe',
          'hub.verify_token': VERIFY_TOKEN,
          'hub.challenge': '8812',
        })
        .expect(200);
      expect(ok.text).toBe('8812');
      await request(w.context.server)
        .get(`${API}/webhooks/whatsapp/meta`)
        .query({ 'hub.mode': 'subscribe', 'hub.verify_token': 'wrong', 'hub.challenge': '8812' })
        .expect(403);
    });

    it('refuses a missing or a wrong signature and stores nothing', async () => {
      const body = textFrom(annaPhone, 'my bookings');
      await post(body, null).expect(401);
      await post(body, sign(body, 'not-the-app-secret-at-all-000')).expect(401);
      await post(body, sign(body.replace('my bookings', 'my Bookings'))).expect(401);
      expect(await w.db('whatsapp_inbound_ids').countDocuments()).toBe(0);
      expect(provider.textsTo(annaPhone)).toHaveLength(0);
    });

    it('handles a repeated delivery of the same message once', async () => {
      const body = textFrom(annaPhone, 'my bookings');
      const first = await post(body).expect(200);
      expect(dataOf<{ outcomes: string[] }>(first).outcomes).toEqual(['ANSWERED']);
      const again = await post(body).expect(200);
      expect(dataOf<{ outcomes: string[] }>(again).outcomes).toEqual(['DUPLICATE']);
      expect(provider.textsTo(annaPhone)).toHaveLength(1);
      expect(provider.textsTo(annaPhone)[0]!.text).toContain(w.pnr);
    });
  });

  describe('senders', () => {
    it('a verified customer gets their own data; the log has both messages, the turns no text', async () => {
      const reply = await say(annaPhone, 'show my bookings');
      expect(reply).toContain(w.pnr);
      expect(reply).not.toContain(en('assistantWhatsappGuestNote'));
      const log = await w
        .db('messages')
        .find({ kind: 'ASSISTANT', address: annaPhone })
        .sort({ createdAt: 1 })
        .toArray();
      expect(log.some((m) => m.direction === 'INBOUND' && m.status === 'RECEIVED')).toBe(true);
      expect(log.some((m) => m.direction === undefined && m.freeText && m.status === 'SENT')).toBe(
        true,
      );
      const inbound = log.find((m) => m.direction === 'INBOUND');
      expect(String(inbound?.userId as Types.ObjectId | undefined)).toBe(w.anna.id);
      const turns = await w
        .db('assistant_turns')
        .find({ userId: new Types.ObjectId(w.anna.id), channel: 'WHATSAPP' })
        .toArray();
      expect(turns.length).toBeGreaterThan(0);
      expect(JSON.stringify(turns)).not.toContain('show my bookings');
    });

    it('an unknown number gets trip search and help only, and the sign-in note', async () => {
      const stranger = `+9197${randomInt(10_000_000, 99_999_999)}`;
      const search = await say(stranger, 'buses from Hyderabad to Bengaluru tomorrow');
      expect(search).toContain('from Hyderabad to Bengaluru');
      expect(search).toContain(en('assistantWhatsappGuestNote'));
      const bookings = await say(stranger, 'my bookings');
      expect(bookings).not.toContain(w.pnr);
      expect(bookings).toContain(en('assistantWhatsappGuestNote'));
      const turns = await w.db('assistant_turns').find({ guest: true }).toArray();
      expect(turns.flatMap((t) => t.toolsUsed as string[])).toEqual(['search_trips']);
    });

    it('a voice note is answered with "not supported yet"', async () => {
      sequence += 1;
      await post(
        payloadOf(annaPhone, {
          id: `wamid.e2e.voice.${sequence}`,
          timestamp: String(Math.floor(Date.now() / 1000)),
          type: 'audio',
          audio: { id: '1', voice: true },
        }),
      ).expect(200);
      expect(provider.textsTo(annaPhone).at(-1)!.text).toBe(
        en('assistantWhatsappVoiceNotSupported'),
      );
    });
  });

  describe('confirm by number', () => {
    it('"yes" never confirms; 1 cancels through the Cancel flow, once, audited', async () => {
      const proposal = await say(annaPhone, `cancel seat 2 of ${w.pnr}`);
      expect(proposal).toContain('Reply 1 to confirm, 2 to cancel');
      expect(proposal).toContain('Nothing changes until you confirm');
      expect(await say(annaPhone, 'yes')).toBe(en('assistantWhatsappConfirmHint'));
      expect((await w.db('bookings').findOne({ pnr: w.pnr }))?.status).toBe('CONFIRMED');

      const conversation = await w.db('whatsapp_conversations').findOne({ phone: annaPhone });
      const actionId = (conversation?.pendingActionId as Types.ObjectId).toHexString();
      const done = await say(annaPhone, '1');
      expect(done).toContain('Cancelled seat 2.');
      expect((await w.db('bookings').findOne({ pnr: w.pnr }))?.status).toBe('PARTIALLY_CANCELLED');
      expect(await say(annaPhone, '1')).toBe(en('assistantWhatsappNothingWaiting'));
      const entries = await w.audit();
      expect(
        entries.some((e) => e.action === 'assistant.action.confirmed' && e.entityId === actionId),
      ).toBe(true);
    });

    it('after the expiry a 1 changes nothing', async () => {
      const proposal = await say(annaPhone, `cancel seat 1 of ${w.pnr}`);
      expect(proposal).toContain('Reply 1 to confirm');
      const conversation = await w.db('whatsapp_conversations').findOne({ phone: annaPhone });
      const past = new Date(Date.now() - 1000);
      await w
        .db('assistant_actions')
        .updateOne(
          { _id: conversation?.pendingActionId as Types.ObjectId },
          { $set: { expiresAt: past } },
        );
      await w
        .db('whatsapp_conversations')
        .updateOne({ phone: annaPhone }, { $set: { pendingExpiresAt: past } });
      expect(await say(annaPhone, '1')).toBe(en('assistantWhatsappExpired'));
      const booking = await w.db('bookings').findOne({ pnr: w.pnr });
      const seat1 = (booking?.passengers as Array<{ seatId: string; status: string }>).find(
        (p) => p.seatId === '1',
      );
      expect(seat1?.status).toBe('ACTIVE');
    });

    it('2 declines', async () => {
      await say(annaPhone, `cancel seat 1 of ${w.pnr}`);
      expect(await say(annaPhone, '2')).toBe(en('assistantWhatsappDeclined'));
      expect(
        await w.db('assistant_actions').countDocuments({ status: 'DECLINED' }),
      ).toBeGreaterThan(0);
    });
  });

  describe('window, limits, languages', () => {
    it('outside the 24-hour window no free text is sent and nothing is decided', async () => {
      const before = provider.textsTo(annaPhone).length;
      await say(annaPhone, `cancel seat 1 of ${w.pnr}`, new Date(Date.now() - 25 * 3_600_000));
      expect(provider.textsTo(annaPhone)).toHaveLength(before);
      // No general template is set up in this suite, so nothing is sent at all (SKIPPED)
      const late = await w.db('messages').findOne({
        kind: 'ASSISTANT',
        address: annaPhone,
        freeText: { $exists: false },
        direction: { $exists: false },
      });
      expect(late).toMatchObject({ status: 'SKIPPED', subject: en('assistantWhatsappLateTitle') });
    });

    it('the per-person limit: the sentence once, then silence', async () => {
      const flooder = `+9196${randomInt(10_000_000, 99_999_999)}`;
      for (let i = 0; i < 20; i += 1) await say(flooder, `what is the refund policy? ${i}`);
      expect(await say(flooder, 'what is the refund policy? 21')).toContain(
        'You are asking too fast',
      );
      expect(await say(flooder, 'what is the refund policy? 22')).toBeUndefined();
    });

    it('the development assistant answers in the language of the message, from the translation files', async () => {
      // A staff override in the Translations editor (a marker, not a translation)
      await w
        .api()
        .put(`${API}/admin/translations/shared/te/assistantDevHelpExamples`)
        .set(...w.as(w.superAdmin))
        .send({ text: '[te marker] {examples}' })
        .expect(200);
      w.context.app.get(AssistantTexts).invalidate();
      const inApp = await w.ask(w.ben, 'నమస్కారం');
      expect(inApp.language).toBe('te');
      expect(inApp.reply.startsWith('[te marker] ')).toBe(true);
      const stranger = `+9195${randomInt(10_000_000, 99_999_999)}`;
      const onWhatsApp = await say(stranger, 'నమస్కారం');
      expect(onWhatsApp?.startsWith('[te marker] ')).toBe(true);
      // Hindi has no staff override: the bundled Hindi text (English if Hindi had none)
      const hindiStart = bundledLookup('hi')('assistantDevHelpExamples', { examples: '' }).slice(0, 20);
      expect((await w.ask(w.ben, 'नमस्ते')).reply).toContain(hindiStart);
    });
  });
});
