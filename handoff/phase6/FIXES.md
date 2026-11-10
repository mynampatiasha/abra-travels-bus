# Phase 6 fixes, round 1 (Claude tester, 10 November 2026)

Tested commit: the merge of origin/main into claude/phase6-payouts-2bb5a6 (builder commit a29b29c + main 8cd2a66 or later). Result: **FIXES READY round 1**. No code bug was found and no code fix is needed: tsc and the whole unit suite pass. The status is not PASSED only because the settlements e2e and the Flutter checks could not be run in the cloud (see NOT RUN). Run them elsewhere, then the status can become PASSED.

## Merge of origin/main (rule C8, keep both sides)
Three real conflicts, all append-only lists, resolved by keeping both sides:
- `audit-logs/schemas/audit-log.schema.ts` and `audit_log_admin_manage.service.ts`: main's `announcement.*` actions and Phase 6's `settlement.*`, `payout.*`, `gst-statement.downloaded`, `payout-file.downloaded` are all there.
- `packages/shared_permissions/test/shared_permissions_test.dart`: the count line. Builder said 95, main said 97. Set to **102** (97 + 5 settlements keys).
Auto-merged cleanly: workers.module.ts, permission-catalog.ts, permission_keys.dart, system-roles.ts. No handoff file conflicted. No line of main was removed or changed.
Permission count checked by loading the real catalogue in jest: **102**.

## What I ran (real numbers)
Needed Node 24 (package.json engines >=24.9 <25; the machine had 22, which makes jest fail on ESM), so I installed Node 24.22.2 for the run.
- `npx tsc --noEmit` in backend: 0 errors.
- `npm test` in backend (before my test file): 100 suites, 1007 tests, all passed. The known timing test in queue-registry.service.spec.ts passed this time too.
- After adding my own spec (12 tests): 101 suites, **1019 tests, all passed**.
- Tester edge-case spec `backend/src/modules/settlements/tests/settlement-maths-tester.spec.ts`: 12 passed. Covers roundDiv half up and refusal of bad input, float-prone percents, odd-paisa coupon split, gross floor at 0, reversal capped at commission, fully discounted booking (no divide by zero), 2000 random refund splits (parts always add up to the reversal of the total, never negative, never above commission), refund fee larger than amount, negative net, empty settlement with carry only, India-day boundary at 18:30 UTC, cycle ranges and bad custom cycles.

## NOT RUN (plainly)
- **Settlements e2e (settlements.e2e-spec.ts, 33 tests): NOT RUN.** This cloud box has no MongoDB (no mongod; fastdl.mongodb.org and repo.mongodb.org answer 403 from the proxy; no Docker daemon). Redis exists but is useless without Mongo. The builder's claim of 33/33 on their PC is theirs, not verified by me.
- **Flutter analyze, widget tests, parity test: NOT RUN.** No Flutter SDK; the Dart SDK download host (storage.googleapis.com) answers 403. The parity count was instead verified through the backend catalogue (102) and the test constant was set to 102 by hand; the Dart parity test itself has not executed.
- Not run by anyone: real trips (Phase 5 not wired into this branch's test), the worker process on its own, notifications.

## Items checked in the code (read against the contracts)
1. C24 maths (settlement_maths.ts): net = gross - commission - refunds + adjustments + carried forward, integers only, one rounding function (half up), commission reversal done as difference of cumulative values so parts add up. GST and the convenience fee are not in gross or in refunds (refund counts amount minus tax-and-fee). OK. Refund only bearer OPERATOR and COMPLETED: stated in the maths and the builder's e2e; I did not run the e2e.
2. Payout worker: PayoutWorker calls `sendDue`, which returns at once unless `PAYOUT_TRANSFERS_ENABLED === true && !isProduction`; env default false; only DevelopmentPayoutGateway (DEV-PAYOUT-... reference). No Razorpay, fetch, axios or http URL anywhere in settlements or the worker (grep). OK.
3. `/admin/settlements` has `PlatformStaffOnlyGuard` (userType must be STAFF) plus a `settlements.*` permission on every route. `/client/settlements` calls `operatorOf(actor)` (OPERATOR_STAFF with operatorId only) on every call and scopes by it; other operator's id is meant to answer 404 (proved only by the builder's e2e, not rerun here).
4. GST statement: CSV first and last row carry `DRAFT - NOT ACCOUNTANT-APPROVED`, JSON `status`, header `X-Statement-Status`, file name `gst-statement-DRAFT-...`; download audited. OK.
5. Audit actions for every human move exist in the schema and label map; sensitive ones are marked.

## Bugs found and fixed
None in Phase 6 code. No request written to REQUESTS.md.

## Items still to do / owner decisions
- **Run the e2e (33 tests) and the Flutter checks on a machine with Mongo replica set, Redis and Flutter**, then set STATUS to a final PASSED. Until then this is a code-and-unit PASS only.
- (a) **Rule C24's commission give-back on refunded fare needs the owner's accountant to confirm.**
- (b) REPORT.md says the owner "confirmed keep it in chat on 6 November". The coordinator did not send that. **Treat it as UNCONFIRMED.**
- (c) **The real money transfer, Razorpay Route and the GST statement approval are not done and stay with the owner.** Keep PAYOUT_TRANSFERS_ENABLED=false.
- Minor: permission-catalog.ts is over the lint max-lines (548); it was already over on main.


## Round 1, cloud verification (cloud session, 10 November 2026)
Branch claude/phase6-payouts-2bb5a6 at 0ba5013 (plus the proof-of-life file). Result: **PASSED**. No Phase 6 code was changed; no bug found.
Environment: Node 24.22.2, MongoDB 7.0 replica set (conda-forge), Redis, Flutter 3.47.9, all as in the maincheck recipe.

| Check | Result |
|---|---|
| `npx tsc --noEmit` (backend) | 0 errors |
| `npm test` (backend unit) | 101 suites, 1019 tests, all passed |
| Settlements e2e, run 1 (fresh mongod) | **33 of 33 passed** (9.2 s) |
| Settlements e2e, run 2 (fresh mongod) | **33 of 33 passed** (5.5 s) |
| `flutter test`, packages/shared_permissions | 16 passed, parity with backend catalogue (102) holds |
| apps/client_portal `flutter analyze` | 1 issue (info, places_client_manage_screen.dart), same as main |
| apps/client_portal `flutter test` | 81 passed, 0 failed |
| apps/admin_app `flutter analyze` | 16 issues; identical list to main (diffed, none new) |
| apps/admin_app `flutter test` | 289 passed, 12 failed. **The same 12 fail on main (280 passed, 12 failed)**; the branch adds 9 passing tests (settlements_test.dart) |

The 12 admin_app failures on main are in payout_test.dart (10), admin_app_test.dart (1, operators detail) and phase5_admin_safety_test.dart (1). Cause: Flutter 3.47 assertion "ListTile wrapped in a DecoratedBox with a background colour". Not Phase 6 code, so not touched; request R-cloud-1 written in handoff/REQUESTS.md.

### Operator and staff isolation (item 4), tests that prove it
In `backend/src/modules/settlements/tests/settlements.e2e-spec.ts`, all passed in both runs:
- "the operator portal / shows an operator only its own settlements": operator B calling `GET /client/settlements/<A's id>` and `/<A's id>/statement.pdf` gets **404**; each operator's list holds only its own rows.
- "who may do what / an operator cannot reach the admin endpoints": operator owner gets **403** on `/admin/settlements` and `/admin/settlements/generate`.
- "support has no access to settlements": 403 on admin routes; accounts get 403 on payout-file, GST statement and payouts.
Code agrees: `/admin/settlements` has PlatformStaffOnlyGuard; the client controller scopes every call by `operatorOf(actor)`.

### Still open (owner, unchanged)
Accountant confirmation of rule C24 and the GST statement; the "owner confirmed" note in REPORT.md stays unconfirmed; real Razorpay Route transfers not built; keep PAYOUT_TRANSFERS_ENABLED=false. Not run by anyone: Phase 5 trips wired in, the worker as its own process.
