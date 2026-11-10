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
