import { Injectable, Optional } from '@nestjs/common';
import { BUNDLED_CATALOGUE } from '../translations/bundled-catalogue.generated';
import {
  TRANSLATION_LANGUAGES,
  type TranslationLanguage,
  TranslationsService,
} from '../translations/translations.service';

/*
 * The assistant's own fixed sentences (development answers, the assistant on WhatsApp) in the
 * person's language. They come from the shared ARB file (`assistant…` keys of
 * packages/shared_localization/l10n/app_<lang>.arb), copied into the backend catalogue by
 * `translation_pack.py backend-catalogue`, with the staff overrides of the admin Translations
 * editor laid over them. A key with no text in the language uses English. Nothing is ever
 * machine translated here.
 */

/** Every assistant key (the English catalogue is the reference). */
export type AssistantTextKey = string & { readonly __assistantText?: never };

/** key -> text of one language; `undefined` when the language has no text for it. */
export type TextTable = Readonly<Record<string, string | undefined>>;

export type AssistantTextLookup = (
  key: AssistantTextKey,
  params?: Readonly<Record<string, string | number>>,
) => string;

const SHARED = BUNDLED_CATALOGUE.shared as Readonly<Record<string, TextTable>>;

function isLanguage(code: string): code is TranslationLanguage {
  return (TRANSLATION_LANGUAGES as readonly string[]).includes(code);
}

/** `{name}` placeholders filled in; an unknown placeholder is left as it is. */
export function fill(text: string, params: Readonly<Record<string, string | number>> = {}): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );
}

/**
 * The lookup for one language over the given tables: the language's text, else English, else the
 * key itself (a missing English text is a bug the unit test catches).
 */
export function lookupOf(
  language: string,
  tables: { english: TextTable; language?: TextTable | undefined },
): AssistantTextLookup {
  return (key, params) => {
    const own = tables.language?.[key];
    const text = own && own.trim() ? own : (tables.english[key] ?? key);
    return fill(text, params);
  };
}

/** The bundled texts only (tests, and the code that has no database). */
export function bundledLookup(language: string): AssistantTextLookup {
  return lookupOf(language, {
    english: SHARED.en ?? {},
    language: language !== 'en' ? SHARED[language] : undefined,
  });
}

/** Every language's text of one key, from the bundled files (to recognise an earlier answer). */
export function bundledVariants(key: AssistantTextKey): string[] {
  return [
    ...new Set(
      Object.values(SHARED)
        .map((table) => table[key])
        .filter((text): text is string => Boolean(text && text.trim())),
    ),
  ];
}

const CACHE_MS = 60_000;

/** The lookup with the staff overrides of the admin Translations editor (cached a minute). */
@Injectable()
export class AssistantTexts {
  private readonly cache = new Map<string, { at: number; table: Record<string, string> }>();

  constructor(@Optional() private readonly translations?: TranslationsService) {}

  async forLanguage(language: string): Promise<AssistantTextLookup> {
    const code = isLanguage(language) ? language : 'en';
    const [english, own] = await Promise.all([this.table('en'), this.table(code)]);
    return lookupOf(code, { english, language: code === 'en' ? undefined : own });
  }

  /** Bundled texts of the language with its overrides (a removed override is `null` and skipped). */
  private async table(language: TranslationLanguage): Promise<Record<string, string>> {
    const bundled = (SHARED[language] ?? {}) as Record<string, string>;
    if (!this.translations) return bundled;
    const cached = this.cache.get(language);
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.table;
    let table: Record<string, string> = bundled;
    try {
      const { changes } = await this.translations.changesSince('shared', language, 0);
      const overrides = changes.filter(
        (change): change is { key: string; text: string; version: number } =>
          change.key.startsWith('assistant') && typeof change.text === 'string',
      );
      if (overrides.length > 0) {
        table = { ...bundled, ...Object.fromEntries(overrides.map((o) => [o.key, o.text])) };
      }
    } catch {
      // The bundled texts still answer when the overrides cannot be read
    }
    this.cache.set(language, { at: Date.now(), table });
    return table;
  }

  /** Call after a change in the Translations editor in tests; production waits CACHE_MS. */
  invalidate(): void {
    this.cache.clear();
  }
}
