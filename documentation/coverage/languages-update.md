# Coverage: driver app languages and the translation editor (rule R13)

Source: the task for branch `claude/languages-driver-and-editor` (builds on PR #6, now in main), documentation/multilingual.md
("Runtime overrides" and "Admin"), master plan Appendix K (en, hi, te, kn, ta, ml, mr, bn), and the two "Not done" rows of
documentation/coverage/phase11-launch.md (driver app on the shared loader; runtime overrides and admin editor).

Status words: **Done and tested**, **Done** (checked by hand), **Partly**, **Not done** (with the reason).

## Task A: driver app on the shared language system

| Item | Status | Proof / reason |
|---|---|---|
| Every driver string in `apps/driver_app/l10n/driver_<locale>.arb`; `driver_en.arb` complete | Done and tested | 67 keys (`driverTabHome` ...); `driver_languages_test.dart` keeps `DriverStrings.all` identical to `driver_en.arb` and apart from the shared keys |
| `driver_te.arb` and `driver_hi.arb` hold the existing Telugu and Hindi, unchanged | Done and tested | Copied by script from the old `driver_strings.dart` table (67 + 67); test checks known strings. Review status unknown: marked "please review" in the pack |
| The other 5 languages: empty files with the "No reviewed translations yet" comment | Done and tested | kn, ta, ml, mr, bn; test checks they are empty and carry the comment |
| No invented or machine-translated text | Done | No text written by this branch; only moved |
| Wired like the client portal (pubspec assets, `AssetTranslationSource(filePrefix: 'driver_')` merged with the shared one) | Done and tested | `driverBundledTranslations` in `lib/app/providers.dart`; `DriverApp` uses `AbraLocalizationsDelegate` |
| `t(key, lang)` replaced with the shared lookup | Done and tested | Profile and assistant screens use `AbraLocalizations.of(context).text(DriverStrings.x)`; a test fails if `t('..', lang)` or the old table returns |
| Picker shows the 8 languages of `AbraLocaleConfig.priorityLanguages` | Done and tested | Widget test on the real `DriverApp` (profile tab): 8 chips, each in its own script |
| Telugu shows the existing Telugu text | Done and tested | Widget test: tapping తెలుగు shows డ్రైవర్ ప్రొఫైల్, భాష, సైన్ అవుట్ |
| Missing key falls back to English | Done and tested | Widget tests: Kannada (no texts) shows English; Telugu without `driverSignOut` shows "Sign Out" |
| Selected language kept as today | Done | Same `driverLanguageProvider` as before (kept while the app runs; it was never stored across restarts, and still is not) |
| Translation pack: driver app in `SOURCES`, `driver_table` code removed, export and status re-run | Done | 1,865 messages; status shows driver_app 67 / hi 67 / te 67 / others 0; import now also writes driver ARB files |
| Existing driver tests still pass, new tests added, analyze clean | Done and tested | driver_app 36 passed (26 before + 10 new); `flutter analyze` no issues (main: no issues) |
| Fix found on the way: `AssetTranslationSource` loaded through the bundle's string cache | Done and tested | A cached future from an earlier app run in the same test process never completed, so the real app showed nothing in its second widget test. Now reads the bytes and decodes them itself |
| Fix found on the way: placeholder check took the first word of each plural branch as a placeholder | Done and tested | 17 plural messages could never have been imported (`Try count`, `Filter count` in the old pack). One ICU-aware rule now in Flutter (`MessagePlaceholders`), backend and pack tool; tests for plurals, dropped and added placeholders |

## Task B: runtime overrides and the admin translation editor

| Item | Status | Proof / reason |
|---|---|---|
| Collection `translations` {namespace, language, key, text, updatedBy, updatedAt, version} | Done and tested | `translations.service.ts`; unique (namespace, language, key); versions from one counter (`translation_versions`); `updatedByName` and `createdAt` also kept |
| `GET /translations?namespace=&language=&since=`: changed rows and latest version, cacheable | Done and tested | e2e: no sign-in, `Cache-Control: public, max-age=60`, since/version, removal as `text: null`, unknown namespace or language 400 |
| Admin list with search and missing-only per language | Done and tested | `GET /admin/translations`; e2e: 67 driver rows in kn all missing, search by English, missing-only 0 for te and en |
| PUT one text | Done and tested | `PUT /admin/translations/:namespace/:language/:key` (`text: null` undoes); e2e incl. same text twice = no new version, no audit |
| Reject a text whose {placeholders} differ from English | Done and tested | e2e: dropped, renamed, added placeholder refused (400) and nothing stored; plural with other words accepted |
| CSV import with the same placeholder check as the pack tool | Done and tested | `POST /admin/translations/import?dryRun=` (multipart `file`, pack format); e2e: dry run stores nothing, refusals by line (placeholder, unknown app, unknown key), import in one version, re-import unchanged, bad header 400 |
| CSV export | Done and tested | `GET /admin/translations/export[?namespace=]`; e2e: pack header, 67 driver rows with overrides, imports back with 0 changes |
| Missing-translation report per language | Done and tested | `GET /admin/translations/missing?language=`; e2e: kn driver 67 missing, 66 after one edit; te driver 0 |
| Permission: an existing key, staff only | Done and tested | `content.read` (look) / `content.manage` (change), both platform-only, plus a staff check in the service; no new key, so shared_permissions parity unchanged. e2e: Support 403, Operator admin 403, signed out 401 |
| Every change audited, audit list append-only | Done and tested | 4 actions appended at the end (`translation.saved`, `.removed`, `.imported`, `.exported`) with labels; e2e checks entries; audit-log e2e and unit pass |
| Never machine-translate | Done | No translation service is called anywhere; texts come only from PUT or a CSV |
| Flutter: the shared loader layers GET /translations over the bundled ARB values at start, cached locally | Done and tested | `ServerTranslationOverrides` (shared_localization, 8 tests); wired in admin, client portal, customer and driver apps (start and language change) |
| Admin page "Translations" (System group): search, edit, missing report, CSV import/export | Done and tested | `admin_translations_page.dart`; `translations_test.dart` 10 widget tests incl. read-only staff and no-access staff |
| Bundled texts known to the backend | Done and tested | `bundled-catalogue.generated.ts` from `translation_pack.py backend-catalogue`; a unit test fails when it differs from the ARB files |
| Languages screen (activate a language, set the default) | Not done | Not part of this task; a language is still added as data in `AbraLocaleConfig` and ARB files |
| Override lookup on the backend's own texts (API errors, notifications) | Not done | Out of scope: those are separate language-keyed templates (multilingual.md "Backend") |

## Checks (22 November 2026, this container)

| Check | Result |
|---|---|
| backend `npx tsc --noEmit` | 0 errors |
| backend `npm test` | 111 suites, 1,113 tests passed (one earlier run: 1 failure in `queue-registry.service.spec.ts`, the known timing flake, untouched; passes alone and on the re-run) |
| backend e2e, fresh MongoDB 7.0.34 replica set, `*_test` database | translations 15/15; audit-logs + content-admin + authorization 3 suites / 55 passed |
| driver_app | test 36 passed; analyze no issues (main: none) |
| admin_app | test 320 passed, 12 failed = the 12 known (payout_test 10, admin_app_test 1, phase5_admin_safety_test 1); analyze 16 issues (main: 16) |
| client_portal | test 90 passed; analyze 1 issue (main: 1) |
| customer_app | test 287 passed; analyze 5 issues (main: 5) |
| shared_localization | test 62 passed; analyze no issues (main: none) |
