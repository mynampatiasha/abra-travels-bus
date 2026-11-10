# Phase 9 report: driver rules, trip checklists and driver reports (cloud build, round 1)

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
