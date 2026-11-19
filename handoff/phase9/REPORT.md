# Phase 9 REPORT: driver rules, trip checklists and driver reports

## Round 5 (cloud session, 18-19 November 2026): finish, verify, PR

Branch **`claude/phase9-driver-app`**, cut from `origin/phase9-cloud` (1e595ec, round 4 READY FOR TEST; the tester round 4 was never run), with `origin/main` 0c3d061 merged in (clean, no conflicts). Environment: Node 24.22.3, MongoDB 7.0 replica set (conda-forge, fresh data dir before every e2e run), Redis 7, Flutter 3.47.9.

Why not `phase9-driver-app`: it holds 088a7da (7 Nov), a separate rewrite of the same four screens made from the same snapshot c863bc9. `phase9-cloud` continued from that snapshot through four fix and test rounds and is the complete one, so this PR is built on it. 088a7da is not included; the owner can close that branch.

### What works now
Everything in rounds 1 to 4 below, plus:
1. **Bug fixed: `PATCH /driver/reports/:id` ignored the id** and upserted by the body's type and date, so the URL meant nothing. Now the id must be one of this driver's own reports (another driver's or an unknown id answers 404 "Report not found.") and a saved report keeps its type and date (400 "The report type and date of a saved report cannot be changed."). Regression test fails without the fix (checked by reverting the controller line: 1 failed).
2. **e2e for every Phase 9 endpoint.** The coverage tool found 14 endpoints no test called (report types add / edit / switch / remove, questions add / order / remove, item order, admin and client trip-check records, PATCH draft). All now have e2e cases with success, permission refusal, another-operator isolation and bad input.
3. **Events proven**: `trip-check.warning`, `trip-check.override` (with its audit `trip-check.started-with-override`) and `report.reminder` reach the outbox with the right payload.
4. Labels aligned with the plan: driver app "Report something now", "Sent by you"; portal buttons "Add an item", "Add a report" (admin and client).
5. Round 4 items (A-new-1 atomic Before-you-start save; unknown automatic check fails) are covered by the e2e probes in the spec (40 trips x 3 and x 5 simultaneous first sends, simultaneous re-sends with override reasons) and passed in every run below.

### Tests (exact numbers)
| Check | Result |
|---|---|
| `npx tsc --noEmit` (backend) | 0 errors |
| `npm test` (backend unit), 9 runs | 109 suites / 1101 tests; 7 runs all passed, 2 runs had 1 failed test each (not reproduced in 7 later runs; name not captured; the known flaky timing test of main is `queue-registry.service.spec.ts`). Last run: 1101/1101 |
| Phase 9 e2e `driver-phase9.e2e-spec.ts` + Phase 5 `trip-operations.e2e-spec.ts` | before additions 60/60 x4; final **67/67 x3** (53 Phase 9 + 14 Phase 5), each on a fresh mongod |
| Settlements e2e on main (Phase 6 check) | 44/44 |
| packages/shared_permissions | analyze clean, 16/16 (parity 108) |
| apps/driver_app | analyze clean, 26/26 |
| apps/client_portal | 1 analyze issue (same as main), 88/88 |
| apps/admin_app | 16 analyze issues (same as main), 297 passed, 12 failed (the same 12 known failures of main: payout_test 10, admin_app_test 1, phase5_admin_safety_test 1) |

### Coverage (R13): `documentation/coverage/phase9.md`
258 items: **115 done and tested, 0 built not tested, 108 partly, 35 not done.** Partly = UI rows that are on the screen and widget-tested with a fake server but not compared with the demo page in a browser (103), plus T1, T2, T5, T6 and C2. Not done = the Table / List switch on the four portal pages (16 rows), the 16 generic "confirm" rows of the plan (plan difference, below), the demo comparison (T7), live WhatsApp delivery (B7) and the unused old branch (X2).

### Not done and why (owner actions)
- Compare the four portal pages and the driver screens with `prototypes/*_demo_model.html` in a browser (needs a served app and the owner's sign-in, R10).
- Decide whether the Table / List switch and the Trip-checklists filters Result / When / Operator are wanted (the pages show a list view; the number cards open the Missing and Trip-check lists).
- WhatsApp / Meta credentials for live notifications (events are in the outbox, router rules exist).
- From round 3, still true: at launch every driver needs a licence expiry date and every bus dated papers on file, or the trip cannot start (Abra minimum, cannot be overridden).
- Whole backend e2e sweep: run once in Phase 11 against main plus all phase branches (see handoff/FINAL_STATUS.md).

### Master plan differences
- The plan's "Page > dialog | Push / Remove / Reset | DELETE /admin/driver-rules/:id" (and `/client/...`) rows are a generic confirm placeholder; each confirm calls its own button's endpoint. No generic delete route was built.
- The plan lists `POST /driver/reports/:id/send`; it exists, and `POST /driver/reports` with `submit: true` also sends.

### Files changed outside the drivers module and the driver app in this round
`apps/admin_app/lib/features/operators/admin_driver_rules_page.dart`, `apps/client_portal/lib/features/crew/client_driver_rules_screen.dart` (labels only); `documentation/_tools/coverage_tool.py` (new, used by every phase); `documentation/coverage/phase9.md` (new).

---

## Round 1 (cloud build)

Built in the cloud on branch `phase9-cloud`, continuing Antigravity's WIP snapshot (c863bc9). Main commit merged: 8cd2a66 (merge commit 2120697). Nothing was pushed to main or to `phase9-driver-app`.
Last code commit before this report: 0a5b0c6 (the report commit follows it).

## What is built
**Backend (modules drivers, trip-operations, reports)**
- driver_rules: Abra defaults with a locked minimum (licence, bus papers, location, fit to drive, alcohol test), operator copies, reset to Abra defaults, push the minimum, blocking / warning / automatic items, CSV export, add / save / remove, add this question.
- Start hook (C14/C30, see C32): `TripStartHookService.canStartTrip` refuses with a plain reason when a blocking item failed or is unanswered, or when "Before you start" was never sent and the operator has blocking items. Override with a written reason works except for the locked minimum. Warnings never block.
- Automatic checks use real data: driver licence expiry (crew_documents), bus papers and bus status (bus_documents, buses), rest hours since the last trip, check-in of the manifest. The "location" check always passes (see not proven).
- driver_reports: daily, weekly and event reports; numbers computed by the system and frozen at send (only live passengers, real no-shows from check_in_records, real SOS from sos_alerts, distance from the odometer or 0); required answers enforced; no edits after send or approval; owner approves or sends back (conditional updates); admin list, stats, missing, records, trip checks, CSV export, Tell the operator; owner Remind the driver.
- Audit labels, events (through the router) and permission keys (driver-rules.* and driver-reports.*, already in the catalogue and mirrored in packages/shared_permissions) as in C31/C32.
- New in the cloud build: `GET /driver/reports/types`, `PlatformStaffGuard` on the /admin endpoints, formula-safe CSV cells (`driver_csv.ts`).

**Apps**
- driver_app: "Before you start" (automatic checks, answer items, photo and override, Start trip) and "End of trip" (End trip) screens, reports tab and report form (questions from the operator's list, frozen numbers shown, attach files), Start and End buttons on the trip card open them. `driverMockDbProvider` and the mock file are deleted.
- admin_app: Driver rules (defaults) and Driver reports pages. client_portal: Driver rules and Driver reports pages. All on the real backend, no sample data, no "Not connected yet" on these screens (grep: none in driver_app, admin_app/features/operators, client_portal/features/crew).

## Defects found in the WIP and fixed
Operator staff could call the /admin endpoints; a sent or approved report could be overwritten; approve/send back had no state check; frozen numbers had a hard-coded 350 km, SOS fixed at 0 and counted cancelled passengers and failed bookings; checklist was not limited to the assigned driver; unanswered blocking items passed; licence and bus-paper checks read fields that do not exist; an operator could re-scope or unlock the locked minimum; staff could switch off a locked item; CSV formula cells; two crash bugs in my own dialogs (controller disposed early, unhandled early requests).

## Tests (run in this cloud session; Node 24.22.2, MongoDB 8.0.23 replica set and Redis, throwaway databases)
| What | Result |
|---|---|
| `npx tsc --noEmit` (backend) | clean |
| `npm test` (backend unit) | 104 suites, 1020 tests, 0 failed (the known queue-registry timing failure did not occur) |
| Phase 9 unit tests (4 suites in drivers) plus trip_start_hook spec | 27 + 8 passed |
| Phase 9 e2e `driver-phase9.e2e-spec.ts` | 1 file, 29 of 29 passed |
| Phase 5 `trip-operations.e2e-spec.ts` | 14 of 14 passed (changed, see below) |
| Whole backend e2e (81 files, batches of 8) | see below |
| driver_app: `flutter analyze` / `flutter test` | clean / 25 passed (11 new) |
| client_portal: `flutter analyze` / `flutter test` | clean / 82 passed (8 new) |
| admin_app: `flutter analyze` / `flutter test` | 16 issues, all the old ones from main (none in my files) / 300 passed (8 new) |
| packages/shared_permissions `flutter test` (parity) | 16 passed |

**Whole backend e2e.** Run in batches; the first pass had my MongoDB (a conda build) crash once (fatal WiredTiger assertion) and some suites fail with "Connection is closed" or an unhandled Redis error at teardown, different files each time. Every file was re-run on its own afterwards and passed, except these two, which fail identically on a clean checkout of main (8cd2a66) and so are not from Phase 9:
- `settlements/tests/payout-cfg-admin.e2e-spec.ts`: 11 of 11 fail on main and on my branch.
- `rbac/tests/authorization.e2e-spec.ts`: 1 of 20 fails ("shows a caller only the roles they could assign", the visible roles list differs) on main and on my branch.
- `queues/tests/redis-outage.e2e-spec.ts`: 5 failures, it needs a real Docker Redis restart and there is no Docker here: NOT RUN in a valid way. I did not check it against main.

## Changed outside the drivers, reports and driver_app areas
- trip-operations: `trip_start_hook.service.ts`, `trip-operations.module.ts`, `tests/trip_start_hook.service.spec.ts`, and `tests/trip-operations.e2e-spec.ts` (step 7 now fills in "Before you start" first, because starting a trip now requires it for operators with blocking items).
- rbac: `permission-catalog.ts`, `system-roles.ts`; audit-logs: schema and labels; reports module and its schema; packages/shared_permissions (keys, parity test).
- admin_app: `admin_routes.dart` (route permissions now driver-reports.read / driver-rules.read), `admin_shell.dart` (hints); client_portal: `portal_routes.dart`.

## Contracts and requests
C32 added to handoff/CONTRACTS.md (clarifies C30/C31 as built; notably the stored snapshot is `totals{...}`, not the flat names in C31). No requests added. R2 (Phase 6 to Phase 5) is not mine.

## Not proven / not done
- The apps were never run against a live backend and the screens were not compared with the prototypes; only fake-HTTP widget tests and backend e2e exist. Visual parity with the demo pages is NOT checked.
- The automatic check "Location sharing is on" always passes: the server has no signal for it.
- The admin and client "Due or late" list covers daily reports only and lists every driver who has not sent today's report, even with no trip that day.
- File proofs in the driver app go through `POST /files/proofs` (600 KB, 5 files per action rule of that module); not exercised against the real upload endpoint in a test.
- The Phase 5 e2e step 7 was changed (see above); the owner should be aware that an operator with the default checklist can no longer start a trip without sending "Before you start".
- No `@RequireFeature` on these endpoints (the plan does not name a flag for them).
- Rules and reports pages use plain Material layout, not pixel copies of the demo.

## Test accounts and ports
No seed accounts were added. The e2e creates its own users (ADMIN, SUPPORT, OPERATOR_ADMIN, BOOKING_STAFF, DRIVER, CUSTOMER) in the throwaway database `abra_phase9_test`. No app was served on a port in this session.

## Round 2, fixes (fixer, 10 November 2026)

Fixes for items 1 to 4 of `handoff/phase9/FIXES.md` (round 1). Item 5 (automatic checks passing with no data) is an owner decision and is **not changed**. No Phase 4, 5 or 6 code or field was changed; trip statuses are only read.

### What changed, per item
1. **Locked minimum on the Abra defaults** (`driver_rules_admin_manage.service.ts`). `updateItem` now refuses `active: false` ("This is part of the Abra minimum and cannot be turned off.") and `locked: false` ("... cannot be unlocked.") for a locked item; the "Unlock it first" hint is gone from the toggle path; delete of a locked item was already refused and is covered by a test. The Abra push of the minimum is untouched. Operator side already refused all of this and now has an e2e line.
2. **Approve and send back are atomic** (`driver_reports_client_manage.service.ts`). The conditional `updateOne` (`status: 'SUBMITTED'` only) now runs with `{ session }` inside the same `transactions.run` as the outbox event and the audit row. If any of the three fails, the report stays SUBMITTED and can be tried again. Double approve: still exactly one winner (200 + 400) and one audit row.
3. **Trip states and evidence** (`driver_rules_driver.service.ts`, `schemas/trip-check.schema.ts`).
   - "Before you start" is accepted only while the trip is SCHEDULED or BOARDING; otherwise a 400 "This trip has already left or is closed, so "Before you start" can no longer be sent."
   - A re-send before departure replaces the current answers but pushes the earlier submission (answers, failed items, warnings, override reason, odometer, driver, time) to a new `history` array on the same check. This also applies to the refused (failed) re-send, which used to overwrite an earlier OVERRIDDEN record with a WARNINGS one.
   - "End of trip" is accepted only in DEPARTED, IN_TRANSIT, DELAYED or ARRIVED (ARRIVED so a late sheet can still be filed when none is saved), otherwise 400 "This trip has not left yet...". `endTrip` (Phase 5) is now called first; the END check and its audit row are then saved in one transaction, so a refused end leaves no END record. An END check cannot be sent twice (400 "already sent"); the first one stays.
4. **Ids** (`driver_ids.ts` new, used in the admin and the operator rules services). `'c'/'r'/'q' + Date.now().toString(36)` replaced by prefix + 16 random hex characters (`crypto.randomBytes`). The reports services never built ids this way (they use ObjectIds), so nothing changed there.

### Tests added
- Unit: `driver_ids.spec.ts` (60,000 ids made in one tick, no collision, shape); `driver_rules_manage.spec.ts` (locked item: off, unlock, toggle, delete refused; unlocked items still editable; 200 adds, no duplicate id); `driver_reports_manage.spec.ts` (audit or outbox failure leaves SUBMITTED and the retry works, for approve and send back; double approve one winner, one audit); `driver_rules_driver.service.spec.ts` (each state accepted/refused for PRE and END, history kept, refused re-send after departure leaves the record untouched, refused end leaves no END record and no audit, END twice refused). Two existing assertions in that file were adapted to the new write shape (`$set`) and a status (`IN_TRANSIT`) for the end-of-trip case; nothing weakened.
- e2e (`driver-phase9.e2e-spec.ts`, 9 new): the three probes from FIXES.md (PATCH licence_valid active:false, PATCH bus_docs_valid locked:false, DELETE) now 400 and the defaults and a fresh operator copy keep the minimum; ids never repeat; real rollback of approve and of send back when the audit write fails (status, audit rows and `outbox_events` checked, then retry works); two parallel approves 200 + 400 with one audit row; the four trip-state cases above with real trips. I ran these 38 e2e tests against the old service code: 7 of the new ones failed there, as they should.

### Numbers (Node 24.22.2, MongoDB 7.0.34 replica set from conda-forge, fresh mongod before each e2e run, Redis)
| check | result |
|---|---|
| `npx tsc --noEmit` (backend) | 0 errors |
| `npm test` (backend unit) | **107 suites, 1086 tests, all passed** (was 106 / 1054; +1 suite, +32 tests) |
| Phase 9 e2e `driver-phase9.e2e-spec.ts` | **38 of 38 passed** (was 29; +9) |
| Phase 5 `trip-operations.e2e-spec.ts` | **14 of 14 passed** |
| Flutter | not run: no Dart file changed |

### Not done / for the tester
- Item 5 left as is (owner decision).
- Whole backend e2e not re-run (only the two files above), no app run against a live backend.
- A re-send before departure now stores `history` on the check; no screen shows it yet (the data is there for the operator Trip checks view to use later).
- Two staff adding items to the Abra defaults at the exact same moment can still hit a database version conflict (500) because the defaults are one document; this is old behaviour and not part of the id fix.

---

## Round 3 (fixer, 10 November 2026)

Started from phase9-cloud 2c98f34, merged origin/main (operator-admin role fix) first: clean, shared lists untouched by me, permission count stays 108 (main's 102 + Phase 9's 6). Only items A to D below were done. No Phase 4, 5 or 6 code or field was changed.

### A. Two End-of-trip sheets at the same moment
- `schemas/trip-check.schema.ts`: new unique index `trip_check_one_per_kind` on `{kind, tripId}`, declared with `schema.index()` like the other indexes in the module, so the module creates it at start. The old non-unique `{tripId, kind}` index stays as it is (a new key order was chosen on purpose so an existing database with the old index does not hit an index-options conflict). There is one PRE and one END record per trip by design: a pre-trip re-send before departure keeps its earlier answers, override reason and failed items inside the record's `history` (round 2 item 3), it never makes a second record, so the unique index does not touch that history.
- `driver_rules_driver.service.ts`: a duplicate-key error while saving the END record becomes the plain sentence "End of trip was already sent for this trip and cannot be changed." (400). The pre-trip first-send upsert, if two first sends race, now retries once as a re-send, so the loser is kept as history and no 500 appears.
- Existing data: Phase 9 is not on main yet, so no live database holds Phase 9 check records. If a test database already holds two END records for one trip (from the round 2 probe), the unique index cannot be built on it; drop that database or delete the extra row.
- Tests: e2e "two End-of-trip sheets at the same moment" = one 200, one 400 ("already sent"), exactly one END record, trip ARRIVED; e2e that the database itself refuses a second END or PRE row (code 11000); e2e three simultaneous first "Before you start" sheets = three 200 and still one record; unit: a duplicate-key error answers the "already sent" sentence.

### B. Operator PATCH {locked:false}
- `driver_rules_client_manage.service.ts` `updateItem`: for a locked item `locked:false` answers 400 "This is part of the Abra minimum and cannot be unlocked." (same sentence as the admin side). Nothing else in the route changed (a PATCH with only `scope` is still accepted and ignored for locked items, as before).
- Test: the existing e2e case "cannot remove, switch off, weaken or re-scope the locked minimum; cannot unlock it either" now expects 400 for `{locked:false}` and for `{scope:'LONG', locked:false}`, and 200 with the item unchanged for `{scope:'LONG'}` alone.

### C. Automatic checks when data is missing (the owner's decision)
- `licence_valid`: no licence expiry date on file (no crew record, no licence document, or a licence document without a date) = FAIL "No licence expiry date on file. Ask your operator to add it." The item is locked, so it blocks and cannot be overridden.
- `bus_docs_valid`: no bus document with a date = FAIL "No bus papers on file for this bus. Ask your operator to add them." Same, blocking and locked. (A bus that is not ACTIVE and an expired paper keep their old messages; a valid licence and valid papers still pass with the old messages.)
- `location_on` ("Location sharing is on"): no longer an automatic pass. The server cannot know, so the item is now sent to the app as a yes/no question (bad answer "No") with the hint "Is location sharing on? Switch it on in your phone settings, then answer Yes." and no `autoResult`. It uses the same driver-answered path as the other yes/no items: no answer = "Not answered" = FAIL; "No" = FAIL; "Yes" = PASS (stored as value "Yes"). It is locked and blocking, so it cannot be overridden. Stored rules did not change (the item is still `type auto, auto location` in the database and on the admin screens); the change is in the service.
- Flutter `driver_rules_driver_screen.dart`: the automatic checks already showed the server's message (so the two new messages show without a code change); the screen now also shows the `hint` text under a question when the server sends one, and the location item is answered with the normal Yes / No chips. `phase9_driver_test.dart` +1 widget test.
- Existing tests that encoded "pass with no data" were fixed by giving the test driver a valid licence and the test bus valid papers: `driver-phase9.e2e-spec.ts` (shared bus, licence and papers seeded in `beforeAll`) and Phase 5 `trip-operations.e2e-spec.ts` step 7 (same seeding; the Phase 5 code is untouched, only its test data). No assertion was weakened.
- New tests: e2e licence missing (also a licence document with no date, start refused, override refused), bus papers missing (also an undated paper, then fixed by a dated one), valid data unchanged (valid shows "Valid till", valid papers, expired paper message), location question (shown as yes/no with hint, no answer / "No" refused, "Yes" passes, start works); unit: licence missing / undated / valid / expired, bus papers missing / undated / valid / expired, location question shape, location answers, no override for the minimum.

### D. What the owner will see at launch
**At launch, a driver whose licence expiry date or whose bus papers (with a date) are not yet entered cannot start a trip until the operator enters them.** "Before you start" shows "No licence expiry date on file. Ask your operator to add it." or "No bus papers on file for this bus. Ask your operator to add them." and the Start trip button stays off; this is part of Abra's minimum, so neither the driver nor the operator can override it. The operator should enter every driver's licence expiry and every bus's papers (with dates) before the first trip. Drivers must also answer "Location sharing is on" with Yes themselves.

### Numbers (Node 24.22.2, MongoDB 7.0 replica set from conda-forge, fresh mongod before each e2e run, Redis, Flutter 3.47.9)
| check | result |
|---|---|
| `npx tsc --noEmit` (backend) | 0 errors |
| `npm test` (backend unit) | **109 suites, 1098 tests, all passed** (was 109 / 1090; +8) |
| Phase 9 e2e `driver-phase9.e2e-spec.ts` | **45 of 45 passed** (was 38; +7) |
| Phase 5 `trip-operations.e2e-spec.ts` | **14 of 14 passed** (step 7 test data adapted; the first run before that adaption failed 2: step 7 and step 14, as expected from the new rule) |
| driver_app `flutter analyze` / `flutter test` | no issues / **26 passed** (was 25; +1) |
| other Dart | not touched (admin_app, client_portal, shared_permissions unchanged) |

### Not done / for the tester
- Whole backend e2e sweep not re-run (only the two files above). No app run against a live backend. The simultaneous-send test depends on real timing, the database-level test (second row refused with 11000) is the deterministic proof.


## Round 4 (fixer, 10 November 2026)

Only the two items of ROUND4_BRIEF.md were changed. Branch phase9-cloud, main was not ahead (nothing to merge), no Phase 4, 5 or 6 code touched.

### 1. A-new-1: simultaneous "Before you start" sheets
- **What changed** (`saveCheckKeepingHistory` in `driver_rules_driver.service.ts`): the read-then-write is gone. The save is now ONE `findOneAndUpdate({tripId, kind}, [pipeline], {upsert: true, updatePipeline: true})`. Stage 1 appends the record that is current at that instant (answers, odometer, result, items, warnings, override reason) to `history`, but only if one exists; stage 2 sets the new answers (each value wrapped in `$literal`). The "already sent / not a valid trip state" refusals and the End-of-trip behaviour (one 200, the rest 400 "already sent") are untouched.
- **Why it is race-free:** MongoDB applies an update to one document atomically, so simultaneous sends run one after another and each one's "current" becomes the next one's `history` entry. Nothing is read first, so a stale read cannot overwrite anything, and there is no `at` comparison and no "try again" 400. If two first sends both try to create the record at the same instant, the unique index `trip_check_one_per_kind` lets one insert win and the other gets E11000, which is retried (up to 10 times) and then runs as a normal update. Exactly one PRE record per trip is still guaranteed by the unique index.
- Note: `at` is stamped when the request is handled, so the order in `history` is the order the database applied the sends, not necessarily the `at` order.
- **Tests:** e2e `A (round 4): 3 and 5 simultaneous first sheets on 40 trips each` (80 trips, 320 sends): every send 200, one PRE record, `history` length == sends - 1, all different odometers present, history entries carry their items. e2e `simultaneous re-sends with an override reason keep every earlier reason and failed item` (1 + 4 simultaneous, five different reasons all kept, failed items kept). Unit tests (service spec): the save is one pipeline upsert with no earlier read; sends in a row keep all earlier ones in history in order, and a lost create race (E11000) is retried. The in-memory model in the unit spec now emulates the pipeline.

### 2. Unknown automatic check kind
`evaluateAutoCheck` no longer falls through to PASS "Check completed"; it returns FAIL "This automatic check is not set up. Ask your operator or Abra support." Unit test added. `rest` (no earlier trip passes), `manifest` and everything else unchanged.

A-new-2 (start-up on a database that already holds duplicate END rows) is left as documented.

### Numbers (Node 24.22.2, MongoDB 7.0 replica set from conda-forge, Redis, fresh mongod before every e2e run)
| check | result |
|---|---|
| `npx tsc --noEmit` (backend) | 0 errors |
| `npm test` (backend unit) | **109 suites, 1101 tests, all passed** (was 1098; +3) |
| Phase 9 e2e `driver-phase9.e2e-spec.ts` x5, fresh mongod each | **46 of 46** in all 5 runs (was 45; +2 new tests, -1 replaced old 3-sheet test) |
| Phase 5 `trip-operations.e2e-spec.ts` | **14 of 14** |
| the two new simultaneous tests, 10 runs in a row (`-t "round 4"`) | **2 of 2 passed in all 10 runs** |

Unit suite: one run (while e2e work was still using the machine) showed 1 failed test of 1101; I did not capture which one; three later runs were 1101 of 1101.

Environment note: an earlier batch of my runs showed `ECONNREFUSED 127.0.0.1:27017` in some runs. That was my own start script (new mongod started before the old one had exited), not the code; after making the script wait, all runs above were clean. Two intermediate failures of my new tests came from my own test code (an ordering assertion on `at`, and failing a question that is not blocking in an isolated run) and were corrected in the test, no assertion in an existing test was changed.
