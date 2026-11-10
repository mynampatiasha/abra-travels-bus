# Phase 6 REPORT: Money out, settlements and payouts

Built by: Claude (Phase 6 builder session), 6 November 2026.
Branch: `claude/phase6-payouts-2bb5a6` (the app made this name for the worktree; it is the `phase6-payouts` branch the brief asked for), cut from local `main` at 613bb5f.
Commit: **a29b29c** (one commit, not pushed, not merged).
Worktree: `D:/New_project/abra-travels/.claude/worktrees/phase6-payouts-2bb5a6`
Status: READY FOR TEST (BOARD.md row 6 updated).

## What was built

1. **Settlement maths** (`backend/src/modules/settlements/settlement_maths.ts`). Integer paise, one rounding function (half up). Rule written as contract **C24**:
   `net = gross - commission - refunds + adjustments + carried forward`.
   - gross = booking `baseFarePaise` (operator fare + commission, before GST and fee), less the part of a coupon the operator funds (`couponFunding` from Payout and fees).
   - commission = the commission stored on the booking, less the commission given back on fare the operator refunded.
   - refunds = only `bearer OPERATOR` and `COMPLETED`, counted as the fare that went back (`amountPaise - taxAndFeePaise`).
   - GST and convenience fee are never the operator's money (Abra collects them). GST on commission is worked out per line for the statement only and never taken off the net.
2. **Hold days**: read from the existing Payout and fees setting (`holdDays`). A trip counts once `status = ARRIVED` and `arrivedAt` is at least that many days old.
3. **Settlement records, adjustments, holds, payout batches**: collections `settlements`, `settlement_lines`, `settlement_adjustments`, `payout_batches`, `payout_items`. State machine DRAFT, APPROVED, ON_HOLD, PROCESSING, PAID, FAILED, CARRIED (C26). Idempotent: a booking or a refund can be claimed once ever (unique indexes), one settlement per operator per cycle, one live payout item per settlement, every move is a conditional update. Audit entries for every human move; a history list on the settlement for the worker.
4. **API and screens**
   - `/admin/settlements` (platform staff only, extra guard, because operators also hold `settlements.read`): list, number cards, export, payout file, GST statement, generate, adjustments, view with lines, approve, hold (reason + optional proof via `ProofFilesService.attach`), release hold, mark paid (reference), retry, payout batches (create/cancel), reply to queries, statement PDF.
   - `/client/settlements` (own operator only, another operator's id answers 404): list, cards, export, view, statement PDF, raise a query, save a note (note only; amounts and status cannot be changed).
   - Admin page `apps/admin_app/lib/features/sales/admin_settlements_page.dart` and operator page `apps/client_portal/lib/features/earnings/client_earnings_screen.dart` are live (they were "Not connected yet" placeholders).
   - Permissions appended: `settlements.manage`, `.pay` (sensitive), `.export`, `.query`, `.gst` (sensitive). `packages/shared_permissions` mirrored, parity count 90 to 95. Audit actions and env vars appended (C29).
5. **GST statement**: draft/export only. Every copy says `DRAFT - NOT ACCOUNTANT-APPROVED` (first and last line of the CSV, JSON `status`, header `X-Statement-Status`, button label "GST statement (draft)"). Download is audited.
6. **Payout worker** (`backend/src/workers/payout.worker.ts`): sends nothing unless `PAYOUT_TRANSFERS_ENABLED=true` (default **false**, also refused in production). Only a development gateway exists (`DEV-PAYOUT-...` reference, no network). **No Razorpay Route call was written.**
7. **Contracts**: C24 to C29 added to CONTRACTS.md (only added). Request **R2** to Phase 5 added to REQUESTS.md (keep `status ARRIVED` and `arrivedAt` as a Date; never leave ARRIVED).

## Commands run and exact numbers

Backend (in `backend/`):

| Command | Result |
|---|---|
| `npx tsc --noEmit -p tsconfig.json` | clean (no output) |
| `npx eslint src/modules/settlements src/workers/payout.worker.ts src/workers/workers.module.ts src/config/environment.schema.ts src/modules/rbac/roles/system-roles.ts src/modules/rbac/permissions` | only error left: `permission-catalog.ts` max-lines 548 (was already over 400 on main) |
| `npm test -- src/modules/settlements/tests/settlement-maths.spec.ts` | 22 passed |
| `npm test` (all backend unit tests) | 90 suites, **909 passed, 1 failed**. The failure is `src/queues/tests/queue-registry.service.spec.ts` "F: repeated failed recoveries" (expected 11 got 10, a timing test); run alone it passes 6/6. Not caused by this work. |

Edge cases in the 22 unit tests: partial cancellation, whole booking refunded by the operator (net 0), trip cancelled refund with GST and fee (not the operator's), refund borne by Abra (not deducted), zero commission, rounding of commission given back (1 of 3, thirds), refunds split in 4 parts add up exactly, commission capped, coupon funding (none, half, all, odd paisa), 1,000 odd-priced bookings adding up exactly, refund after payout makes a negative net, minimum payout floor, hold-day cut-off, India-day cycles, bad cycles refused.

API end to end (database `abra_phase6_test`, Docker Mongo replica set and Redis, lock `D:/New_project/handoff/e2e.lock` taken 10:50:15Z and released afterwards):

| Command | Result |
|---|---|
| `MONGODB_URI=mongodb://localhost:27017/abra_phase6_test?directConnection=true PORT=4017 npm run test:e2e -- src/modules/settlements/tests/settlements.e2e-spec.ts` | **33 of 33 passed** (final code, after the file renames) |
| batch of 8 files: `audit-log-admin`, `authorization-audit`, `-escalation`, `-isolation`, `-overrides`, `authorization`, `staff-admin`, `payout-cfg-admin` | 7 files pass; **1 test failed** (`authorization-escalation`, because I had given the operator manager role `settlements.read`, a fact that test asserts it lacks). I removed that grant. Total in that batch: 89 passed, 1 failed |
| settlements + `authorization-escalation` again on the final code | **42 of 42 passed** |

The e2e suite checks the hand-worked numbers (not computed by the code under test): operator A net **382,500** paise (gross 500,000, commission 42,500 = 50,000 less 7,500 given back, refunds 75,000), operator B (zero commission) 80,001, operator E (rounding) 19,999, operator C below the minimum carried then added to its next settlement as 15,700, a refund after payout becoming a REFUND line of -36,000 that carries, two parallel generate calls claiming each booking once, two parallel payout workers paying each settlement once, a failing gateway giving FAILED after 5 tries then retry, switch off meaning nothing is sent, operator isolation, the draft GST file, and audit entries.

Flutter:

| Command | Result |
|---|---|
| `flutter test test/settlements_test.dart` (admin_app) | 9 passed |
| `flutter test` (admin_app, all) | 288 passed |
| `flutter test test/earnings_client_test.dart` (client_portal) | 6 passed |
| `flutter test` (client_portal, all) | 78 passed |
| `flutter test` (packages/shared_permissions, parity 95) | 16 passed |
| `flutter analyze` admin_app | 17 issues, none in the settlements page (all in older files) |
| `flutter analyze` client_portal | 1 error in `test/bookings_client_test.dart` (unused import, a file I did not touch); nothing in the earnings screen |

## Decisions I made that the owner or accountant must confirm

1. **Commission on refunded fare is given back** (pro rata, rounded to the paisa). **Owner confirmed "keep it" in chat on 6 November 2026; the accountant still has to sign off C24.** Otherwise an operator who refunds a whole booking would owe Abra the commission for a service never given. If the owner wants the literal "payments minus commission minus refunds" with no give-back, it is one line in `commissionReversalDelta` (C24).
2. **GST is not taken from the operator's net.** GST and the convenience fee stay with Abra. The accountant has not signed this off.
3. **A refund's GST and fee are Abra's**, so for a trip cancelled by the operator only the fare part counts against the operator.
4. **Late-eligible bookings roll forward**: a settlement for a cycle takes every unclaimed booking of trips that ended up to the cycle end and past the hold, not only those inside the window. Nothing is ever skipped or doubled.
5. A booking whose payments do not add up to the booking amount, or that has an open refund on the operator, is left out and reported (`PAYMENT_MISMATCH`, `REFUND_OPEN`) until fixed.
6. The operator manager role is not given settlements keys (an existing test says it must not hold `settlements.read`). The owner can give it with the access matrix (the Earnings page lists Manager as Edit).

## What is NOT proven

- **No real trip end.** Phase 5 is not merged; trips were seeded as `ARRIVED` with `arrivedAt` (C12, C23). The end-to-end with real trips (book, pay, drive, arrive, settle) has not been run.
- **No real money.** Razorpay Route is not switched on and no transfer code exists. The worker was tested only with the development gateway and mocks. Auto-split operators (Route) are never batched.
- **GST statement is a draft** and its figures (GST on commission) are not checked by an accountant.
- The **payout worker was compiled and unit/e2e driven through `PayoutsCoreService.sendDue`**; the worker process (`WorkersModule`) was not started on its own.
- The bank file contains full account numbers decrypted from the stored field; it was checked in the test for one operator only. The proof upload on a hold was tested once with a text file.
- Flutter screens were tested with fake servers (widget tests), not in a browser against the real API, and not compared pixel by pixel with the demo page. Operator filter in the admin page reads `GET admin/operators` and was only tested with it missing.
- The live notification (WhatsApp/email through the event router) for settlement events was not run: events are written to the outbox and the rules already existed in `event_router_core.ts`.
- First e2e runs of this session failed because two of my own runs overlapped on the same database (one run's teardown dropped it); the numbers above are from single, non-overlapping runs.

## What the owner must do

1. Ask the **accountant to sign off** the GST statement and the rule in contract C24 (points 1 and 2 above). Until then every GST file stays marked DRAFT.
2. **Switch Razorpay Route on** when ready and tell us; only then should the real transfer step be built. Keep `PAYOUT_TRANSFERS_ENABLED=false` until then.
3. **Merge Phase 5** (and 7A when ready) into main, then run the end-to-end with real trips: book, pay, check in, end the trip, wait the hold days, generate, approve, payout file, mark paid.
4. Decide the points in the list above (especially 1).
5. Give the Manager role Edit on Earnings in the access matrix if wanted.
6. Say yes in chat before anything is pushed or merged. Nothing was pushed or merged.

## For the tester

- Database: use your own `abra_*_test` database and set `MONGODB_URI` on the command line so the global teardown drops that one (it drops whatever `MONGODB_URI` points to, default `abra_travels_test`).
- A fresh database takes about 140 seconds just to start the app; the settlements suite has a 420 second hook limit for that reason.
- Hand-worked numbers are in the comments of `backend/src/modules/settlements/tests/settlements.e2e-spec.ts`.
- Possible weak spots to attack: two admins generating at once (covered once), the `REFUND_OPEN` hold-back, a refund that completes between generate and approve, the India-day boundary of a cycle, operator A calling `/admin/settlements` (blocked by the guard), proofs on hold.
