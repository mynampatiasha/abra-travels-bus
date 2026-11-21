# Phase 9 fixes, round 3 (Claude tester, 10 November 2026)

Result: **FIXES READY round 3** (not PASSED). B and C are proven fixed. A is fixed for what it promised first (two End-of-trip sheets at once, and the database refusing a second END or PRE row), but I found that the part "three simultaneous first Before-you-start sheets all succeed and leave one record with history kept" is **not reliable**: the fixer's own test failed once for me in the sweep, and my probe loop shows that a simultaneous send often answers 400 "try again" and, rarely, loses an earlier submission without a trace (A-new-1 below). Also, the app **refuses to start** on a database that already holds duplicate END rows (A-new-2, reported plainly as asked). Everything else (tsc, unit, Phase 9 and Phase 5 e2e, wide sweep, Flutter) shows nothing new.

Tested commit: **cdc07f8** (phase9-cloud, plus my start file a3243a0). Tester-start file: handoff/phase9/TESTER3_STARTED.txt.

## Merge of origin/main
`git log origin/main -1` = **7bf3286**. It is already contained in phase9-cloud (`git merge-base --is-ancestor origin/main HEAD` true, the fixer merged it in round 3). Nothing to merge, so no main line changed. The permission count is **108** (main's 102 + Phase 9's 6): `shared_permissions_test.dart` has `hasLength(108)` for the backend catalogue and `flutter test` in packages/shared_permissions passes (below).

## What I ran (Node 24.22.1, MongoDB 7.0 replica set from conda-forge, Redis, Flutter 3.47.9; fresh mongod before every e2e run)
- `npx tsc --noEmit` (backend): **0 errors**.
- `npm test` (whole backend unit suite): **109 suites, 1098 tests, all passed**.
- Phase 9 e2e `driver-phase9.e2e-spec.ts`: **45 of 45 passed** on the first run; in the sweep (batch 3) it ran again and **44 of 45**: the new test "A: three first Before you start sheets at once" got `[200, 200, 400]` instead of `[200,200,200]`. Four more single runs: 45 of 45 each. So 1 failed run in 6 (see A-new-1).
- Phase 5 e2e `trip-operations.e2e-spec.ts`: **14 of 14 passed**.
- Wide e2e sweep on this branch: all **82** `*.e2e-spec.ts` in backend/src except redis-outage = 11 batches of at most 8 (the last has 2), fresh mongod per batch, `--runInBand`:

| batch | files | tests passed / total | note |
|---|---|---|---|
| 0 | 8 | 72 / 73 | the one failure is `transaction-layer` "runs against the abra_travels_test database": my run named the database `abra_sw_batch_00_test`, the test insists on `abra_travels_test`. Re-run alone with that name: **8 of 8 passed**. So batch 0 = 73 of 73. |
| 1 | 8 | 111 / 111 | |
| 2 | 8 | 106 / 106 | |
| 3 | 8 | 128 / 129 | the A-new-1 timing failure above |
| 4 | 8 | 93 / 93 | |
| 5 | 8 | 88 / 88 | |
| 6 | 8 | 82 / 82 | |
| 7 | 8 | 79 / 79 | |
| 8 | 8 | 117 / 117 | |
| 9 | 8 | 142 / 142 | |
| 10 | 2 | 12 / 12 | |

  Total **1032 tests, 1030 passed, 2 failed**: one is my database-name override (transaction-layer, passes 8 of 8 when named correctly), the other is the A-new-1 timing flake. The old `authorization.e2e-spec.ts` failure is gone (main's operator-admin role fix is in).
- Flutter (flutter pub get touched `pubspec.lock` and `apps/driver_app/analysis_options.yaml`; I reverted both, nothing of mine in the tree):
  - packages/shared_permissions: analyze no issues; `flutter test` **16 passed**.
  - apps/driver_app: analyze **no issues**; `flutter test` **26 passed** (was 25; +1 for the location hint).
  - apps/client_portal: analyze **1 issue**, the known `places_client_manage_screen.dart:649` (use_null_aware_elements, from main); `flutter test` **88 passed**.
  - apps/admin_app: analyze **16 issues** (same as main); `flutter test` **297 passed, 12 failed**: 10 in payout_test.dart, 1 in admin_app_test.dart (operators detail tabs), 1 in phase5_admin_safety_test.dart. Exactly the 12 known; nothing new. No Dart file of admin_app or client_portal changed in round 3.
- My own probe specs (4 temporary files, ran against the real app and database, deleted, never committed; `git status` clean apart from this report).

## Item A: unique END/PRE record
Code: `trip-check.schema.ts` adds the unique index `trip_check_one_per_kind` on `{kind, tripId}`; the real app builds indexes at start through `IndexBootstrapService` (`autoIndex` is off in `database.module.ts`). `driver_rules_driver.service.ts` turns code 11000 on the END save into the "already sent" sentence (400).
- **Two simultaneous End sheets: FIXED.** Five rounds of 2 simultaneous `POST /driver/trips/:id/end-checklist` on an IN_TRANSIT trip, and one round of 6: every round gave exactly **one 200 and the rest 400** "End of trip was already sent for this trip and cannot be changed.", exactly **one END record**, trip **ARRIVED**.
- **Database refuses a second row: PROVEN.** Inserting a copy of the END row straight into `tripChecks` gave **code 11000**; inserting a PRE row twice gave 11000 on the second. Index list on the live database shows `trip_check_one_per_kind {kind:1, tripId:1} unique` next to the old non-unique `tripId_1_kind_1`.
- **Round 2 item 3 still holds.** "Before you start" on DEPARTED, IN_TRANSIT, DELAYED, ARRIVED, CANCELLED, COMPLETED: all **400**. "End of trip" on SCHEDULED, BOARDING, CANCELLED: **400** with **0** check records. A re-send before departure: first send with a failed `tyres` item and an override reason "Spare tyre fitted" (OVERRIDDEN), then a clean re-send: one record (PASSED) whose `history` holds the first submission with `override.reason` "Spare tyre fitted" and the failed item `tyres`.
- **A-new-1 (low/medium, new): simultaneous first "Before you start" sheets are not reliably "all 200, one record, history kept".** Probe: 40 trips, each with 3 or 5 simultaneous first sends of the same sheet. Always exactly one PRE record, never a 500. But: of 20 triples only 8 gave `200,200,200` with history 2; 10 gave `200,200,400` (the 400 says "The check was just changed by another request. Please try again."); 2 gave `200,200,200` with **history 1** (a submission is missing); once `200,200,400` with **history 0** (two accepted sends, the first one's answers overwritten, no history entry). Cause in `saveCheckKeepingHistory`: (1) when two requests both read "no record yet", both do an upsert; the second upsert simply matches the record the first created and `$set`s over it, so the first sheet is lost with no history (the duplicate-key retry only covers the case where both upserts insert at the very same moment); (2) the re-send guard `at: existing.at` compares millisecond timestamps, so two writers with the same `at` both match and one history entry is lost. The "try again" 400 is the round 2 design and is harmless. The loss of the earlier sheet is the part that matters (evidence for an override reason can vanish); it needs two sends within a few milliseconds, which a double tap on a slow connection can produce. The fixer's e2e test for this is timing dependent (it failed once in 6 runs here) and its assertion `[200,200,200]` is stricter than the code guarantees. Not fixed by me.
- **A-new-2 (reported plainly, not fixed): a database that already holds duplicate END rows makes the app fail to start.** I created `tripChecks` with the old non-unique index and two END rows for one trip, then booted the real application module against it: start **FAILED** with `Index creation failed for model TripCheck: Index build failed ... E11000 duplicate key error collection ... index: trip_check_one_per_kind dup key: { kind: "END", tripId: ... }`. Not silent, not a warning, no unhandled rejection: a hard error naming the index and the trip. The fixer already said no live database should hold Phase 9 records (Phase 9 is not on main); the fix for such a database is to delete the extra row first. Still, any environment that ran the old code (a staging database, the round 2 probe database) needs that clean-up before this build can start.

## Item B: operator unlock
**FIXED.** As OPERATOR_ADMIN against the real database, `PATCH /client/driver-rules/items/:id?kind=pre` for each of licence_valid, bus_docs_valid, location_on, fit, alcohol: `{locked:false}` and `{scope:'LONG',locked:false}` both **400 "This is part of the Abra minimum and cannot be unlocked."** (10 of 10). `{scope:'LONG'}` alone on licence_valid: **200** with the item identical before and after (scope still ALL, locked true). Admin side on the defaults for licence_valid: `{locked:false}` 400 "cannot be unlocked", `{scope:'LONG',locked:false}` 400 same, `{active:false}` 400 "cannot be turned off", `{level:'WARN'}` 400 "Cannot change severity of locked Abra minimum item." Unchanged from round 2.

## Item C: automatic checks with no data
**FIXED.** Probed with the default rules, one trip per case (BOARDING), each driver sending a sheet with every driver-answered item correct:
- Driver with **no crew/licence record**: licence_valid FAIL "No licence expiry date on file. Ask your operator to add it."; submit 400 "...this check is part of Abra's minimum and cannot be overridden"; Start trip 400 "You cannot start yet: "Your driving licence is valid" is not OK..."; the same with an override reason written: still 400 both times.
- Crew record with a licence document **without a date**, and crew record with **no licence document**: same FAIL message, same refusals, override refused.
- Bus with **no papers**, bus with only an **undated** paper, and a trip with **no busId**: bus_docs_valid FAIL "No bus papers on file for this bus. Ask your operator to add them."; submit and Start refused; override refused.
- Adding a valid licence (to the no-record driver) and a valid RC (to the no-papers bus): licence PASS "Valid till 10 Nov 2027", bus PASS "Papers on file and valid" (old messages). Expired licence: FAIL "Licence expired on 10/11/2025. Give the new copy to your company."; expired RC: FAIL "Expired: RC. Upload the new copy." (unchanged).
- **Location**: the item comes back as `type yesno`, `bad "No"`, `hint "Is location sharing on? Switch it on in your phone settings, then answer Yes."` and no autoResult. No answer: 400; "No": 400; "No" with an override reason: 400 (locked); Start before a good sheet: 400; "Yes": 200; Start trip then **200, trip IN_TRANSIT**.
- Read of `evaluateAutoCheck` in full, every automatic item and what it does with no data:
  - `licence` (licence_valid, locked, BLOCK): no data = FAIL.
  - `busdocs` (bus_docs_valid, locked, BLOCK): no bus papers with a date, or no busId = FAIL; a bus that is not ACTIVE = FAIL; an expired paper = FAIL.
  - `location` (location_on, locked, BLOCK): never auto; driver must answer Yes.
  - `rest` (not locked, BLOCK): **no earlier ARRIVED trip for the driver = PASS "Rest hours verified"**, and an invalid driver id also passes. That is the only item that passes with no data. It is arguably right (no previous trip means nothing to rest from) and the owner's decision named licence, papers and location only, but it is not "fails when data is missing". Operators may switch it off, it is not locked. Flag for the owner.
  - `manifest` (WARN, never blocks): no bookings = PASS "Everyone is checked in". Fine (nothing to check in).
  - Any other auto kind falls through to PASS "Check completed". Not reachable through the API (operator and admin item creation store `auto: ''`, and an item with no auto kind is treated as an ordinary question), only through a hand-edited stored rule. Low; worth a FAIL default if the owner wants the rule "missing = fail" to be complete.
  - End-of-trip and report "auto" items are computed numbers for the frozen snapshot, not pass/fail checks.

## Phase 5 start flow and the changed test
Phase 5 `trip-operations.e2e-spec.ts` passes 14 of 14. `git diff 2c98f34 HEAD` of that file: **only test data seeded** (one `operator_crew`, one `crew_documents` DRIVING_LICENCE with a future `validTill`, one `bus_documents` RC with a future `validTill`, a `tripBusId` used as the trip's `busId` instead of a random id). 8 lines added, 1 changed, **no assertion removed or weakened**, no Phase 5 source changed.

## Anything else new
- Nothing else new. The `Duplicate schema index on {"operatorId":1} for model "DriverRule"` mongoose warning prints at start (index declared twice in `driver-rule.schema.ts`); harmless, noted.

## NOT RUN
- `redis-outage.e2e-spec.ts` (5 tests): needs Docker, not available here.
- No Flutter app was run against a live backend; screens not compared with prototypes (the new hint line is only covered by the fixer's widget test).
- `POST /files/proofs` upload not exercised.
- Main itself was not re-run for the Flutter comparison; I used the known numbers (admin_app 16 issues / 12 failures, client_portal 1 issue).

## To fix before PASSED (small)
1. `saveCheckKeepingHistory` (driver_rules_driver.service.ts): make the first-send path unable to overwrite an existing record (insert, or upsert with the whole record only in `$setOnInsert`, and on "already exists" go to the re-send path), and make the re-send guard compare something that cannot collide (a version counter or the history length instead of the millisecond `at`). Then the e2e assertion `[200,200,200]` is true every time, or loosen it to "no 500, one record, no sheet lost" if a "try again" 400 is acceptable.
2. Decide and tell the owner: a database with duplicate END rows blocks start (A-new-2). Either a one-off clean-up note in the deploy steps, or have the bootstrap log a clear message.
3. Owner: `rest` passes with no earlier trip; unknown auto kinds pass.

---

# Phase 9 fixes, round 2 (Claude tester, 10 November 2026)

Result: **FIXES READY round 2**. Items 1 to 4 are proven fixed against the real app and database, and tsc, unit, the Phase 9 and Phase 5 e2e and Flutter show nothing new. I did not set PASSED because I found two small new problems (A and B below), one of them in the new round 2 code, and one place where the brief said "must be refused" but the server answers 200 (B). Both are low.

Tested commit: merge commit **0d77da6** (origin/main 354f8a6 merged into builder/fixer 9ff8560 and my start commit 38deade). The tester-start file is handoff/phase9/TESTER2_STARTED.txt.

## Merge of origin/main
Main was 2 commits ahead (the seat-lock timer shutdown fix: `seat_locks_customer.service.ts`, `live_updates_channel.service.ts`, two new specs). Merged with no conflict, no permission, rbac, shared_permissions or BOARD file touched by main, so the permission count stays 108 (main's 102 + Phase 9's 6) in `shared_permissions_test.dart`; `flutter test` in packages/shared_permissions: **16 passed**. Nothing of main was changed or removed.

## What I ran (Node 24.22.2, MongoDB 7.0.34 replica set from conda-forge, Redis, Flutter 3.47.9)
- `npx tsc --noEmit`: **0 errors**.
- `npm test` (whole unit suite): **109 suites, 1090 tests, all passed** (fixer 107 / 1086, plus main's 2 new suites with 4 tests; the old 106 / 1054 is round 1).
- Phase 9 e2e `driver-phase9.e2e-spec.ts`, fresh mongod: **38 of 38 passed**.
- Phase 5 `trip-operations.e2e-spec.ts`, fresh mongod: **14 of 14 passed**.
- My own probe spec (16 tests, temporary, deleted, never committed): 16 of 16 passed in the end. Details per item below.
- Wider e2e sweep on the merged branch: all 82 spec files except redis-outage = **81 files, 11 batches of at most 8, fresh mongod per batch**. Result: **1025 tests, 1024 passed, 1 failed**. The one failure is `authorization.e2e-spec.ts` "shows a caller only the roles they could assign" (known on main, being fixed elsewhere; same expected/received as before). Per batch passed: 73, 111, 106, 122, 93, 88, 82, 78 (+1 failed), 106 (+11 payout-cfg-admin, see next), 142, 12. Two sweep hiccups that were the environment, not the code: batch 3 first ran with mongod dead (122 of 122 "connection refused"), rerun on a fresh mongod passed 122 of 122; `payout-cfg-admin.e2e-spec.ts` needs `MONGODB_URI` set to a `*_test` database, without it its 11 tests fail at setup; with `MONGODB_URI=mongodb://localhost:27017/abra_payoutcfg_test?directConnection=true` it passed **11 of 11**. So the builder's "payout-cfg-admin 11 failures" are only the missing variable.
- Flutter, compared with what is known on main:
  - driver_app: `flutter analyze` no issues; `flutter test` **25 passed**.
  - client_portal: `flutter analyze` **1 issue** (`places_client_manage_screen.dart:649`, the known main issue, R-cloud-2); `flutter test` **88 passed**.
  - admin_app: `flutter analyze` **16 issues** (same count as main); `flutter test` **297 passed, 12 failed**: 10 in payout_test.dart, 1 in admin_app_test.dart (operators detail tabs), 1 in phase5_admin_safety_test.dart. Exactly the 12 known; nothing new. No Dart file changed in round 2, as the fixer said.

## Round 1 items
1. **FIXED (locked minimum).** Code: `updateItem` in `driver_rules_admin_manage.service.ts` refuses `active:false`, `locked:false` and a weaker level for a locked item. Probe as ADMIN against the real database, on `licence_valid` and `bus_docs_valid` (pre) and for every locked item in both lists (licence_valid, bus_docs_valid, location_on, fit, alcohol): PATCH `{active:false}`, `{locked:false}`, `{active:false,locked:false}`, `{locked:false,level:WARN}`, `{level:WARN}`, the toggle route and DELETE all answered **400** with plain sentences ("This is part of the Abra minimum and cannot be turned off." / "... cannot be unlocked." / "Cannot change severity of locked Abra minimum item." / "Abra's minimum cannot be removed"). The defaults afterwards still read locked, active, BLOCK. A new operator copy made afterwards had the full minimum. On an operator copy: `{active:false}`, `{active:false,locked:false}`, the toggle and DELETE answer 400 with a plain message. **But** `PATCH {locked:false}` alone on an operator copy answers **200** and changes nothing (the copy still reads locked, active, BLOCK afterwards): it is ignored, not refused (see B). Abra push: I removed `bus_docs_valid` from an operator copy in the database; `POST /admin/driver-rules/push-minimum` answered "1 item(s) added" and the item came back as locked, active, BLOCK.
2. **FIXED (atomic review).** Code: the conditional `updateOne` (status SUBMITTED only) now runs with `{ session }` in the same `transactions.run` as the outbox record and audit row, in both `approveReport` and `returnReport`. Probe, forcing a failure once in `AuditLogService.record` and once in `OutboxService.record`, for approve and for send back (4 cases): each answered 500, the report stayed SUBMITTED, `reviewedBy` and `reviewComment` were empty, 0 audit rows and 0 `report.reviewed` events; the retry answered 200, status APPROVED / RETURNED, exactly 1 audit row and 1 event. Races: 3 simultaneous approves gave 200, 400, 400 with 1 audit row and 1 event; approve and send back at once gave 200 + 400 with exactly 1 audit row and 1 event in total.
3. **FIXED (trip states, evidence kept).** "Before you start" by trip state: SCHEDULED 200, BOARDING 200, DEPARTED / IN_TRANSIT / DELAYED / ARRIVED / CANCELLED / COMPLETED all **400** "This trip has already left or is closed...". "End of trip": SCHEDULED and BOARDING and CANCELLED **400** "This trip has not left yet..." with the trip unchanged, 0 END records; DEPARTED, IN_TRANSIT, DELAYED, ARRIVED 200 and the trip ends as ARRIVED with 1 END record. Re-send before departure, three sends (override with reason "reason one" and a failed extinguisher, then a refused send, then a good send): current record PASSED; `history` holds 2 earlier submissions, the first OVERRIDDEN with override reason "reason one" and the failed item, the second the refused WARNINGS one. Three simultaneous first sends: all 200, still 1 record. Forcing the audit write for the END check to fail after the trip ended: 500, trip is ARRIVED, 0 END records, and a re-send is accepted (ARRIVED is allowed), so it is recoverable. Phase 5 start flow still passes (Phase 5 e2e 14/14 and "answering everything lets Start trip work" in the Phase 9 e2e).
4. **FIXED (ids).** No `Date.now().toString(36)` left in `modules/drivers`. Ids are prefix + 16 random hex characters (`c46198fc333bd9551`). 200,000 ids made in one loop: all distinct; 40 simultaneous adds on an operator copy: every id in the copy distinct.
5. **Unchanged, as intended (owner decision, not failed).** Probe: a driver with no licence record and no bus documents sends "Before you start" and gets 200 PASSED; licence_valid "No expiry date on file for your licence" PASS, bus_docs_valid "No bus papers with a date on file" PASS, location_on "Sharing is on" PASS.

## New, found this round (low)
- **A. Two End-of-trip sheets sent at the same moment both succeed and give 2 END records.** Probe: two simultaneous `POST /driver/trips/:id/end-checklist` on one IN_TRANSIT trip both answered 200 and left 2 END rows. The "already sent" check (`tripChecks.exists`) is read first and the record is a plain `create`, so there is no guard; a double tap on a slow connection can do it. The trip itself is fine (ARRIVED). Fix: a unique index on `{tripId, kind:'END'}` (or conditional upsert) and turn the duplicate-key error into the "already sent" sentence.
- **B. Operator `PATCH {locked:false}` on a locked item answers 200 instead of a refusal.** Nothing changes (verified), so the minimum is safe; the admin side refuses with "cannot be unlocked". For consistency the operator side should answer 400 the same way.
- Note (existing behaviour, not new): 40 simultaneous adds to one operator copy kept only 27 of them (one document, last save wins; no error shown). Ids were unique. The fixer named the same weakness for the defaults.
- Note: the END check is saved after `endTrip` succeeded, so if saving the check fails the trip is ARRIVED with no END record; the driver can re-send (shown above). Fine, but it is not one unit.

## NOT RUN
- `redis-outage.e2e-spec.ts` (5 tests): needs Docker, not available.
- No Flutter app was run against a live backend; screens not compared with prototypes.
- `POST /files/proofs` upload not exercised.
- Main itself was not re-run for the Flutter comparison; I used the known numbers (admin_app 16 issues / 12 failures, client_portal 1 issue).

---

# Phase 9 fixes, round 1 (Claude tester, 10 November 2026)

Tested commit: the merge of origin/main (3d617f0) into phase9-cloud (builder f637306, tester-start ad59652), merge commit **22c00c6** (the fix-list commit follows it). Result: **FIXES READY round 1**. The merge is clean, tsc, unit, the Phase 9 e2e and the Phase 5 trip-operations e2e all pass and Flutter shows nothing new from Phase 9. It is not PASSED because I found real defects against the brief (items 1 to 3 below) that need a fix.

## Merge of origin/main (rule C8, keep both sides)
Two conflicts, both in the Flutter mirror of the permission list; everything else auto-merged (audit-log schema and labels, permission-catalog.ts, system-roles.ts, BOARD.md).
- `packages/shared_permissions/lib/src/permission_keys.dart`: kept main's 5 `settlements*` keys and Phase 9's 6 `driver-rules.*` / `driver-reports.*` keys, in the constant list and in `all`.
- `packages/shared_permissions/test/shared_permissions_test.dart`: the count. Builder 103, main 102. Set to **108** (102 + the 6 Phase 9 keys).
No line of main was removed or changed.
Permission count checked two ways: a jest spec loading the real `PERMISSION_CATALOG` gives **108 keys, and the Dart file has the same 108, none on one side only** (temporary spec, deleted again); `flutter test` in packages/shared_permissions: **16 passed** (parity included).

## What I ran (real numbers)
Environment: Node 24.22.2, MongoDB 7.0 from conda-forge as a replica set (fresh data dir before every e2e run, open-file cap 20000), Redis, Flutter 3.47.9.
- `npx tsc --noEmit` (backend): 0 errors.
- `npm test` (backend unit): **106 suites, 1054 tests, all passed** (the queue-registry timing test passed).
- Phase 9 e2e `drivers/tests/driver-phase9.e2e-spec.ts`: **29 of 29 passed** (fresh mongod).
- Phase 5 e2e `trip-operations/tests/trip-operations.e2e-spec.ts`: **14 of 14 passed** (fresh mongod). Note the builder changed step 7 of this test (see item 7).
- Extra batch on the merged code, fresh mongod, 7 files (the 6 rbac e2e files and audit-log-admin): 78 of 79 passed. The one failure is `authorization.e2e-spec.ts` "shows a caller only the roles they could assign", the known failure on main (maincheck item B). Nothing new.
- driver_app: `flutter analyze` no issues; `flutter test` **25 passed**.
- client_portal: `flutter analyze` **1 issue**, `flutter test` **88 passed**. The issue is `lib/features/places/places_client_manage_screen.dart:649` (use_null_aware_elements). That is a Phase 7A file and `git diff origin/main` on it is empty, so it comes from main, not from Phase 9. I did not run analyze on main itself. Request R-cloud-2 written.
- admin_app: `flutter analyze` **16 issues** (same count as main); `flutter test` 297 passed, **12 failed**: 10 in payout_test.dart, 1 in admin_app_test.dart (operators detail tabs), 1 in phase5_admin_safety_test.dart. Exactly the 12 known from main; none in a Phase 9 file.
- Tester probe spec (temporary, deleted, not committed) against the real app and database for the edge cases below.

## Items checked and fine
- Start hook (`trip_start_hook.service.ts`): refuses with a plain reason when a blocking item failed, is unanswered, or "Before you start" was never sent and the operator has blocking items; warnings never block; override with a written reason works only for items outside the locked minimum (the submit refuses a failed locked item even with a reason: e2e line 230). Phase 5 start flow still passes (14/14).
- Each operator edits only its own copy (own `driver_rules` document, unique index on operatorId); operator B's copy was unaffected by A's edits (e2e). Operator cannot remove, switch off, weaken, re-scope or unlock the locked minimum (e2e line 179; the update service ignores `locked`, `scope`, `opts` for locked items).
- Abra push of the minimum: puts a removed locked item back and forces locked / BLOCK / active for every operator (code and e2e line 396).
- Frozen numbers: computed by the system from real records, stored in `snapshot.totals` at send (e2e: 3 live passengers, 2 no-shows, 1 SOS, 450 km from the odometer). Probe: a driver adding `snapshot` to a send or patch body gets 400 (unknown field refused); after send and after approve a driver edit gets 400 "already sent"/"approved"; `snapshot.totals.pax` stayed 3.
- Approve and send back: conditional update, so two at once cannot both win. Probe: two simultaneous approves gave one 200 and one 400, exactly one `driver-report.approved` audit row; return after approve gave 400. (But see item 2 for atomicity with the audit.)
- Access: probe: an OPERATOR_ADMIN calling `/admin/driver-rules`, `/admin/driver-reports` and `/admin/trip-checks` got 403 on all three (PlatformStaffGuard works). Another operator's report id answers 404 (get and approve), another operator's trip-check list is empty. Another driver's report id answers 404; another driver cannot open or send a trip's checklist (e2e). View-only role (BOOKING_STAFF) gets 403 on rules and on approve (e2e). Non-drivers get 403 on `/driver/reports/*`.
- CSV: probe: an operator item named `=HYPERLINK("http://x","y")` exported as `"'=HYPERLINK(""http://x"",""y"")"` (formula neutralised by `cellText`; all Phase 9 exports use `csvQuote`).
- No sample data: `driver_mock_db.dart` and `driverMockDbProvider` are gone; grep for `driverMockDbProvider`, `driver_mock_db`, `Not connected yet` in apps/driver_app and the Phase 9 files of admin_app (features/operators) and client_portal (features/crew): no hits. ("Not connected yet" still exists in other phases' pages: admin settings, staff, popular routes, offers, reports, dashboard; client_portal commission, staff roles, dashboard; customer_app seat selection. Not Phase 9, not touched.)
- Writes outside Phase 9: grep of `backend/src/modules/drivers` finds no write to refunds, settlements, payouts, bookings or trips. The only database writes are to driver_rules, rule_defaults, tripChecks, driverReports (and audit/outbox). Trip status changes happen only by calling Phase 5's `TripOperationsCoreService.endTrip` and the existing start flow. The reads of operator_crew, crew_documents, buses, bus_documents, check_in_records, sos_alerts are read-only.

## Still to fix (round 2)
1. **Staff can switch off, unlock and delete the locked minimum on the Abra defaults.** File `backend/src/modules/drivers/driver_rules_admin_manage.service.ts`, `updateItem` (about lines 236 to 275). It only refuses a weaker `level`; it accepts `active: false` and `locked: false`. Probe as ADMIN: `PATCH /admin/driver-rules/defaults/items/licence_valid?kind=pre {"active":false}` gave 200 (licence check now off in the defaults); `PATCH .../bus_docs_valid {"locked":false}` gave 200 and the following `DELETE` gave 200 (bus papers check gone); a fresh operator copy created afterwards (operator B) inherited licence off and bus papers missing, and the start hook falls back to these defaults for operators without a copy. The brief says the locked minimum cannot be switched off by an operator or by staff. Right: for an item with `locked: true` refuse `active: false` and `locked: false` in `updateItem` (same for the toggle message "Unlock it first", which should go), and add an e2e line for both. If the owner wants staff to be able to retire a minimum item on purpose, that needs a separate, audited, owner-approved path: owner decision.
2. **Approve and send back are not atomic with their audit and event.** File `driver_reports_client_manage.service.ts`, `approveReport` (the `updateOne` at about line 211, then `transactions.run` at line 222) and `returnReport` (`updateOne` at about line 281). The status changes first, outside the transaction; if the outbox or audit write then fails the report is APPROVED/RETURNED with no audit row and no `report.reviewed` event, and the owner cannot retry (second call answers "not waiting for review"). Right: do the conditional `updateOne` inside the same `transactions.run` session as the outbox and audit records (pass `{ session }`), so all three happen or none.
3. **"Before you start" and "End of trip" can be sent in any trip state, and they overwrite the earlier record.** File `driver_rules_driver.service.ts`, `submitPreTripChecklist` (upsert at about line 306 and the later one) and `submitEndTripChecklist`. Found by reading the code; I did not run a probe. (a) The pre-trip check can be re-sent after the trip has started or arrived: the upsert replaces the stored check, including the override reason and the failed items that were the audit evidence for starting past a failed check. (b) `submitEndTripChecklist` saves the END check and writes its audit row first and calls `endTrip` last; if `endTrip` refuses (trip not in progress) the END check stays saved for a trip that did not end, and the check, the audit and the trip change are not one unit. Right: refuse a PRE submit once the trip is past its pre-start states (and never replace a saved OVERRIDDEN record, or keep the earlier one as history); call `endTrip` first (or do both in one transaction) so a refused end leaves no END record.
4. **Low: rule and report ids can collide.** `driver_rules_client_manage.service.ts` and the admin service build ids as `'c' + Date.now().toString(36)` (and `'r' + ...`). Two additions in the same millisecond (two staff, or a double click) get the same id and later edits hit the wrong item. Right: use an ObjectId or random suffix.
5. **Owner decision: automatic checks pass when there is no data.** `evaluateAutoCheck`: licence with no expiry date on file returns ok ("No expiry date on file for your licence"); bus papers with no documents return ok; "Location sharing is on" always returns ok (the builder says the server has no signal). So a driver with no licence record can start under the "locked minimum". Whether missing data should block, warn, or pass is the owner's call; today it passes silently.

## Request written
R-cloud-2 in handoff/REQUESTS.md (client_portal analyze issue in a Phase 7A file).

## Item 7: the Phase 5 test was changed by Phase 9
Step 7 of `trip-operations.e2e-spec.ts` now sends "Before you start" first. Reasonable (Phase 9 changed the start rule on purpose, C14) and the test passes, but the owner should know: an operator with the default checklist can no longer start a trip without the driver sending "Before you start". Not a defect.

## NOT RUN
- **No Flutter app was run against a live backend**, and no screen was compared with the prototype pages; only widget tests with fake HTTP and the backend e2e exist. Visual parity is NOT checked.
- **Whole backend e2e (81 files) NOT run on the merged branch.** I ran the 2 Phase 9 / Phase 5 files plus 7 rbac and audit files only. The builder's whole-run notes (payout-cfg-admin 11 failures, authorization 1) are not rechecked by me beyond the authorization one above.
- `redis-outage.e2e-spec.ts`: NOT RUN (needs Docker).
- The file upload for proofs (`POST /files/proofs`) was not exercised.
- Items 3 and 4 are from reading the code, not from a probe.
