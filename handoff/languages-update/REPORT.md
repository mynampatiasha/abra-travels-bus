# REPORT: driver app languages and the translation editor

Cloud session, 21 and 22 November 2026. Branch **`claude/languages-driver-and-editor`**, cut from
`claude/phase11-launch-readiness` (PR #6) and then merged with `origin/main` 8c21baf (PRs #6, #7 and #8 merged), so it
holds current main. One pull request into `main`; not merged (the owner approves every merge).

## Built
**A. Driver app on the shared language system, all 8 languages (Appendix K)**
- The driver texts moved from the Dart table to `apps/driver_app/l10n/driver_<locale>.arb`: English complete (67), Telugu and
  Hindi copied unchanged from the old table (67 each, review status unknown), kn/ta/ml/mr/bn empty with the "No reviewed
  translations yet" comment. No text was written or translated by this branch.
- Loaded like the client portal (`AssetTranslationSource(filePrefix: 'driver_')` over the shared files); `t(key, lang)` is gone;
  the profile picker shows the 8 languages of `AbraLocaleConfig.priorityLanguages`. The chosen language is kept as before
  (while the app runs; it was never stored across restarts).
- `translation_pack.py`: driver app in `SOURCES`, `driver_table` code removed; `export` (1,865 messages) and `status` re-run.

**B. Runtime overrides and the admin translation editor**
- Backend module `translations` (was an empty placeholder): `GET /translations?namespace=&language=&since=` (no sign-in, cacheable
  60 s, changed rows and the latest version, removals as `text: null`); `/admin/translations` list (search, missing-only),
  `PUT :namespace/:language/:key`, `GET missing`, `GET export` (pack CSV), `POST import?dryRun=` (pack CSV, checked first).
  Staff only with the existing `content.read` / `content.manage` keys (no new permission key). A text whose placeholders differ
  from English is refused. Four audit actions appended at the end of the list. Nothing is machine translated.
- Flutter: `ServerTranslationOverrides` (shared_localization) layers the server's texts over the bundled ARB values, cached on
  the device, refreshed at start and on a language change; wired in the admin app, client portal, customer app and driver app.
  Admin app page System › Translations: search, edit/undo, missing report, CSV download and import.

## Problems found and fixed on the way
1. **Plural messages could never be imported.** The placeholder check (pack tool and Flutter test) took the first word of every
   plural branch for a placeholder (`Try count`, `Filter count` in the old pack), so a correct translation of any of the 17
   plural messages would have been refused. One ICU-aware rule now everywhere (Flutter `MessagePlaceholders`, backend
   `translation-placeholders.ts`, pack tool); it still refuses dropped, renamed and added placeholders.
2. **Bundled texts failed to load in the second widget test of a file.** `AssetTranslationSource` used the asset bundle's string
   cache; a cached future from an earlier app run in the same process never completed, so the real driver app showed a blank
   screen. It now reads the bytes and decodes them itself.

## Checks (real numbers)
- backend: `npx tsc --noEmit` **0 errors**; `npm test` **111 suites, 1,113 tests passed** (a first run had 1 failure in the
  known flaky `queue-registry.service.spec.ts`, which this branch does not touch; it passed alone and on the re-run).
- backend e2e on a fresh MongoDB 7.0.34 replica set (database `abra_*_test`): **translations 15/15**; audit-logs, content-admin
  and authorization **3 suites / 55 passed**.
- driver_app **36 passed** (26 before + 10 new), analyze no issues (main: none).
- admin_app **320 passed, 12 failed** (the 12 known: payout_test 10, admin_app_test 1, phase5_admin_safety_test 1), analyze 16
  issues (main: 16).
- client_portal **90 passed**, analyze 1 issue (main: 1). customer_app **287 passed**, analyze 5 issues (main: 5).
- shared_localization **62 passed**, analyze no issues.

- After merging main 4eab086 (PR #10; partner trip webhooks, admin partners, client portal bus import): tsc **0 errors**; `npm test`
  **113 suites, 1,124 tests passed**; e2e translations + audit-logs + partner-webhooks **3 suites / 40 passed** (fresh mongod); client_portal **92 passed**, analyze 1 issue; admin_app **321 passed, 12 failed** (the same 12 known), analyze 16 issues.

- After merging main cf076ec (PR #12, AI assistant; conflicts in the driver assistant screen, multilingual.md and BOARD.md):
  the driver assistant keeps main's shared panel, and its greeting and suggestions come from the driver ARB files for the
  chosen language (`driverTextsProvider`, same lookup and admin edits as the app). Checks: tsc **0 errors**; `npm test`
  **118 suites, 1,163 tests passed**; e2e translations + audit-logs + content **5 suites / 69 passed** (fresh mongod 7.0);
  driver_app **39 passed** (incl. main's 3 assistant tests), analyze no issues; admin_app **326 passed, 12 failed** (the 12
  known), analyze 16 (main 16); client_portal **97 passed**, analyze 2 (main 2); customer_app **289 passed**, analyze 6
  (main 6); shared_localization **62 passed**, analyze none; shared_ui **52 passed**, analyze 1 (main 1).

## Coverage (R13): `documentation/coverage/languages-update.md`
**30 rows: 24 done and tested, 4 done (by hand), 2 not done** (Languages screen to activate or set a default language; overrides
of the backend's own texts such as API errors and notifications: both outside this task).

## Notes for the owner and the next session
- Another session writes draft translations into the ARB files (branch `claude/ai-draft-translations`). After either branch
  merges, run `python3 documentation/_tools/translation_pack.py backend-catalogue` and commit the result: a backend unit test
  fails until the backend's copy of the bundled texts matches the ARB files (that is intended).
- The admin page's texts are English literals like the other admin pages; they are not yet in `admin_en.arb`.
- Owner: native-speaker review of every language, including the driver app's Telugu and Hindi.
