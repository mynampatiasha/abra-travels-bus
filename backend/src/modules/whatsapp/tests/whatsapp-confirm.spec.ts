import { ApiException } from '../../../common/errors/api-exception';
import {
  CUSTOMER_CARE_WINDOW_MS,
  insideCustomerCareWindow,
  looksLikeYes,
  sameSecret,
  validMetaSignature,
} from '../whatsapp_inbound';
import { bundledVariants } from '../../chatbot/assistant_texts';
import { APP_SECRET, en, lastReply, setup, sign } from './whatsapp-unit.fixture';

/* Confirm by number, the 24-hour window, limits and languages (test doubles in the fixture). */

describe('WhatsApp confirm by number', () => {
  it('a proposal becomes "Reply 1 to confirm, 2 to cancel"; 1 confirms through the same service', async () => {
    const world = setup({ proposals: 1 });
    await world.say('cancel seats 1 and 2 of my booking');
    expect(lastReply(world.sent)).toContain('Reply 1 to confirm, 2 to cancel');
    const pending = world.conversations.rows.get('+919812345678')!.pendingActionId!.toHexString();
    await world.say('1');
    expect(world.confirms).toEqual([pending]);
    expect(lastReply(world.sent)).toBe('Seats 1 and 2 are cancelled.');
    // The change is no longer waiting: a second "1" does nothing
    await world.say('1');
    expect(world.confirms).toHaveLength(1);
    expect(lastReply(world.sent)).toBe(en('assistantWhatsappNothingWaiting'));
  });

  it('"yes" alone never confirms: the person is told to reply 1', async () => {
    const world = setup({ proposals: 1 });
    await world.say('cancel my booking');
    for (const word of ['yes', 'YES!', 'ok', 'haan', 'అవును', 'हाँ']) {
      await world.say(word);
      // Answered in the language the person wrote in ("అవును" gets the Telugu hint)
      expect(bundledVariants('assistantWhatsappConfirmHint')).toContain(lastReply(world.sent));
    }
    expect(lastReply(world.sent)).toBeDefined();
    expect(world.confirms).toHaveLength(0);
    expect(world.chats).toHaveLength(1);
    expect(world.conversations.rows.get('+919812345678')!.pendingActionId).toBeTruthy();
  });

  it('2 declines through the same service', async () => {
    const world = setup({ proposals: 1 });
    await world.say('cancel my booking');
    await world.say('2');
    expect(world.declines).toHaveLength(1);
    expect(world.confirms).toHaveLength(0);
    expect(lastReply(world.sent)).toBe(en('assistantWhatsappDeclined'));
  });

  it('after the expiry a 1 changes nothing', async () => {
    const world = setup({ proposals: 1 });
    await world.say('cancel my booking');
    world.conversations.rows.get('+919812345678')!.pendingExpiresAt = new Date(Date.now() - 1000);
    await world.say('1');
    expect(world.confirms).toHaveLength(0);
    expect(lastReply(world.sent)).toBe(en('assistantWhatsappExpired'));
  });

  it('an action that expired on the server side answers "expired"', async () => {
    const world = setup({
      proposals: 1,
      confirmError: new ApiException(
        'RESOURCE_NOT_FOUND',
        'That proposed change was not found or has expired.',
      ),
    });
    await world.say('cancel my booking');
    await world.say('1');
    expect(lastReply(world.sent)).toBe(en('assistantWhatsappExpired'));
  });

  it('a 1 with nothing waiting, or from an unknown number, does nothing', async () => {
    const world = setup();
    await world.say('1');
    await world.say('1', '919700000002');
    expect(world.confirms).toHaveLength(0);
    expect(world.sent.map((m) => m.body)).toEqual([
      en('assistantWhatsappNothingWaiting'),
      en('assistantWhatsappNothingWaiting'),
    ]);
  });

  it('only the first of several proposals is offered', async () => {
    const world = setup({ proposals: 2 });
    await world.say('cancel both');
    expect(lastReply(world.sent)).toContain(en('assistantWhatsappOneAtATime'));
  });
});

describe('WhatsApp 24-hour window, limits and languages', () => {
  it('free text only inside the window: a message delivered 25 hours late gets the template note', async () => {
    const world = setup({ proposals: 1 });
    await world.say('cancel my booking', undefined, new Date(Date.now() - 25 * 60 * 60_000));
    expect(world.chats).toHaveLength(0);
    expect(world.sent).toHaveLength(1);
    expect(world.sent[0]).toMatchObject({
      subject: en('assistantWhatsappLateTitle'),
      body: en('assistantWhatsappLateBody'),
    });
    expect(world.sent[0]!.freeText).toBeUndefined();
    // Nothing was decided from the late message
    expect(world.conversations.rows.get('+919812345678')!.pendingActionId ?? null).toBeNull();
  });

  it('a late "1" never confirms', async () => {
    const world = setup({ proposals: 1 });
    await world.say('cancel my booking');
    await world.say('1', undefined, new Date(Date.now() - 25 * 60 * 60_000));
    expect(world.confirms).toHaveLength(0);
  });

  it('the window rule', () => {
    const now = new Date('2026-11-22T12:00:00Z');
    expect(
      insideCustomerCareWindow(new Date(now.getTime() - CUSTOMER_CARE_WINDOW_MS + 1000), now),
    ).toBe(true);
    expect(insideCustomerCareWindow(new Date(now.getTime() - CUSTOMER_CARE_WINDOW_MS), now)).toBe(
      false,
    );
  });

  it('rate limited: the limit sentence once a minute, then silence', async () => {
    const world = setup({
      chatError: new ApiException(
        'RATE_LIMITED',
        'You are asking too fast. Wait a moment and try again.',
      ),
    });
    expect((await world.say('my bookings')).outcomes).toEqual(['RATE_LIMITED']);
    expect((await world.say('my bookings')).outcomes).toEqual(['RATE_LIMITED']);
    expect(world.sent.map((m) => m.body)).toEqual([
      'You are asking too fast. Wait a moment and try again.',
    ]);
  });

  it('the daily limit sentence is passed on in the same way', async () => {
    const daily =
      "The assistant has answered today's number of questions. It is available again tomorrow.";
    const world = setup({ chatError: new ApiException('RATE_LIMITED', daily) });
    await world.say('my bookings');
    expect(lastReply(world.sent)).toBe(daily);
  });

  it('the fixed sentences follow the script of the message, then the profile language', async () => {
    const world = setup({ language: 'kn' });
    await world.say('2');
    await world.say('నా బుకింగ్', '919700000003');
    await world.say('मेरी बुकिंग');
    // (the lookups for the assistant's own answer language come in between; the fake answers 'en')
    expect(world.languages.filter((language) => language !== 'en')).toEqual(['kn', 'te', 'hi']);
  });

  it('yes-words and secrets helpers', () => {
    expect(looksLikeYes('Yes please cancel the other one')).toBe(false);
    expect(looksLikeYes('confirm.')).toBe(true);
    expect(sameSecret('a', 'a')).toBe(true);
    expect(sameSecret('a', 'b')).toBe(false);
    expect(sameSecret(undefined, 'b')).toBe(false);
    expect(validMetaSignature(Buffer.from('{}'), sign('{}'), APP_SECRET)).toBe(true);
    expect(validMetaSignature(undefined, sign('{}'), APP_SECRET)).toBe(false);
  });
});
