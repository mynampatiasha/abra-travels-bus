import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  errorCodeOf,
  type Tokens,
} from '../../authentication/tests/auth-e2e.harness';
import { seedAndSignIn, type SeededUser } from '../../rbac/tests/rbac-e2e.harness';
import {
  type ImportResult,
  type MissingReport,
  type TranslationChanges,
  type TranslationRow,
} from '../translations.service';
import { BUNDLED_CATALOGUE } from '../bundled-catalogue.generated';

type Caller = SeededUser & { tokens: Tokens };

const ADMIN_API = '/api/v1/admin/translations';
const PUBLIC_API = '/api/v1/translations';
const OWN_COLLECTIONS = ['translations', 'translation_versions'];
const PACK_HEADER = 'app,key,placeholders,en,hi,te,kn,ta,ml,mr,bn,note';

/** The texts the apps bundle (the ARB files), so expectations follow the files as translations land. */
const bundledOf = (namespace: string, language: string): Readonly<Record<string, string>> =>
  BUNDLED_CATALOGUE[namespace]?.[language] ?? {};
/** English keys a language does not bundle yet. */
const gapsOf = (namespace: string, language: string) =>
  Object.keys(bundledOf(namespace, 'en')).filter((key) => !(key in bundledOf(namespace, language)));
/**
 * A shared text treated as "added in English only, pending translation". Every launch
 * language now bundles every shared text, so the test makes this gap itself: the key's
 * translations are taken out of the bundled catalogue (in memory, for this file only)
 * and put back afterwards.
 */
const GAP_KEY = 'assistantDevFullAccess';
const LAUNCH_LANGUAGES = ['hi', 'te', 'kn', 'ta', 'ml', 'mr', 'bn'];
const removedTranslations = new Map<string, string>();
const openGap = () => {
  for (const language of LAUNCH_LANGUAGES) {
    const table = BUNDLED_CATALOGUE.shared?.[language] as Record<string, string> | undefined;
    if (table && GAP_KEY in table) {
      removedTranslations.set(language, table[GAP_KEY]!);
      delete table[GAP_KEY];
    }
  }
};
const closeGap = () => {
  for (const [language, text] of removedTranslations) {
    (BUNDLED_CATALOGUE.shared![language] as Record<string, string>)[GAP_KEY] = text;
  }
  removedTranslations.clear();
};

/** Texts staff change at runtime: the public changes feed and the admin translation editor. */
describe('Translations e2e', () => {
  let context: AuthTestContext;
  let superAdmin: Caller;
  let support: Caller;
  let operatorAdmin: Caller;

  const send = (
    who: Caller,
    method: 'get' | 'post' | 'put',
    path: string,
    body?: object,
  ) => {
    const request = client(context)
      [method](`${ADMIN_API}${path}`)
      .set(...bearer(who.tokens));
    return body ? request.send(body) : request;
  };
  const changes = async (namespace: string, language: string, since?: number) =>
    dataOf<TranslationChanges>(
      await client(context)
        .get(PUBLIC_API)
        .query({ namespace, language, ...(since === undefined ? {} : { since }) })
        .expect(200),
    );
  const upload = (who: Caller, csv: string, dryRun: boolean) =>
    client(context)
      .post(`${ADMIN_API}/import`)
      .query({ dryRun: String(dryRun) })
      .set(...bearer(who.tokens))
      .attach('file', Buffer.from(csv, 'utf8'), { filename: 'pack.csv' });
  const auditOf = (action: string) =>
    context.connection.collection('audit_logs').find({ action }).sort({ _id: 1 }).toArray();
  const wipe = async () => {
    for (const name of OWN_COLLECTIONS) {
      await context.connection.collection(name).deleteMany({});
    }
    await context.connection
      .collection('audit_logs')
      .deleteMany({ action: { $regex: '^translation\\.' } });
  };

  beforeAll(async () => {
    openGap();
    context = await createAuthTestApp();
    await wipe();
    superAdmin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    support = await seedAndSignIn(context, { roleKeys: ['SUPPORT'] });
    operatorAdmin = await seedAndSignIn(context, { roleKeys: ['OPERATOR_ADMIN'] });
  }, 120_000);

  afterAll(async () => {
    await wipe();
    await context.close();
    closeGap();
  }, 60_000);

  describe('who can use it', () => {
    it('the changes feed needs no sign-in and may be cached', async () => {
      const response = await client(context)
        .get(PUBLIC_API)
        .query({ namespace: 'driver', language: 'te' })
        .expect(200);
      expect(response.headers['cache-control']).toBe('public, max-age=60');
      expect(dataOf<TranslationChanges>(response)).toEqual({
        namespace: 'driver',
        language: 'te',
        version: 0,
        changes: [],
      });
    });

    it('the feed refuses an unknown namespace or language', async () => {
      const bad = await client(context)
        .get(PUBLIC_API)
        .query({ namespace: 'website', language: 'te' })
        .expect(400);
      expect(errorCodeOf(bad)).toBe('VALIDATION_FAILED');
      await client(context).get(PUBLIC_API).query({ namespace: 'driver', language: 'fr' }).expect(400);
    });

    it('only staff with the content permissions use the editor', async () => {
      await send(superAdmin, 'get', '?language=te').expect(200);
      // Support staff have no content permission
      await send(support, 'get', '?language=te').expect(403);
      await send(support, 'put', '/driver/te/driverProfile', { text: 'x' }).expect(403);
      await send(support, 'get', '/missing?language=te').expect(403);
      await send(support, 'get', '/export').expect(403);
      // Operator accounts can never hold the platform-only content permissions
      await send(operatorAdmin, 'get', '?language=te').expect(403);
      await send(operatorAdmin, 'put', '/driver/te/driverProfile', { text: 'x' }).expect(403);
      await upload(operatorAdmin, `${PACK_HEADER}\n`, true).expect(403);
      // Signed out
      await client(context).get(`${ADMIN_API}?language=te`).expect(401);
      await client(context).put(`${ADMIN_API}/driver/te/driverProfile`).send({ text: 'x' }).expect(401);
      expect(await context.connection.collection('translations').countDocuments()).toBe(0);
    });
  });

  describe('changing one text', () => {
    let firstVersion = 0;

    it('saves the text, audits it and lists it in the feed with a new version', async () => {
      const row = dataOf<TranslationRow>(
        await send(superAdmin, 'put', '/driver/te/driverProfile', {
          text: 'డ్రైవర్ వివరాలు',
        }).expect(200),
      );
      expect(row).toMatchObject({
        namespace: 'driver',
        language: 'te',
        key: 'driverProfile',
        english: 'Driver Profile',
        bundled: 'డ్రైవర్ ప్రొఫైల్',
        override: 'డ్రైవర్ వివరాలు',
        text: 'డ్రైవర్ వివరాలు',
        missing: false,
      });
      expect(row.version).toBeGreaterThan(0);
      firstVersion = row.version!;

      const feed = await changes('driver', 'te');
      expect(feed.version).toBe(firstVersion);
      expect(feed.changes).toEqual([
        { key: 'driverProfile', text: 'డ్రైవర్ వివరాలు', version: firstVersion },
      ]);
      // Other languages and namespaces are not touched
      expect((await changes('driver', 'hi')).changes).toEqual([]);
      expect((await changes('shared', 'te')).changes).toEqual([]);

      const [entry] = await auditOf('translation.saved');
      expect(entry).toMatchObject({
        entityType: 'translation',
        before: {},
        after: { namespace: 'driver', language: 'te', key: 'driverProfile', text: 'డ్రైవర్ వివరాలు' },
      });
    });

    it('since returns only what changed after the version a device has', async () => {
      expect(await changes('driver', 'te', firstVersion)).toEqual({
        namespace: 'driver',
        language: 'te',
        version: firstVersion,
        changes: [],
      });
      const second = dataOf<TranslationRow>(
        await send(superAdmin, 'put', '/driver/te/driverSignOut', { text: 'బయటకు' }).expect(200),
      );
      expect(second.version).toBe(firstVersion + 1);
      const feed = await changes('driver', 'te', firstVersion);
      expect(feed.version).toBe(firstVersion + 1);
      expect(feed.changes).toEqual([{ key: 'driverSignOut', text: 'బయటకు', version: firstVersion + 1 }]);
      expect((await changes('driver', 'te', 0)).changes.map((c) => c.key)).toEqual([
        'driverProfile',
        'driverSignOut',
      ]);
    });

    it('saving the same text again changes nothing and is not audited twice', async () => {
      const before = (await auditOf('translation.saved')).length;
      const row = dataOf<TranslationRow>(
        await send(superAdmin, 'put', '/driver/te/driverSignOut', { text: 'బయటకు' }).expect(200),
      );
      expect(row.version).toBe(firstVersion + 1);
      expect((await auditOf('translation.saved')).length).toBe(before);
    });

    it('refuses a text whose placeholders differ from English and stores nothing', async () => {
      const auditsBefore = (await auditOf('translation.saved')).length;
      for (const text of ['సూచన', 'సూచన: {requestid}', 'సూచన: {requestId} {extra}']) {
        const refused = await send(superAdmin, 'put', '/shared/te/commonRequestReference', {
          text,
        }).expect(400);
        expect(errorCodeOf(refused)).toBe('VALIDATION_FAILED');
        expect(JSON.stringify(refused.body)).toContain('{requestId}');
      }
      // Adding a placeholder to a message that has none is refused too
      await send(superAdmin, 'put', '/driver/te/driverProfile', { text: 'ప్రొఫైల్ {name}' }).expect(400);
      // A plural keeps its argument; the words of the branches are free
      await send(superAdmin, 'put', '/shared/te/commonRetryInSeconds', {
        text: '{count, plural, one{# సెకనులో మళ్లీ ప్రయత్నించండి} other{# సెకన్లలో మళ్లీ ప్రయత్నించండి}}',
      }).expect(200);
      await send(superAdmin, 'put', '/shared/te/commonRetryInSeconds', {
        text: '# సెకన్లలో మళ్లీ ప్రయత్నించండి',
      }).expect(400);

      expect(
        await context.connection
          .collection('translations')
          .countDocuments({ key: 'commonRequestReference' }),
      ).toBe(0);
      expect((await auditOf('translation.saved')).length).toBe(auditsBefore + 1);
    });

    it('refuses a key that is not an English message and an empty text', async () => {
      const missing = await send(superAdmin, 'put', '/driver/te/noSuchKey', { text: 'x' }).expect(404);
      expect(errorCodeOf(missing)).toBe('RESOURCE_NOT_FOUND');
      // A key of another app is not a key of this one
      await send(superAdmin, 'put', '/driver/te/commonRequestReference', { text: 'x' }).expect(404);
      await send(superAdmin, 'put', '/driver/te/driverProfile', { text: '   ' }).expect(400);
      await send(superAdmin, 'put', '/driver/fr/driverProfile', { text: 'x' }).expect(400);
    });

    it('removing an override tells devices that had it, and the bundled text applies again', async () => {
      const before = (await changes('driver', 'te')).version;
      const row = dataOf<TranslationRow>(
        await send(superAdmin, 'put', '/driver/te/driverSignOut', { text: null }).expect(200),
      );
      expect(row).toMatchObject({ override: null, text: 'సైన్ అవుట్', bundled: 'సైన్ అవుట్' });
      const feed = await changes('driver', 'te', before);
      // Versions come from one counter for every namespace, so only their order matters
      expect(row.version).toBeGreaterThan(before);
      expect(feed.changes).toEqual([{ key: 'driverSignOut', text: null, version: row.version }]);
      // A new device does not need the removal
      expect((await changes('driver', 'te', 0)).changes.map((c) => c.key)).toEqual(['driverProfile']);
      expect(await auditOf('translation.removed')).toHaveLength(1);
    });
  });

  describe('searching and the missing report', () => {
    it('lists every message of a language with search and missing-only filters', async () => {
      const english = Object.keys(bundledOf('shared', 'en'));
      const gaps = gapsOf('shared', 'kn');
      expect(gaps).toContain(GAP_KEY);
      const all = await send(superAdmin, 'get', '?language=kn&namespace=shared&pageSize=200').expect(200);
      expect(all.body.meta.total).toBe(english.length);
      const rows = dataOf<TranslationRow[]>(all);
      expect(rows.map((row) => row.key).sort()).toEqual([...english].sort());
      // A text is missing exactly when neither the bundled file nor an override has it
      for (const row of rows) {
        expect(row.bundled).toBe(bundledOf('shared', 'kn')[row.key] ?? null);
        expect(row.missing).toBe(row.text === null);
        expect(row.missing).toBe(gaps.includes(row.key));
      }
      const missingKn = dataOf<TranslationRow[]>(
        await send(superAdmin, 'get', '?language=kn&namespace=shared&missingOnly=true&pageSize=200').expect(200),
      );
      expect(missingKn.map((row) => row.key).sort()).toEqual([...gaps].sort());
      expect(missingKn.every((row) => row.missing && row.text === null && row.bundled === null)).toBe(true);

      const search = dataOf<TranslationRow[]>(
        await send(superAdmin, 'get', '?language=te&namespace=driver&search=driver%20profile').expect(200),
      );
      expect(search.map((row) => row.key)).toEqual(['driverProfile']);
      expect(search[0]).toMatchObject({ override: 'డ్రైవర్ వివరాలు', updatedByName: expect.any(String) });

      // Telugu bundles every driver text: nothing missing there
      expect(gapsOf('driver', 'te')).toEqual([]);
      const missingTe = await send(superAdmin, 'get', '?language=te&namespace=driver&missingOnly=true').expect(200);
      expect(missingTe.body.meta.total).toBe(0);
      // English is never missing
      const missingEn = await send(superAdmin, 'get', '?language=en&missingOnly=true').expect(200);
      expect(missingEn.body.meta.total).toBe(0);
    });

    it('counts missing texts per app and language, and an edit fills a gap', async () => {
      const before = dataOf<MissingReport>(await send(superAdmin, 'get', '/missing?language=kn').expect(200));
      for (const entry of before.namespaces) {
        const total = Object.keys(bundledOf(entry.namespace, 'en')).length;
        const gaps = gapsOf(entry.namespace, 'kn');
        expect(entry).toMatchObject({ total, translated: total - gaps.length, missing: gaps.length });
        expect([...entry.missingKeys].sort()).toEqual([...gaps].sort());
      }
      const shared = before.namespaces.find((entry) => entry.namespace === 'shared')!;
      expect(shared.missingKeys).toContain(GAP_KEY);
      expect(before.namespaces.map((entry) => entry.namespace)).toEqual([
        'shared',
        'customer',
        'admin',
        'portal',
        'driver',
      ]);

      await send(superAdmin, 'put', `/shared/kn/${GAP_KEY}`, { text: 'ನಿಮಗೆ ಪೂರ್ಣ ಪ್ರವೇಶವಿದೆ.' }).expect(200);
      const after = dataOf<MissingReport>(await send(superAdmin, 'get', '/missing?language=kn').expect(200));
      const sharedAfter = after.namespaces.find((entry) => entry.namespace === 'shared')!;
      expect(sharedAfter).toMatchObject({
        translated: shared.translated + 1,
        missing: shared.missing - 1,
      });
      expect(sharedAfter.missingKeys).not.toContain(GAP_KEY);
      expect(after.missing).toBe(before.missing - 1);

      const telugu = dataOf<MissingReport>(await send(superAdmin, 'get', '/missing?language=te').expect(200));
      expect(telugu.namespaces.find((entry) => entry.namespace === 'driver')!.missing).toBe(0);
    });
  });

  describe('CSV import and export', () => {
    const hindi = 'आपके पास पूरी पहुँच है।';
    const tamil = 'உங்களுக்கு முழு அணுகல் உள்ளது.';
    const english = bundledOf('shared', 'en')[GAP_KEY];
    const pack = [
      PACK_HEADER,
      // fine: a Hindi and a Tamil text for a message neither language bundles yet
      `shared,${GAP_KEY},,${english},${hindi},,,${tamil},,,,`,
      // dropped placeholder: refused
      'shared,commonRequestReference,requestId,Reference: {requestId},संदर्भ,,,,,,,',
      // unknown app and unknown key: refused
      'website,driverPhone,,Phone,फ़ोन,,,,,,,',
      'driver_app,driverNoSuchKey,,x,x,,,,,,,',
      // equal to what the app shows already (the bundled Hindi): unchanged
      `driver_app,driverCompany,,Company,${bundledOf('driver', 'hi').driverCompany},,,,,,,`,
    ].join('\n');

    it('a dry run reports what would change and stores nothing', async () => {
      expect(gapsOf('shared', 'hi')).toContain(GAP_KEY);
      expect(gapsOf('shared', 'ta')).toContain(GAP_KEY);
      const result = dataOf<ImportResult>(await upload(superAdmin, pack, true).expect(200));
      expect(result).toMatchObject({ dryRun: true, changed: 2, unchanged: 1, version: null });
      expect(result.refused.map((r) => [r.line, r.reason.slice(0, 20)])).toHaveLength(3);
      expect(result.refused.find((r) => r.line === 3)).toMatchObject({
        app: 'shared',
        key: 'commonRequestReference',
        language: 'hi',
      });
      expect(result.refused.find((r) => r.line === 3)!.reason).toContain('{requestId}');
      expect(result.refused.find((r) => r.line === 4)!.reason).toContain('Unknown app');
      expect(result.refused.find((r) => r.line === 5)!.reason).toContain('not an English message');
      // Only the two languages this pack would write; another test fills the same key in Kannada
      expect(
        await context.connection
          .collection('translations')
          .countDocuments({ key: GAP_KEY, language: { $in: ['hi', 'ta'] } }),
      ).toBe(0);
      expect(await auditOf('translation.imported')).toHaveLength(0);
    });

    it('an import saves the good texts in one version, audited, and the feed has them', async () => {
      const result = dataOf<ImportResult>(await upload(superAdmin, pack, false).expect(200));
      expect(result).toMatchObject({ dryRun: false, changed: 2, unchanged: 1 });
      expect(result.refused).toHaveLength(3);
      expect((await changes('shared', 'hi', 0)).changes).toEqual([
        { key: GAP_KEY, text: hindi, version: result.version },
      ]);
      expect((await changes('shared', 'ta', 0)).changes).toEqual([
        { key: GAP_KEY, text: tamil, version: result.version },
      ]);
      const [entry] = await auditOf('translation.imported');
      expect(entry!.after).toMatchObject({
        version: result.version,
        refusedRows: 3,
        changes: expect.arrayContaining([
          { namespace: 'shared', language: 'hi', key: GAP_KEY, before: null, after: hindi },
        ]),
      });

      // The same file again: nothing new
      const again = dataOf<ImportResult>(await upload(superAdmin, pack, false).expect(200));
      expect(again).toMatchObject({ changed: 0, unchanged: 3, version: null });
      expect(await auditOf('translation.imported')).toHaveLength(1);
    });

    it('refuses a file without the app and key columns or without a language column', async () => {
      await upload(superAdmin, 'key,hi\ndriverPhone,x\n', false).expect(400);
      await upload(superAdmin, 'app,key,en\ndriver_app,driverPhone,Phone\n', false).expect(400);
      await client(context)
        .post(`${ADMIN_API}/import`)
        .set(...bearer(superAdmin.tokens))
        .expect(400);
    });

    it('the export is the translation pack with what the apps show, and it imports back unchanged', async () => {
      const response = await send(superAdmin, 'get', '/export?namespace=driver').expect(200);
      expect(response.headers['content-type']).toContain('text/csv');
      expect(response.headers['content-disposition']).toContain('abra-translations-driver.csv');
      const text = response.text.replace(/^\uFEFF/, '');
      const lines = text.trim().split(/\r?\n/);
      expect(lines[0]).toBe('"app","key","placeholders","en","hi","te","kn","ta","ml","mr","bn","note"');
      expect(lines).toHaveLength(1 + Object.keys(bundledOf('driver', 'en')).length);
      const driver = (language: string) => bundledOf('driver', language);
      // A row without overrides shows the bundled texts
      expect(text).toContain(
        `"driver_app","driverPhone","","Phone","${driver('hi').driverPhone}","${driver('te').driverPhone}",` +
          `"${driver('kn').driverPhone}","${driver('ta').driverPhone}"`,
      );
      // The Telugu override saved earlier wins over the bundled Telugu
      expect(text).toContain(
        `"driverProfile","","Driver Profile","${driver('hi').driverProfile}","డ్రైవర్ వివరాలు","${driver('kn').driverProfile}"`,
      );
      expect(await auditOf('translation.exported')).toHaveLength(1);

      const reimport = dataOf<ImportResult>(await upload(superAdmin, text, true).expect(200));
      expect(reimport.changed).toBe(0);
      expect(reimport.refused).toEqual([]);

      // The shared export has the imported texts and the gap filled in Kannada, and round-trips too
      const shared = (await send(superAdmin, 'get', '/export?namespace=shared').expect(200)).text.replace(/^\uFEFF/, '');
      expect(shared.trim().split(/\r?\n/)).toHaveLength(1 + Object.keys(bundledOf('shared', 'en')).length);
      expect(shared).toContain(`"shared","${GAP_KEY}","","${english}","${hindi}","","ನಿಮಗೆ ಪೂರ್ಣ ಪ್ರವೇಶವಿದೆ.","${tamil}"`);
      expect(await auditOf('translation.exported')).toHaveLength(2);
      const sharedReimport = dataOf<ImportResult>(await upload(superAdmin, shared, true).expect(200));
      expect(sharedReimport.changed).toBe(0);
      expect(sharedReimport.refused).toEqual([]);
    });
  });
});
