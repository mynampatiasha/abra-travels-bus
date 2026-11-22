import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type ClientSession, type Model, Schema, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { parseCsv } from '../catalogue-shared/catalogue_import_manage.service';
import { csvOf } from '../reports/report_ranges';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import { UsersService } from '../users/services/users.service';
import { BUNDLED_CATALOGUE } from './bundled-catalogue.generated';
import { placeholdersOf, samePlaceholders } from './translation-placeholders';

/*
 * Runtime translation overrides (documentation/multilingual.md, "Runtime overrides" and
 * "Admin"). The apps bundle their ARB files; staff change a text here and the apps fetch the
 * changes at start (`GET /translations?since=`) and layer them over the bundled values.
 *
 * - Only keys that exist in the bundled English files can be overridden (the catalogue below is
 *   generated from them), and a text must keep the {placeholders} of the English message.
 * - Nothing is ever machine translated: every text comes from a person (the editor or a CSV).
 * - Every change gets a new version number from one counter, so `since` returns exactly the
 *   rows changed after the version a device already has. Removing an override keeps the row
 *   with `text: null`, so devices learn about the removal too.
 */

export const TRANSLATION_MODEL = 'Translation';
export const TRANSLATION_VERSION_MODEL = 'TranslationVersion';

export const TRANSLATION_NAMESPACES = ['shared', 'customer', 'admin', 'portal', 'driver'] as const;
export type TranslationNamespace = (typeof TRANSLATION_NAMESPACES)[number];

/** Appendix K: the 8 launch languages. English is the source every other language follows. */
export const TRANSLATION_LANGUAGES = ['en', 'hi', 'te', 'kn', 'ta', 'ml', 'mr', 'bn'] as const;
export type TranslationLanguage = (typeof TRANSLATION_LANGUAGES)[number];
const OTHER_LANGUAGES = TRANSLATION_LANGUAGES.filter((language) => language !== 'en');

/** The `app` column of the translation pack (documentation/_tools/translation_pack.py). */
export const PACK_APP_OF: Readonly<Record<TranslationNamespace, string>> = {
  shared: 'shared',
  customer: 'customer_app',
  admin: 'admin_app',
  portal: 'client_portal',
  driver: 'driver_app',
};
const NAMESPACE_OF_APP: ReadonlyMap<string, TranslationNamespace> = new Map(
  TRANSLATION_NAMESPACES.flatMap((namespace) => [
    [PACK_APP_OF[namespace], namespace] as const,
    [namespace, namespace] as const,
  ]),
);

export const MAX_TEXT_LENGTH = 2_000;
export const IMPORT_MAX_BYTES = 4 * 1024 * 1024;
const IMPORT_MAX_CHANGES = 20_000;
const PACK_HEADER = ['app', 'key', 'placeholders', 'en', ...OTHER_LANGUAGES, 'note'];

// ===== STORED DOCUMENTS =====

export interface Translation {
  namespace: TranslationNamespace;
  language: TranslationLanguage;
  key: string;
  /** The text staff set; null once the override was removed (the bundled text applies again). */
  text: string | null;
  version: number;
  updatedBy: Types.ObjectId;
  updatedByName: string;
  updatedAt?: Date;
  createdAt?: Date;
}
export type StoredTranslation = Translation & { _id: Types.ObjectId };

/** `translations`: one row per namespace, language and key that staff changed. */
export const translationSchema = new Schema<Translation>(
  {
    namespace: { type: String, enum: TRANSLATION_NAMESPACES, required: true },
    language: { type: String, enum: TRANSLATION_LANGUAGES, required: true },
    key: { type: String, required: true, maxlength: 120 },
    text: { type: String, default: null, maxlength: MAX_TEXT_LENGTH },
    version: { type: Number, required: true },
    updatedBy: { type: Schema.Types.ObjectId, required: true },
    updatedByName: { type: String, default: '', maxlength: 120 },
  },
  { collection: 'translations', timestamps: true, versionKey: false },
);
translationSchema.index({ namespace: 1, language: 1, key: 1 }, { unique: true });
translationSchema.index({ namespace: 1, language: 1, version: 1 });

/** `translation_versions`: the single counter every change takes its version from. */
export interface TranslationVersionCounter {
  _id: string;
  value: number;
}
export const translationVersionSchema = new Schema<TranslationVersionCounter>(
  { _id: { type: String, required: true }, value: { type: Number, required: true } },
  { collection: 'translation_versions', versionKey: false },
);
const COUNTER_ID = 'translations';

// ===== VIEWS =====

export interface TranslationChange {
  key: string;
  /** null: the override was removed and the bundled text applies again. */
  text: string | null;
  version: number;
}

export interface TranslationChanges {
  namespace: TranslationNamespace;
  language: TranslationLanguage;
  /** The latest version of this namespace and language; send it back as `since` next time. */
  version: number;
  changes: TranslationChange[];
}

export interface TranslationRow {
  namespace: TranslationNamespace;
  language: TranslationLanguage;
  key: string;
  english: string;
  placeholders: string[];
  /** The text in the app's own files, or null when the language has none. */
  bundled: string | null;
  /** The text staff set here, or null. */
  override: string | null;
  /** What the app shows: the override, else the bundled text, else null (English is shown). */
  text: string | null;
  missing: boolean;
  version: number | null;
  updatedByName: string | null;
  updatedAt: string | null;
}

export interface MissingReport {
  language: TranslationLanguage;
  total: number;
  translated: number;
  missing: number;
  namespaces: {
    namespace: TranslationNamespace;
    total: number;
    translated: number;
    missing: number;
    missingKeys: string[];
  }[];
}

export interface ImportRefusal {
  line: number;
  app: string;
  key: string;
  language: string | null;
  reason: string;
}

export interface ImportResult {
  dryRun: boolean;
  /** Texts that are new or different (saved unless dryRun). */
  changed: number;
  /** Texts equal to what the app shows already. */
  unchanged: number;
  refused: ImportRefusal[];
  /** Columns that are not one of the 8 languages or a pack column, ignored. */
  ignoredColumns: string[];
  /** The version the saved texts got, or null (dry run or nothing to save). */
  version: number | null;
}

export interface TranslationListQuery {
  namespace?: TranslationNamespace | undefined;
  language: TranslationLanguage;
  search?: string | undefined;
  missingOnly: boolean;
  page: number;
  pageSize: number;
}

function invalid(path: string, message: string, location: 'body' | 'query' | 'params' = 'body') {
  return new ApiException('VALIDATION_FAILED', 'Request validation failed', {
    location,
    issues: [{ path, code: 'custom', message }],
  });
}

function catalogueOf(namespace: TranslationNamespace) {
  return BUNDLED_CATALOGUE[namespace] ?? {};
}

export function englishOf(namespace: TranslationNamespace, key: string): string | undefined {
  return catalogueOf(namespace)['en']?.[key];
}

/** The reason a text cannot be saved for [namespace]/[key], or null when it can. */
export function refusalOf(namespace: TranslationNamespace, key: string, text: string): string | null {
  const english = englishOf(namespace, key);
  if (english === undefined) return `${key} is not a message of ${namespace}`;
  if (!text.trim()) return 'The text is empty';
  if (text.length > MAX_TEXT_LENGTH) return `The text is longer than ${MAX_TEXT_LENGTH} characters`;
  if (!samePlaceholders(text, english)) {
    const expected = placeholdersOf(english);
    return expected.length
      ? `The text must keep the placeholders ${expected.map((name) => `{${name}}`).join(' ')} of the English message, no more and no fewer`
      : 'The English message has no placeholders, so the text must have none';
  }
  return null;
}

/** A spreadsheet cell that the export protected with a leading quote (`'+91`), unprotected. */
function unprotected(cell: string): string {
  return /^'[=+\-@\t\r]/.test(cell) ? cell.slice(1) : cell;
}

@Injectable()
export class TranslationsService {
  constructor(
    @InjectModel(TRANSLATION_MODEL) private readonly translations: Model<Translation>,
    @InjectModel(TRANSLATION_VERSION_MODEL)
    private readonly versions: Model<TranslationVersionCounter>,
    private readonly changes: AuditedChangeRunner,
    private readonly users: UsersService,
  ) {}

  // ----- public: what the apps fetch at start -----

  async changesSince(
    namespace: TranslationNamespace,
    language: TranslationLanguage,
    since: number,
  ): Promise<TranslationChanges> {
    const [latest] = await this.translations
      .find({ namespace, language })
      .sort({ version: -1 })
      .limit(1)
      .lean<StoredTranslation[]>()
      .exec();
    const version = latest?.version ?? 0;
    if (since >= version) return { namespace, language, version: Math.max(version, 0), changes: [] };
    const rows = await this.translations
      .find({
        namespace,
        language,
        version: { $gt: since },
        // A device with nothing cached has nothing to remove
        ...(since === 0 ? { text: { $ne: null } } : {}),
      })
      .sort({ key: 1 })
      .lean<StoredTranslation[]>()
      .exec();
    return {
      namespace,
      language,
      version,
      changes: rows.map((row) => ({ key: row.key, text: row.text, version: row.version })),
    };
  }

  // ----- admin: read -----

  async list(actor: AuthenticatedUserActor, query: TranslationListQuery) {
    this.staffOnly(actor);
    const namespaces = query.namespace ? [query.namespace] : [...TRANSLATION_NAMESPACES];
    const overrides = await this.overridesOf(namespaces, [query.language]);
    const needle = query.search?.trim().toLowerCase();
    const rows: TranslationRow[] = [];
    for (const namespace of namespaces) {
      const catalogue = catalogueOf(namespace);
      for (const [key, english] of Object.entries(catalogue['en'] ?? {})) {
        const row = this.rowOf(namespace, query.language, key, english, overrides);
        if (query.missingOnly && !row.missing) continue;
        if (
          needle &&
          !key.toLowerCase().includes(needle) &&
          !english.toLowerCase().includes(needle) &&
          !(row.text ?? '').toLowerCase().includes(needle)
        ) {
          continue;
        }
        rows.push(row);
      }
    }
    const start = (query.page - 1) * query.pageSize;
    return new PaginatedResult(
      rows.slice(start, start + query.pageSize),
      query.page,
      query.pageSize,
      rows.length,
    );
  }

  async missingReport(
    actor: AuthenticatedUserActor,
    language: TranslationLanguage,
  ): Promise<MissingReport> {
    this.staffOnly(actor);
    const overrides = await this.overridesOf([...TRANSLATION_NAMESPACES], [language]);
    const namespaces = TRANSLATION_NAMESPACES.map((namespace) => {
      const english = catalogueOf(namespace)['en'] ?? {};
      const missingKeys = Object.entries(english)
        .filter(([key, text]) => this.rowOf(namespace, language, key, text, overrides).missing)
        .map(([key]) => key);
      const total = Object.keys(english).length;
      return {
        namespace,
        total,
        translated: total - missingKeys.length,
        missing: missingKeys.length,
        missingKeys,
      };
    });
    const total = namespaces.reduce((sum, entry) => sum + entry.total, 0);
    const missing = namespaces.reduce((sum, entry) => sum + entry.missing, 0);
    return { language, total, translated: total - missing, missing, namespaces };
  }

  /** The translation pack (CSV) with what every app shows today, ready for translators. */
  async exportCsv(
    actor: AuthenticatedUserActor,
    namespace: TranslationNamespace | undefined,
    client: ClientRequestInfo,
  ): Promise<{ csv: string; rows: number }> {
    this.staffOnly(actor);
    const namespaces = namespace ? [namespace] : [...TRANSLATION_NAMESPACES];
    const overrides = await this.overridesOf(namespaces, [...TRANSLATION_LANGUAGES]);
    const lines: string[][] = [];
    for (const ns of namespaces) {
      for (const [key, english] of Object.entries(catalogueOf(ns)['en'] ?? {})) {
        const englishRow = this.rowOf(ns, 'en', key, english, overrides);
        lines.push([
          PACK_APP_OF[ns],
          key,
          placeholdersOf(english).join(' '),
          englishRow.text ?? english,
          ...OTHER_LANGUAGES.map(
            (language) => this.rowOf(ns, language, key, english, overrides).text ?? '',
          ),
          '',
        ]);
      }
    }
    await this.changes.recordAudit({
      actor,
      action: 'translation.exported',
      entityType: 'translation-pack',
      entityId: new Types.ObjectId(),
      after: { namespaces, rows: lines.length },
      client,
    });
    return { csv: csvOf(PACK_HEADER, lines), rows: lines.length };
  }

  // ----- admin: change -----

  async save(
    actor: AuthenticatedUserActor,
    namespace: TranslationNamespace,
    language: TranslationLanguage,
    key: string,
    text: string | null,
    client: ClientRequestInfo,
  ): Promise<TranslationRow> {
    this.staffOnly(actor);
    const english = englishOf(namespace, key);
    if (english === undefined) {
      throw new ApiException('RESOURCE_NOT_FOUND', `${key} is not a message of ${namespace}.`);
    }
    if (text !== null) {
      const refusal = refusalOf(namespace, key, text);
      if (refusal) throw invalid('text', refusal);
    }
    const existing = await this.translations
      .findOne({ namespace, language, key })
      .lean<StoredTranslation>()
      .exec();
    const unchanged = (existing?.text ?? null) === text;
    if (!unchanged) {
      const who = await this.whoIs(actor);
      await this.changes.run<StoredTranslation>({
        actor,
        client,
        action: text === null ? 'translation.removed' : 'translation.saved',
        entityType: 'translation',
        before: existing ? this.describe(existing) : {},
        apply: async (session) => {
          const version = await this.nextVersion(session);
          const stored = await this.translations
            .findOneAndUpdate(
              { namespace, language, key },
              { $set: { text, version, updatedBy: who.id, updatedByName: who.name } },
              { upsert: true, returnDocument: 'after', session },
            )
            .lean<StoredTranslation>()
            .exec();
          if (!stored) throw new Error('Translation was not saved');
          return stored;
        },
        describe: (row) => this.describe(row),
      });
    }
    const overrides = await this.overridesOf([namespace], [language]);
    return this.rowOf(namespace, language, key, english, overrides);
  }

  /**
   * Reads a translation pack: columns `app` and `key`, then one column per language (others
   * are ignored; the English column is the source and is never imported). A row is refused when
   * its app or key is unknown or a text changes the placeholders; the other rows are kept.
   */
  async importCsv(
    actor: AuthenticatedUserActor,
    file: Buffer | undefined,
    dryRun: boolean,
    client: ClientRequestInfo,
  ): Promise<ImportResult> {
    this.staffOnly(actor);
    if (!file || file.length === 0) throw invalid('file', 'Choose a CSV file');
    if (file.length > IMPORT_MAX_BYTES) throw invalid('file', 'The file is larger than 4 MB');
    const rows = parseCsv(file.toString('utf8'));
    const header = (rows[0] ?? []).map((cell) => cell.trim().toLowerCase());
    const appColumn = header.indexOf('app');
    const keyColumn = header.indexOf('key');
    if (appColumn < 0 || keyColumn < 0) {
      throw invalid('file', 'The first row must name the columns, with at least app and key');
    }
    const languageColumns = OTHER_LANGUAGES.map((language) => ({
      language,
      column: header.indexOf(language),
    })).filter((entry) => entry.column >= 0);
    if (languageColumns.length === 0) {
      throw invalid('file', `No language column: use ${OTHER_LANGUAGES.join(', ')}`);
    }
    const known = new Set<string>([...PACK_HEADER, ...TRANSLATION_LANGUAGES]);
    const ignoredColumns = header.filter((name) => name && !known.has(name));

    const overrides = await this.overridesOf(
      [...TRANSLATION_NAMESPACES],
      languageColumns.map((entry) => entry.language),
    );
    const refused: ImportRefusal[] = [];
    const wanted = new Map<string, { namespace: TranslationNamespace; language: TranslationLanguage; key: string; text: string; before: string | null }>();
    let unchanged = 0;
    rows.slice(1).forEach((cells, index) => {
      const line = index + 2;
      if (cells.every((cell) => !cell.trim())) return;
      const app = (cells[appColumn] ?? '').trim();
      const key = (cells[keyColumn] ?? '').trim();
      const namespace = NAMESPACE_OF_APP.get(app);
      if (!namespace) {
        refused.push({ line, app, key, language: null, reason: `Unknown app ${JSON.stringify(app)}` });
        return;
      }
      const english = englishOf(namespace, key);
      if (english === undefined) {
        refused.push({ line, app, key, language: null, reason: `${key} is not an English message of ${app} any more` });
        return;
      }
      for (const { language, column } of languageColumns) {
        const text = unprotected((cells[column] ?? '').trim());
        if (!text) continue;
        const refusal = refusalOf(namespace, key, text);
        if (refusal) {
          refused.push({ line, app, key, language, reason: refusal });
          continue;
        }
        const current = this.rowOf(namespace, language, key, english, overrides);
        if (current.text === text) {
          unchanged += 1;
          continue;
        }
        wanted.set(`${namespace}\u0000${language}\u0000${key}`, {
          namespace,
          language,
          key,
          text,
          before: current.override,
        });
      }
    });
    if (wanted.size > IMPORT_MAX_CHANGES) {
      throw invalid('file', `At most ${IMPORT_MAX_CHANGES} texts can be imported at once`);
    }
    const changed = [...wanted.values()];
    if (dryRun || changed.length === 0) {
      return { dryRun, changed: changed.length, unchanged, refused, ignoredColumns, version: null };
    }
    const who = await this.whoIs(actor);
    let savedVersion = 0;
    await this.changes.run<{ _id: Types.ObjectId; version: number }>({
      actor,
      client,
      action: 'translation.imported',
      entityType: 'translation-pack',
      before: {},
      apply: async (session) => {
        const version = await this.nextVersion(session);
        savedVersion = version;
        await this.translations.bulkWrite(
          changed.map((change) => ({
            updateOne: {
              filter: { namespace: change.namespace, language: change.language, key: change.key },
              update: {
                $set: { text: change.text, version, updatedBy: who.id, updatedByName: who.name },
                $setOnInsert: { createdAt: new Date() },
                $currentDate: { updatedAt: true },
              },
              upsert: true,
            },
          })),
          { session, ordered: true, timestamps: false },
        );
        return { _id: new Types.ObjectId(), version };
      },
      describe: (result) => ({
        name: `${changed.length} texts`,
        version: result.version,
        refusedRows: refused.length,
        changes: changed.map((change) => ({
          namespace: change.namespace,
          language: change.language,
          key: change.key,
          before: change.before,
          after: change.text,
        })),
      }),
    });
    return { dryRun, changed: changed.length, unchanged, refused, ignoredColumns, version: savedVersion };
  }

  // ----- helpers -----

  /** Staff only: the permissions used here are platform-only already; this says it twice. */
  private staffOnly(actor: AuthenticatedUserActor): void {
    if (actor.userType !== 'STAFF') {
      throw new ApiException('PERMISSION_DENIED', 'Only Abra Travels staff can manage translations.');
    }
  }

  private async nextVersion(session: ClientSession): Promise<number> {
    const counter = await this.versions
      .findOneAndUpdate(
        { _id: COUNTER_ID },
        { $inc: { value: 1 } },
        { upsert: true, returnDocument: 'after', session },
      )
      .lean<TranslationVersionCounter>()
      .exec();
    if (!counter) throw new Error('The translation version counter was not updated');
    return counter.value;
  }

  private async overridesOf(
    namespaces: readonly TranslationNamespace[],
    languages: readonly TranslationLanguage[],
  ): Promise<Map<string, StoredTranslation>> {
    const rows = await this.translations
      .find({ namespace: { $in: namespaces }, language: { $in: languages } })
      .lean<StoredTranslation[]>()
      .exec();
    return new Map(rows.map((row) => [`${row.namespace}\u0000${row.language}\u0000${row.key}`, row]));
  }

  private rowOf(
    namespace: TranslationNamespace,
    language: TranslationLanguage,
    key: string,
    english: string,
    overrides: ReadonlyMap<string, StoredTranslation>,
  ): TranslationRow {
    const stored = overrides.get(`${namespace}\u0000${language}\u0000${key}`);
    const bundled = catalogueOf(namespace)[language]?.[key] ?? null;
    const override = stored?.text ?? null;
    const text = override ?? (language === 'en' ? english : bundled);
    return {
      namespace,
      language,
      key,
      english,
      placeholders: placeholdersOf(english),
      bundled: language === 'en' ? english : bundled,
      override,
      text,
      missing: text === null,
      version: stored?.version ?? null,
      updatedByName: stored?.updatedByName ?? null,
      updatedAt: stored?.updatedAt ? new Date(stored.updatedAt).toISOString() : null,
    };
  }

  private describe(row: StoredTranslation): Record<string, unknown> {
    return {
      name: `${row.namespace} ${row.language} ${row.key}`,
      namespace: row.namespace,
      language: row.language,
      key: row.key,
      text: row.text,
      version: row.version,
    };
  }

  private async whoIs(actor: AuthenticatedUserActor): Promise<{ id: Types.ObjectId; name: string }> {
    const id = new Types.ObjectId(actor.userId);
    const [found] = await this.users.findNames([id]);
    return { id, name: found?.name?.trim() || 'Staff' };
  }
}
