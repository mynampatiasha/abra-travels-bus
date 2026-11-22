import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUNDLED_CATALOGUE } from '../bundled-catalogue.generated';
import { placeholdersOf, samePlaceholders } from '../translation-placeholders';
import {
  PACK_APP_OF,
  TRANSLATION_LANGUAGES,
  TRANSLATION_NAMESPACES,
  refusalOf,
} from '../translations.service';

const ROOT = join(__dirname, '..', '..', '..', '..', '..');
const ARB_OF: Record<string, (language: string) => string> = {
  shared: (l) => `packages/shared_localization/l10n/app_${l}.arb`,
  customer: (l) => `apps/customer_app/l10n/customer_${l}.arb`,
  admin: (l) => `apps/admin_app/l10n/admin_${l}.arb`,
  portal: (l) => `apps/client_portal/l10n/portal_${l}.arb`,
  driver: (l) => `apps/driver_app/l10n/driver_${l}.arb`,
};

function messagesOf(path: string): Record<string, string> {
  const raw = JSON.parse(readFileSync(join(ROOT, path), 'utf8')) as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(raw).filter(
      (entry): entry is [string, string] => !entry[0].startsWith('@') && typeof entry[1] === 'string',
    ),
  );
}

describe('translation placeholders', () => {
  it('are the ICU argument names', () => {
    expect(placeholdersOf('Reference: {requestId}')).toEqual(['requestId']);
    expect(placeholdersOf('{from} to {to}')).toEqual(['from', 'to']);
    expect(placeholdersOf('No placeholders')).toEqual([]);
  });

  it('do not count the words inside plural branches', () => {
    expect(
      placeholdersOf('{count, plural, one{Filter, # applied} other{Filter, # applied}}'),
    ).toEqual(['count']);
    expect(
      samePlaceholders(
        '{count, plural, one{# సీటు} other{# సీట్లు}}',
        '{count, plural, one{# seat} other{# seats}}',
      ),
    ).toBe(true);
  });

  it('count an argument inside a branch and notice a dropped or added one', () => {
    expect(placeholdersOf('{count, plural, one{{name}: #} other{{name}: #}}')).toEqual([
      'count',
      'name',
    ]);
    expect(samePlaceholders('Reference:', 'Reference: {requestId}')).toBe(false);
    expect(samePlaceholders('{requestId} {extra}', 'Reference: {requestId}')).toBe(false);
    expect(samePlaceholders('{requestid}', 'Reference: {requestId}')).toBe(false);
    expect(placeholdersOf('Broken {name')).toEqual(['{unclosed']);
  });
});

describe('the bundled catalogue', () => {
  it('has every namespace and the 8 languages', () => {
    expect(Object.keys(BUNDLED_CATALOGUE).sort()).toEqual([...TRANSLATION_NAMESPACES].sort());
    for (const namespace of TRANSLATION_NAMESPACES) {
      expect(Object.keys(BUNDLED_CATALOGUE[namespace]!).sort()).toEqual(
        [...TRANSLATION_LANGUAGES].sort(),
      );
    }
  });

  it('is identical to the ARB files (run translation_pack.py backend-catalogue after a change)', () => {
    for (const namespace of TRANSLATION_NAMESPACES) {
      const english = messagesOf(ARB_OF[namespace]!('en'));
      expect(BUNDLED_CATALOGUE[namespace]!['en']).toEqual(english);
      for (const language of TRANSLATION_LANGUAGES.filter((l) => l !== 'en')) {
        const translated = messagesOf(ARB_OF[namespace]!(language));
        const known = Object.fromEntries(
          Object.entries(translated).filter(([key]) => key in english),
        );
        expect({ namespace, language, messages: BUNDLED_CATALOGUE[namespace]![language] }).toEqual({
          namespace,
          language,
          messages: known,
        });
      }
    }
  });

  it('maps each namespace to its pack app name', () => {
    expect(Object.values(PACK_APP_OF).sort()).toEqual(
      ['admin_app', 'client_portal', 'customer_app', 'driver_app', 'shared'].sort(),
    );
  });
});

describe('which texts can be saved', () => {
  it('accepts a text with the English placeholders and refuses one without', () => {
    expect(refusalOf('shared', 'commonRequestReference', 'సూచన: {requestId}')).toBeNull();
    expect(refusalOf('shared', 'commonRequestReference', 'సూచన')).toMatch(/\{requestId\}/);
    expect(refusalOf('driver', 'driverProfile', 'ప్రొఫైల్ {x}')).toMatch(/no placeholders/);
  });

  it('refuses an unknown key, an empty text and a text that is too long', () => {
    expect(refusalOf('driver', 'noSuchKey', 'x')).toMatch(/not a message/);
    expect(refusalOf('driver', 'driverProfile', '   ')).toMatch(/empty/);
    expect(refusalOf('driver', 'driverProfile', 'x'.repeat(2001))).toMatch(/longer/);
  });
});
