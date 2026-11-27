import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Types } from 'mongoose';
import { BUNDLED_CATALOGUE } from '../../translations/bundled-catalogue.generated';
import {
  AssistantChatService,
  AssistantToolRegistry,
  GroqChatClient,
} from '../assistant_chat.service';
import { developmentAnswer } from '../assistant_development';
import {
  AssistantTexts,
  type TextTable,
  bundledLookup,
  bundledVariants,
  fill,
  lookupOf,
} from '../assistant_texts';

/*
 * Task: the development assistant answers in all 8 languages. Its fixed sentences come from the
 * translation files (assistant* keys of the shared ARB, through the backend catalogue), never
 * from machine translation; a language without a text answers in English. The routing (which
 * language's text is used) is tested with fake tables, because the bundled files have no
 * reviewed or draft text for these keys yet.
 */

const LANGUAGES = ['hi', 'te', 'kn', 'ta', 'ml', 'mr', 'bn'] as const;
const SHARED = BUNDLED_CATALOGUE.shared as Readonly<Record<string, TextTable>>;
const ENGLISH = SHARED.en!;
const assistantKeys = Object.keys(ENGLISH).filter((key) => key.startsWith('assistant'));

/** A table per language whose texts name their language, so the routing is visible. */
const marked = (language: string): TextTable =>
  Object.fromEntries(assistantKeys.map((key) => [key, `[${language}] ${ENGLISH[key]!}`]));

/** Every `t('assistant…')` key the backend uses. */
function usedKeys(): string[] {
  const roots = ['src/modules/chatbot', 'src/modules/whatsapp'];
  const keys = new Set<string>();
  for (const root of roots) {
    for (const file of readdirSync(root)) {
      if (!file.endsWith('.ts')) continue;
      const source = readFileSync(join(root, file), 'utf8');
      for (const match of source.matchAll(/['"](assistant(?:Dev|Whatsapp)[A-Za-z]+)['"]/g)) {
        keys.add(match[1]!);
      }
    }
  }
  return [...keys];
}

describe('assistant texts from the translation files', () => {
  it('every key the backend uses has English text in the shared ARB', () => {
    const used = usedKeys();
    expect(used.length).toBeGreaterThan(20);
    for (const key of used) {
      expect(ENGLISH[key]?.trim()).toBeTruthy();
    }
  });

  it('a language with a text uses it; a missing or blank text falls back to English', () => {
    for (const language of LANGUAGES) {
      const t = lookupOf(language, { english: ENGLISH, language: marked(language) });
      expect(t('assistantDevNoUnread')).toBe(`[${language}] You have no unread notifications.`);
      const gaps = lookupOf(language, {
        english: ENGLISH,
        language: { assistantDevNoUnread: '   ' },
      });
      expect(gaps('assistantDevNoUnread')).toBe('You have no unread notifications.');
      expect(gaps('assistantDevFullAccess')).toBe('You have full access.');
    }
  });

  it('fills the placeholders and keeps unknown ones', () => {
    expect(
      fill('You are {name} ({accountType}).', { name: 'Priya', accountType: 'CUSTOMER' }),
    ).toBe('You are Priya (CUSTOMER).');
    expect(fill('Hello {who}', {})).toBe('Hello {who}');
  });

  it('the bundled files have no assistant text in other languages yet: English is used, never a guess', () => {
    for (const language of LANGUAGES) {
      for (const key of assistantKeys) {
        const own = SHARED[language]?.[key];
        expect(bundledLookup(language)(key)).toBe(own ?? ENGLISH[key]);
      }
    }
    expect(bundledVariants('assistantDevAskDelayReason')).toContain(
      ENGLISH.assistantDevAskDelayReason,
    );
  });

  it("staff overrides of the Translations editor are laid over the language's texts", async () => {
    const translations = {
      changesSince: jest.fn((_ns: string, language: string) =>
        Promise.resolve({
          changes:
            language === 'ta'
              ? [
                  { key: 'assistantDevFullAccess', text: '[ta reviewed] full access', version: 2 },
                  { key: 'assistantDevNoUnread', text: null, version: 3 },
                  { key: 'commonOk', text: 'not an assistant key', version: 4 },
                ]
              : [],
        }),
      ),
    };
    const texts = new AssistantTexts(translations as never);
    const t = await texts.forLanguage('ta');
    expect(t('assistantDevFullAccess')).toBe('[ta reviewed] full access');
    // A removed override (null) leaves the bundled Tamil text (English when Tamil has none)
    expect(t('assistantDevNoUnread')).toBe(
      SHARED.ta?.assistantDevNoUnread ?? ENGLISH.assistantDevNoUnread,
    );
    // An unknown language is English
    expect((await texts.forLanguage('xx'))('assistantDevFullAccess')).toBe('You have full access.');
  });
});

describe('the development assistant in all 8 languages', () => {
  const turn = (
    text: string,
    language: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }> = [],
  ) => ({
    text,
    history,
    has: (name: string) => name === 'propose_report_delay',
    call: (name: string, args: Record<string, unknown> = {}) =>
      Promise.resolve({ proposed: `${name} ${JSON.stringify(args)}` }),
    t: lookupOf(language, {
      english: ENGLISH,
      language: language === 'en' ? undefined : marked(language),
    }),
  });

  it.each(['en', ...LANGUAGES])('asks and proposes with the sentences of %s', async (language) => {
    const prefix = language === 'en' ? '' : `[${language}] `;
    expect(await developmentAnswer(turn('report delay', language))).toBe(
      `${prefix}${ENGLISH.assistantDevAskDelayMinutes!}`,
    );
    const asked = await developmentAnswer(turn('report 30 min delay', language));
    expect(asked).toBe(`${prefix}${ENGLISH.assistantDevAskDelayReason!}`);
    // The answer to the question asked in that language is understood
    const proposed = await developmentAnswer(
      turn('flat tyre', language, [
        { role: 'user', content: 'report 30 min delay' },
        { role: 'assistant', content: asked! },
      ]),
    );
    expect(proposed?.startsWith(`${prefix}I can do this: propose_report_delay`)).toBe(true);
  });

  it('on WhatsApp the proposal says to reply, not to confirm on screen', async () => {
    const answer = await developmentAnswer({
      ...turn('report 30 min delay, traffic jam', 'en'),
      t: bundledLookup('en'),
      channel: 'WHATSAPP',
    });
    expect(answer).toContain('Nothing changes until you confirm');
    expect(answer).not.toContain('on screen');
  });
});

describe('the chat service routes the language to the texts', () => {
  function build(tables: Record<string, TextTable>) {
    const registry = new AssistantToolRegistry();
    const texts = {
      forLanguage: (language: string) =>
        Promise.resolve(lookupOf(language, { english: ENGLISH, language: tables[language] })),
    };
    return new AssistantChatService(
      { create: () => Promise.resolve({ _id: new Types.ObjectId() }) } as never,
      {} as never,
      {
        effective: () =>
          Promise.resolve({ enabled: true, values: { provider: 'development' }, sources: {} }),
      } as never,
      {
        forActor: () =>
          Promise.resolve({
            permissions: new Set<string>(),
            roleKeys: ['CUSTOMER'],
            hasWildcard: false,
          }),
      } as never,
      {
        key: (...parts: string[]) => parts.join(':'),
        hit: () => Promise.resolve({ allowed: true, retryAfterSeconds: 0 }),
      } as never,
      registry,
      new GroqChatClient(),
      { findById: () => Promise.resolve({ name: 'Priya', preferredLanguage: 'en' }) } as never,
      {} as never,
      undefined,
      undefined,
      texts as never,
    );
  }
  const actor = { userId: new Types.ObjectId().toHexString(), userType: 'CUSTOMER' } as never;
  const tables = Object.fromEntries(LANGUAGES.map((language) => [language, marked(language)]));

  it.each([
    ['hi', 'मेरी बस कहाँ है'],
    ['te', 'నా బస్సు ఎక్కడ ఉంది'],
    ['kn', 'ನನ್ನ ಬಸ್ ಎಲ್ಲಿದೆ'],
    ['ta', 'என் பஸ் எங்கே'],
    ['ml', 'എന്റെ ബസ് എവിടെ'],
    ['bn', 'আমার বাস কোথায়'],
  ])('a message in %s script is answered with the %s texts', async (language, question) => {
    const result = await build(tables).chat(actor, {
      messages: [{ role: 'user', content: question }],
    });
    expect(result.language).toBe(language);
    expect(result.reply).toBe(`[${language}] ${ENGLISH.assistantDevHelp!}`);
  });

  it('Devanagari with a Marathi app is Marathi; Latin script follows the app language', async () => {
    const service = build(tables);
    const marathi = await service.chat(actor, {
      messages: [{ role: 'user', content: 'माझी बस कुठे आहे' }],
      language: 'mr',
    });
    expect(marathi.reply).toBe(`[mr] ${ENGLISH.assistantDevHelp!}`);
    const latin = await service.chat(actor, {
      messages: [{ role: 'user', content: 'hello' }],
      language: 'ta',
    });
    expect(latin.reply).toBe(`[ta] ${ENGLISH.assistantDevHelp!}`);
  });

  it('a language without texts answers in English', async () => {
    const result = await build({}).chat(actor, {
      messages: [{ role: 'user', content: 'నా బస్సు ఎక్కడ ఉంది' }],
    });
    expect(result.language).toBe('te');
    expect(result.reply).toBe(ENGLISH.assistantDevHelp);
  });
});
