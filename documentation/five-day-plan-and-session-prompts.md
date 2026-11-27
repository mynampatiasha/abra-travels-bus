# Abra Travels: five-day completion plan and all session prompts

One document. It says where the project stands, how the work is split across sessions, what each session must do, how to check each report, and what only the owner can do.

Written on 3 November 2026. The main document is `documentation/abra-master-plan.md` (the master plan): it is the checklist for the whole project and this document never replaces it. Where this document and the master plan disagree about WHAT to build, the master plan wins. Where either of them and the code disagree about what EXISTS, the code wins. In both cases the session says so in its report.

---

## 0. The main document: the master plan is the checklist (read this first)

`documentation/abra-master-plan.md` (4,121 lines) lists everything that must be built and tested. Every session works from it. Its parts:

| Part | What it holds | Who uses it |
|---|---|---|
| Part 0 Start here | How to begin, for anyone new | every session, first |
| Part 1 Product and flow | What the product is and how a journey runs | every session |
| Part 2 Architecture and decisions | The decisions already taken | every session |
| Part 3 The file rule | Three files per feature | every session |
| Part 4 The phases | For each phase: goal, apps touched, "Done when", the feature table, and "your test checklist" | the session that owns the phase |
| Part 5 Rules for every feature | Rules that apply to all features | every session |
| Part 6 Testing plan | What to test and how | every session, S12, S13 |
| Part 7 Open items | Who owns which open item | the owner, S13 |
| Part 8 How we work | Working rules | every session |
| Part 9 Progress log | What was built and tested so far | updated at the merge step (section 8) |
| Appendix A Collections | Every database collection | backend sessions, S13 |
| Appendix B Events, notifications, messages | Every event and message | S2, S3, S4, S5, S6, S7 |
| Appendix C Access matrix | The starting permissions of each role | every session that adds a permission, S13 |
| Appendix D Admin portal | Every admin page, button and endpoint | S2, S5, S6, S7, S8, S13 |
| Appendix E Client (operator) portal | Every operator page, button and endpoint | S1, S2, S5, S7, S9, S13 |
| Appendix F Customer app | Every customer screen and endpoint | S1, S2, S5, S6, S13 |
| Appendix G Driver app | Every driver screen and endpoint | S4, S5, S6, S10, S13 |
| Appendix H Public website | Every website screen and endpoint | S11, S13 |
| Appendix I The backend today | What the backend had at the time of writing | every backend session |
| Appendix J Feature file index | The files of every feature | every session |
| Appendix K Glossary and languages | Terms and the 8 languages | S12 |

Other documents that belong with it: `documentation/session-briefs.md`, `implementation-plan.md`, `screen-audit.md`, `customer-message-templates.md`, `payment-flow.md`, `seat-locking.md`, `state-machines.md`, the demos in `prototypes/`.

### The coverage rule: nothing may be missed (rule R13, applies to every session)

1. Before building anything, the session reads Part 0, Part 2, Part 3, Part 5 and Part 6 of the master plan, then its own phase in Part 4 and the appendices listed for it in section 7.7.
2. It extracts EVERY item of its scope into a coverage file `documentation/coverage/<session>.md`: every feature row of its phase, every screen, button, filter, dialog and endpoint in the appendices, every collection of Appendix A, every event and message of Appendix B, every access value of Appendix C, and every line of the phase's "your test checklist". One row each: item | where in the master plan (part, appendix, line number) | status | where it is built (file) | the test that proves it | evidence (test name or screenshot).
3. Status is exactly one of: done and tested; built, not yet tested; partly (say what is missing); not done (say why and who must act). An item may never be dropped silently. An item the session believes is not needed must still appear, as "not done: reason", for the owner to decide.
4. The coverage file is updated at the end and its counts go into the report: "N items: X done and tested, Y built not tested, Z partly, W not done", with the list of every item that is not "done and tested" and why.
5. If the master plan lists something that is wrong or impossible, or the code already does it differently, the session says so in the report under "master plan differences" and does the closest correct thing. It never skips it quietly.
6. When the session finishes, it adds a short "what was built and tested" paragraph for Part 9 (the progress log) in its coverage file. The integration step (section 8) copies those paragraphs into Part 9 of the master plan, so the plan always shows the real state and no two sessions edit the log at the same time.
7. The final session S13 (section 7.8) audits the WHOLE master plan again, page by page, across all sessions' work.

## 1. The honest picture

- The whole project (Phases 3 to 11, built and tested) in five days is the goal. It is very tight.
- The limit is one slow computer shared by every session. A web build takes about 9 minutes. A full backend test run takes about 2 hours. More than 4 or 5 sessions at the same time slow each other down.
- So the work runs in three waves. Each wave is ordered so that at the end of every day the most possible is working and tested.
- Nobody can promise that every phase is finished and fully tested in five days. This plan gives the best order, and it shows early which parts are falling behind.
- Days 6 to 8 are the buffer for testing and fixing with the owner.

## 2. How to use this document (the owner's steps)

1. Start session S0 first (section 7.1). It takes about one hour and makes parallel testing safe.
2. Start the Day 1 sessions (section 5) in their own windows. Give each one its prompt from section 7.
3. When a session sends its report, check it with the checklist in section 9 before you say "commit".
4. Each evening, ask for the merge step in section 8.
5. Do the owner tasks in section 10 today. They take calendar days, not coding time.

## 3. Where the project stands today

| Phase | Content | State |
|---|---|---|
| 0 | Foundation: sign-in, access rules, audit, notifications, files, seed data | Done |
| 1 | Catalogue, operators, KYC | Done |
| 2 | Supply and commercial terms | Done |
| 3 | Customer booking journey | Built. Verification, search by commission price, phone checkout test, whole-journey browser test still open (S1) |
| 4 | After booking | Support tickets, profile, notification settings and content pages are in main. Cancellation, partial cancellation and refunds are being built (S2) |
| 5 | Safety, driver GPS, live tracking | Not started. The backend modules are empty shells (S4, S5, S6) |
| 6 | Settlements and payouts | Not started (S7) |
| 7 | Rest of the admin portal | Partly present, not audited (S8) |
| 8 | Rest of the client portal | Partly present, offers requests done (S9) |
| 9 | Driver app in full | Not started (S10) |
| 10 | Public website and partner app | Website built with real data on branch `public-website`, not merged (S11). Partner app not started |
| 11 | Languages, hardening, launch | Not started (S12) |

Git state: local `main` is at `5117742`. `origin/main` is still at `17e3731` (nothing pushed since the Phase 3 and 4 merge). Branches and folders in use: `phase3-verify` (`abra-wt-p3verify`, S1), `phase4-cancellation-and-polish` (`abra-wt-phase4finish`, S2, about 17 changed files), `phase3-4-finish` (`abra-wt-p34`, phone checkout settings and test fixes), `public-website` (`abra-wt-website`, commit `4444ceb`).

Known problems that affect everyone:

1. `backend/.env.development` points at MongoDB Atlas (the hosted database). Any command that starts the backend, seeds data or runs a script without a database override connects to Atlas. See rule R2.
2. Two WhatsApp template lists exist in main: `notification-templates/customer_message_templates.ts` (wired into the event router, uses the Meta names) and the older `messages/message_templates.ts` (uses `abra_` names). Session S3 settles which one sends.
3. Meta refused to create the sign-in code template (permission error). Until it is fixed, phone sign-in codes cannot go by WhatsApp. Google sign-in works.
4. The background worker is not running in the dev setup, so queued jobs (messages, hold expiry) do not run unless a worker is started.

## 4. Rules every session must follow (copy into every prompt)

- R1 Commit, push and merge only when the owner says so. Never send a real WhatsApp or email message, never take a real payment or refund: development providers and the development payment gateway only. Razorpay test mode only if the owner saved test keys in admin Settings, Integrations.
- R2 Database: use only the local Docker MongoDB and Redis, never Atlas. `backend/.env.development` points at Atlas, so EVERY command that starts the backend, seeds, bootstraps or runs a script must set `MONGODB_URI=mongodb://localhost:27017/<your own database>?directConnection=true` on the command line. Never edit `backend/.env.development` or `backend/.env.bootstrap.local`.
- R3 Secrets: never print or store a password, token, key or connection string, in files, logs or chat.
- R4 Notifications use WhatsApp templates (Meta WhatsApp Business API) plus in-app and push notifications. SMS is NOT needed now. Do not build or configure SMS.
- R5 Folders: work only in your own git worktree made from `main`. Never edit or build inside `D:/New_project/abra-travels` (the owner runs the apps from there). Do not touch ports 3000, 3005, 4000 to 5004 or other people's processes. You may READ other sessions' folders, not edit them.
- R6 Tests: each session uses its own test database name, Redis database number and queue prefix (section 6). Until S0 is merged into your worktree, run backend e2e ONE at a time and check that no jest process is running first (Get-CimInstance Win32_Process, filter on jest). The harness drops the whole database when a suite closes, so two runs on the same name wipe each other.
- R7 Quality: real icons only, no emojis. Money in integer paise with one shared rounding function. Plain, short text that says what to do. Real data from the backend, no sample data. Match the demo page in `prototypes/` (compare side by side).
- R8 Fix, do not just list: every failure is re-run alone, then classified as a real bug (fix the code and add a regression test that fails without the fix), an outdated test (fix it), a load or timeout problem (re-run alone), or cannot-fix-now (root cause, evidence, what is needed). Nothing left unexplained.
- R9 Honesty: report real numbers (tests run, passed, failed). Never say "done" for something that was not run. If blocked, prepare everything up to that point, say exactly what is blocked and what the owner must do, and carry on with the rest.
- R10 Browser checks: the owner signs in with their own accounts. Never type the owner's password and never pick their Google account. For test accounts use the development sign-in with throwaway numbers and read the code from your own backend's log.
- R11 Tool quirks: the file tool converts backslash-u and backslash-n escapes inside content; shell heredocs with quotes or dollar signs break (write a script file and run it); an apostrophe inside a single-quoted Dart, TypeScript or JavaScript string breaks the code; use long timeouts or background runs and wait for completion notices instead of polling; run several Flutter test suites at the same time (they do not touch the database).
- R13 Nothing missed: follow the coverage rule in section 0. Read the master plan (`documentation/abra-master-plan.md`) first, keep a coverage file `documentation/coverage/<session>.md` with one row for every feature, screen, button, endpoint, collection, event and test-checklist line of your scope, and put its counts in your report. Never drop an item silently.
- R12 Report format (every session, one report at the end, short plain sentences, in this order): what works now; what you tested (exact numbers); bugs found and fixed (with regression tests); what is not done and why (and the owner action needed); files changed outside your area; decisions for the owner; a table feature | endpoint or screen | tested how | result; the coverage counts (R13): N items, X done and tested, Y built not tested, Z partly, W not done, with every item that is not done and tested; master plan differences.

## 5. The sessions and the waves

Run at most 4 or 5 at the same time. If the machine struggles, start the later ones when an earlier one finishes.

| Wave | Session | Work | Depends on |
|---|---|---|---|
| Day 1 | S0 | Test isolation so sessions can test in parallel | nothing |
| Day 1 | S1 | Phase 3 test everything, fix everything (running) | |
| Day 1 | S2 | Phase 4 cancellation, refunds, My Trips (running) | |
| Day 1 | S3 | WhatsApp templates aligned to Meta | S2's events |
| Day 1 | S4 | Phase 5a driver app: trips, check-in, start, end, delay | |
| Day 1 | S5 | Phase 5b live GPS and maps | S4 |
| Day 1 | S6 | Phase 5c SOS, sharing, incidents, safety settings | |
| Day 1 | S11 | Website real data (merge `public-website`) | S5 tracking, S6 sharing |
| Day 2 | S7 | Phase 6 settlements and payouts | S2 refund data |
| Day 2 | S8 | Phase 7 rest of admin | |
| Day 2 | S9 | Phase 8 rest of the client portal | S7 earnings |
| Day 3 | S10 | Phase 9 driver app in full | S4 |
| Day 3 | S12 | Phase 11 languages, hardening, release prep | everything |
| Day 3 to 5 | S13 | Coverage audit of the whole master plan (nothing missed), repeated until no gap is unexplained | everything |

Daily schedule:

- Day 1: S0 first. Start your owner tasks. S1, S2, S3, S4, S5, S6 and S11 start as the machine allows.
- Day 2: Phase 5 sessions continue. S2 finishes. S11 connects to the real tracking and sharing. S7, S8, S9 start.
- Day 3: S10 and S12 start. First full merge into one integration branch. Full test run overnight.
- Day 4: Fix what the full run and the browser walk-through found, together with the owner.
- Day 5: Final full run and freeze. Days 6 to 8: buffer for the owner's testing and fixes.

## 6. Test databases, Redis and ports per session (after S0)

Each session sets `E2E_DB_NAME`, `E2E_REDIS_DB` and `E2E_QUEUE_PREFIX` (see `documentation/testing-parallel.md` once S0 delivers it) and runs e2e with `--runInBand`.

| Session | Folder and branch | Test database | Redis db | Backend port | Web ports |
|---|---|---|---|---|---|
| S0 | abra-wt-testiso, test-isolation | abra_testiso_test | 0 | 4600 | none |
| S1 | abra-wt-p3verify, phase3-verify | abra_p3verify_test | 1 | 4300 | 5301-5303 |
| S2 | abra-wt-phase4finish, phase4-cancellation-and-polish | abra_p4_test | 2 | 4400 | 5401-5403 |
| S3 | abra-wt-whatsapp, whatsapp-templates | abra_whatsapp_test | 3 | 4500 | none |
| S4 | abra-wt-driver, phase5a-driver | abra_driver_test | 4 | 4510 | 5511 |
| S5 | abra-wt-tracking, phase5b-tracking | abra_tracking_test | 5 | 4520 | 5521-5523 |
| S6 | abra-wt-safety, phase5c-safety | abra_safety_test | 6 | 4530 | 5531-5533 |
| S7 | abra-wt-payouts, phase6-payouts | abra_payouts_test | 7 | 4570 | 5571-5573 |
| S8 | abra-wt-admin, phase7-admin | abra_admin_test | 8 | 4580 | 5581 |
| S9 | abra-wt-client, phase8-client | abra_client_test | 9 | 4590 | 5591 |
| S10 | abra-wt-driverfull, phase9-driver | abra_driverfull_test | 10 | 4600 | 5601 |
| S11 | abra-wt-website, public-website | abra_website_test | 11 | 4610 | 3005 |
| S12 | abra-wt-hardening, phase11 | abra_hardening_test | 12 | 4620 | 5621 |
| S13 | abra-wt-audit, coverage-audit | abra_audit_test | 13 | 4630 | 5631 |

The apps the owner runs from `main` use these fixed addresses: backend http://localhost:4000 (local database `abra_travels`), customer app 5001, admin app 5002, client portal 5003, driver app 5004.

---

## 7. The prompts

Every prompt below also includes rules R1 to R12 from section 4 (paste section 4 above each prompt, or at least R1 to R12 in short).

### 7.1 S0: make backend end-to-end tests safe to run in parallel

```
# S0: make backend end-to-end tests safe to run in parallel (and remove two merge conflict hotspots)

You work for the owner of Abra Travels (short, informal English with typos: read for meaning). This message is the go-ahead for everything below; do it all and send ONE report. Follow rules R1 to R12 (no commit, no real messages, local Docker only with MONGODB_URI overridden on every command, no secrets printed, own worktree). Worktree: git worktree add ../abra-wt-testiso -b test-isolation main . Your own backend (if needed) runs on port 4600. Run only ONE e2e process at a time until this task is finished.

## Problem
Backend e2e suites share one database name. 16 of 77 e2e spec files hard-code abra_supply_test, and the harness (backend/src/modules/authentication/tests/auth-e2e.harness.ts, close()) DROPS the whole database when a suite ends. Two sessions testing at once wipe each other. Redis (queues, rate limits) is shared too.

## Do
1. Find every place a test database or Redis connection is chosen: the 16 specs, the harness createAuthTestApp, jest.e2e.config.js, jest.e2e.global-teardown.js, the Redis client and BullMQ queue setup (backend/src/redis, backend/src/queues).
2. Make the database name come from ONE setting: env E2E_DB_NAME (the default keeps today's names so nothing breaks), build the URI in one helper used by the harness and every spec; no spec may hard-code a name. The harness must refuse to drop any database whose name does not end in _test, and drop only the one it created.
3. Make Redis isolated per session: env E2E_REDIS_DB (0 to 15, default 0 as today) and E2E_QUEUE_PREFIX; apply them in the Redis client, BullMQ queues and rate limiters used by the app in tests; confirm two apps with different values do not see each other's jobs or rate limits.
4. Merge-conflict hotspots: (a) packages/shared_permissions/test/shared_permissions_test.dart hard-codes the number of backend permission keys (hasLength(82)); remove the magic number and keep the set-equality checks (the keys in Dart equal the keys in the backend). (b) The backend permission catalogue, the audit-log action list and their labels are append-only lists many sessions edit: add a short note at the top of each, "append new entries at the END of the list, one per line", and sort nothing.
5. Write documentation/testing-parallel.md: how a session picks its own E2E_DB_NAME, E2E_REDIS_DB and E2E_QUEUE_PREFIX, with the table of values from section 6 of documentation/five-day-plan-and-session-prompts.md.
6. PROVE it: (a) the whole unit test suite plus the rbac and shared_permissions tests are green; (b) run two e2e suites AT THE SAME TIME in two terminals with different E2E_DB_NAME and E2E_REDIS_DB (for example seat-locks and bookings.e2e, then coupons and payments), three times in a row: all pass, no "database is being dropped", no cross-talk; (c) run one of the 16 formerly hard-coded specs with a non-default name and show it used that name (list the databases before and after with mongosh in the abra-mongodb container; only your *_test names may appear or disappear); (d) a negative test: the harness refuses to drop a database that does not end in _test.
7. Report per R12, with the two-at-once proof as exact numbers. Do not commit.
```

### 7.2 S1: Phase 3, test everything, fix everything, prove it

```
# S1: Phase 3 test everything, fix everything, prove it (one session, one report)

You work for the owner of Abra Travels (short, informal English with typos: read for meaning). This message is the go-ahead for ALL the work below: do it in order, fix every problem you find, and send ONE report. Follow rules R1 to R12. Worktree: git worktree add ../abra-wt-p3verify -b phase3-verify main (if it exists, use it). Backend port 4300, test database abra_p3verify_test, Redis db 1, web ports 5301 to 5303.
Do NOT edit uncommitted files of other sessions (branches phase3-4-finish, phase4-cancellation-and-polish, public-website): you may READ them; list any change that sits in their area in the report.
If S0 is not in your worktree yet, run backend e2e one suite at a time with --runInBand; first tell the owner in chat that no other session may run backend e2e during your full run (about 1.5 to 2.5 hours) and wait for the owner's confirmation.

## 0. Read first
COVERAGE (rule R13): read the master plan documentation/abra-master-plan.md (Part 0, 2, 3, 5, 6, then Part 4 Phase 3 and Appendices D, E, F, H for the Phase 3 pages) and keep documentation/coverage/s1-phase3.md with one row for every Phase 3 feature, screen, button, endpoint, collection, event and every line of its test checklist; put the counts in the report.
documentation/abra-master-plan.md: Phase 3 section, "Phase 3: your test checklist" and the "Done when" line (A real customer books a real seat and pays in Razorpay test mode; the ticket, the messages and the operator notification all arrive; 500 concurrent requests for one seat give exactly one winner). Also payment-flow.md, seat-locking.md, state-machines.md, testing.md, notification-architecture.md, customer-message-templates.md.
What Phase 3 contains (verify every item): public search with prices that include the commission (operator fare plus commission by rule operator > route > bus type > default; none saved means no commission); trip details with the lowest price per seat type; seat map and a 10-minute hold (max 6 seats, atomic); live seat updates over Socket.IO topic trip:<id> (seat.changed); booking with server-side price (seat prices plus GST plus convenience fee minus coupon; GST percent and fee come from admin Payout and fees settings, else 5% and Rs 49; each booking stores commissionPaise and the rule); coupons (admin CRUD, usage, export; customer check; public GET /offers; operator offer requests approved by admin); payments (orders, verify, failure report, hold expiry release, webhook, refunds, late-payment recovery, development gateway and Razorpay adapter, keys read from admin Settings first, then environment); share-payment link; ticket (PNR, signed QR, PDF); messages (email and WhatsApp through the event router); admin Bookings and Payments pages; operator Bookings page; customer Pay screen (opens Razorpay directly); offers row on Home.
First make sure the backend starts (support module imports AuditLogsModule; already in main) and /health/ready answers.

## PART 1. Full automatic test run
1.1 Type check: npx tsc --noEmit -p tsconfig.json in backend.
1.2 Backend unit tests: npm test (all). Record tests run, passed, failed and the NAME of every failing suite.
1.3 Backend e2e, ALL suites, one at a time, with your own database name on the command line; run npm run test:e2e (it uses --runInBand). If too slow for one command, run by folder and keep a table of every suite and its result.
1.4 Flutter: flutter analyze and flutter test in apps/customer_app, admin_app, client_portal, driver_app and packages/shared_permissions, shared_notifications (and any other package with tests). No analyzer errors; list any warning you leave and why.
1.5 Every failure: re-run alone, then classify and act (R8). Known unconfirmed items to settle first: trips.e2e-spec, catalogue-access.e2e-spec, password-login.service.spec (6 failures seen once under heavy load).
1.6 After fixing, re-run everything touched, then ONE final full run of unit and e2e. The report shows a final run with 0 failures, or the exact remaining failures with their causes.

## PART 2. Load and concurrency proof
2.1 Write scripts/load/seat-race.mjs (node, no secrets): seed one trip with seats in the test database, sign in 500 throwaway test customers (development sign-in on YOUR backend; read codes from YOUR backend's log) and fire 500 simultaneous seat-lock requests for the SAME seat. Expected: exactly one winner (201), 499 clear refusals (409 SEAT_NOT_AVAILABLE), the seat held by exactly one person, counters add up. Run it three times. Also: 50 customers locking different seats at once (all succeed), and the same customer sending the same request twice with the same Idempotency-Key (one hold). Report numbers and timings. If not exact, find and fix the cause (the lock code is in backend/src/modules/inventory).
2.2 Payment race: for one held booking fire the client callback, the verify call and the webhook at the same time (and repeat each twice). Expected: the booking is confirmed once, one payment record, one ticket, one set of messages, one coupon redemption. Fix anything that doubles.

## PART 3. The whole journey in the browser
3.1 Setup: use a fresh test database whose name ends with _test (npm run seed:demo refuses any other database; real data only in development). Run npm run seed:content with your MONGODB_URI override, then create through the apps (or the API) what the test needs, saying what you added: published trips for the next 14 days on 3 routes, one commission default (10%) and one route rule, Payout and fees settings, refund slabs, two coupons (one percent with a cap, one flat), an operator with an owner login, an admin login, a customer. Start your backend on your port with CORS_ALLOWED_ORIGINS for your web ports. Build: flutter build web --profile --dart-define-from-file=../../build/google-sign-in-defines.json and then add --dart-define=ABRA_API_BASE_URL=http://localhost:4300 AFTER it so your backend is used. Serve customer_app, admin_app, client_portal on 5301 to 5303 with python -m http.server. Use the browser pane: read the page text, screenshot every step.
3.2 Walk every step and FIX what is wrong (code, text, layout), rebuild and re-check:
 a) Home: banners, popular routes, the Offers row shows the real offers and copies a code; guest Home makes no sign-in demand.
 b) Search: results show the price WITH commission; the price on a result equals the price on its seat map and in the booking; filters and sort (note: filter and sort by commission price are S2's work; if still on the operator fare, report it).
 c) Seats: pick seats; in a SECOND browser tab as another customer the held seats show as taken within 2 seconds (live update) and free again when released; the 10-minute timer counts down and the hold expires; 6-seat limit; boarding and dropping points.
 d) Passengers and review: validation messages, GST details, coupon (valid, invalid, expired, used up, wrong trip), totals on screen equal the server's total (change the GST and fee settings in admin and prove the app follows).
 e) The Terms and Privacy links in the sign-in tick box open the pages with real text.
 f) Payment with the development gateway: success; failure (retry works and the hold remains); user closes the pay screen; hold expiry during payment; paying twice; late payment after expiry (recovered or refunded as designed); the amount cannot be changed from the app (expectedAmountPaise mismatch returns the new amount); "Ask someone else to pay" makes one link per payment.
 g) Ticket: PNR, QR, PDF downloads and opens (logo, passengers, fare, cancellation policy, terms), share works.
 h) Messages: the Messages sent page in admin shows email and WhatsApp messages (development provider, nothing really sent) with the right template, variables and the PDF attached for booking confirmed; the operator gets its notification.
 i) My Trips shows the booking; Profile works.
 j) Admin: Bookings and Payments pages (filters, detail, export, resend ticket; a role without permission sees no buttons and the server refuses), Offers (create, edit, pause, delete unused, usage, export), the "Operator requests" tab (approve, reject with reason). Client portal: Bookings (only its own; another operator gets 404), Offers (request, take back, see approved with uses).
 k) Roles and safety: a customer cannot read another customer's booking (404); a driver account cannot list bookings; an operator cannot see another operator's data; check by direct API calls too.
 l) Responsive check at phone width (375) and desktop for the customer journey; dark theme does not break text.
3.3 Keep a table in the report: step | expected | result | screenshot name | fixed? Save screenshots in documentation/phase3-verification/ (no secrets or personal data).

## PART 4. Phone checkout (Android and iOS)
You cannot run a physical phone. Do everything possible: flutter analyze; flutter build apk --debug for customer_app (report success or the exact error and fix it); check razorpay_flutter native requirements (Android minSdk and proguard rules, iOS minimum version and LSApplicationQueriesSchemes for UPI apps) and apply the needed configuration in android/ and ios/; test the code path with a fake plugin in widget tests (paid, cancelled, failed, plugin missing). Write documentation/phone-checkout-test.md: numbered device steps for the owner (install, book with a test card, UPI test, cancel in the middle, back button, app killed during payment: the webhook must still confirm the booking). Another session (branch phase3-4-finish, folder abra-wt-p34) already has uncommitted work on exactly this: read its files, do not edit them, reuse its ideas, and say in the report whether your result matches or differs.

## PART 5. Razorpay test mode and what only the owner can do
5.1 Without keys: prove the Razorpay adapter with signed fake payloads (HMAC with a test secret set only in your test database): order creation request shape, signature verify, webhook signature (valid, invalid, replayed, out of order), payment.captured, payment.failed, payment_link.paid, refund events. A missing or wrong key gives a plain admin message and the app shows "payment is not available", never a crash.
5.2 If the owner saved real TEST keys in admin Settings, Integrations, run a real test-mode payment in the browser with Razorpay's test card and check the order, the client callback and the payment record. The webhook cannot reach a local machine without a public tunnel: do NOT install a tunnel; replay a captured webhook payload signed with the test webhook secret against your backend, and say so.
5.3 Write documentation/phase3-owner-checklist.md (plain words, no secrets) for each owner task: what to do, where to click, what to send back, how you will test it afterwards: Razorpay (test Key ID, Key Secret, Webhook secret in admin Settings, Integrations; the exact webhook address and the events to subscribe to; how to switch to live keys later); WhatsApp (template status, the sign-in code template Meta refused to create, the language code to read for each template); Accountant (GST on the commission-inclusive fare, GST on the convenience fee, invoice wording); Lawyer (the Terms and Privacy starter text: where it is, how to edit in admin Content, Pages and publish); Security (rotate the old live Razorpay key and secret in the legacy finance repository; do not copy or use them).

## PART 6. Final proof
6.1 Re-run one at a time: unit and e2e (full), the Flutter suites, the load script, and a last quick browser pass of 3.2 a to h. Everything green or explained.
6.2 Write documentation/phase3-verification-report.md: a table per part with exact numbers, every bug found with its fix and regression test, every file changed, open items with cause and owner. No secrets, no personal data.
6.3 A search that proves no "Not connected yet", "built in Phase 3", mock or sample-data text remains on the Phase 3 screens.
Report per R12.
```

### 7.3 S2: Phase 4, finish everything, test everything

```
# S2: Phase 4 finish everything, test everything, fix everything, prove it (one session, one report)

You work for the owner of Abra Travels (short, informal English with typos: read for meaning). This message is the go-ahead for ALL the work below. Follow rules R1 to R12.
Worktree: if you were started in D:/New_project/abra-wt-phase4finish (branch phase4-cancellation-and-polish), continue there and first review the uncommitted changes you find (they come from an earlier run of this same task: keep what is correct, finish what is not, fix what is wrong, and say in the report which was which). Otherwise make your own: git worktree add ../abra-wt-p4done -b phase4-complete main , and treat the other folders as read-only. Backend port 4400, test database abra_p4_test, Redis db 2, web ports 5401 to 5403.
Do not edit: backend/src/modules/messages/message_templates.ts, backend/src/integrations/whatsapp/*, apps/public_website/*. You may emit domain events with full payloads; session S3 maps events to WhatsApp templates.

## 0. Read first
COVERAGE (rule R13): read the master plan documentation/abra-master-plan.md (Part 0, 2, 3, 5, 6, then Part 4 Phase 4 and Appendices B, D, E, F for the Phase 4 pages, events and messages) and keep documentation/coverage/s2-phase4.md with one row for every Phase 4 feature, screen, button, endpoint, collection, event and every line of its test checklist; put the counts in the report.
documentation/abra-master-plan.md: the Phase 4 section, "Phase 4: your test checklist" and its "Done when" line (A cancelled booking refunds the right amount through the admin slabs and the seat returns to sale; a ticket raised with a proof file is answered by admin and seen by the customer). Also state-machines.md, payment-flow.md, seat-locking.md, notification-architecture.md, customer-message-templates.md, authorization.md, testing.md.
Phase 4 has five features: My Trips; Cancellation and refunds; Support tickets; Customers and profile (including notification settings and languages); Information pages and FAQs.
ALREADY IN main (verify, do not rebuild): support tickets (customer raises with a proof file; least-loaded assignment; admin reply threads, canned answers, status lifecycle), customer profile view and edit, session devices and sign-out of all devices, account deletion, notification channel preferences (safety topics locked on), content pages (Terms, Privacy, About), FAQs and contact details, starter Terms and Privacy text (npm run seed:content with your MONGODB_URI override).
NOT in main (build): the cancellation quote, cancel and partial cancel, the refund worker, the admin Refunds page on real data, refund status in the customer app, a trip cancelled by the operator refunding everyone, and the search by commission price (see PART G).

## PART A. Cancellation and refunds
A0. Rules. Read the admin refund slabs (admin Settings and collection refund_slabs; GET /trips/:tripId/policy returns the windows), the existing refund code in payments, and the refund states in state-machines.md. Anything the documents do not decide you must NOT invent: build it as an admin setting with the safest default and list it under "decisions for the owner". Defaults to use: the slab percent applies to the seat fare plus its GST; the convenience fee is not refunded unless the operator cancels (then everything is refunded); the commission inside the seat price is refunded in proportion; a coupon is released when the whole booking is cancelled and kept on a partial cancel; no minimum refund; the gateway fee is not charged to the customer.
A1. Quote: GET /bookings/:id/cancellation-quote?seatIds=1,2 : the booking's owner only (anyone else gets 404); returns for the chosen passengers (default all) the amount paid, the slab that applies now (hours before departure), the percent, the refund amount, the lines, and when the next slab starts. One pure function with table-driven tests: slab boundaries (exactly on the hour), one of three seats, the last remaining seat, coupon, rounding, the sum of partial refunds never above what was paid. A departed trip cannot be cancelled (plain message).
A2. Cancel: POST /bookings/:id/cancel { seatIds, reason } with an Idempotency-Key. In one transaction: re-check the quote at that moment (if the slab changed, answer with the new quote and do not cancel); mark passengers CANCELLED (booking becomes PARTIALLY_CANCELLED or CANCELLED); return the seats to sale (inventory AVAILABLE, counters recounted, live "seat.changed" sent); release or keep the coupon as decided; create the refund record (REQUESTED) with the amount and the slab used; write the audit entry; record the domain event booking.cancelled in the outbox with a complete payload. The operator cancelling a trip: every paid booking is cancelled with a 100% refund through the same code path, event trip.cancelled for each. Concurrency: two cancels of the same seat at once give one winner; a cancel racing the payment webhook is safe; a second identical call returns the same result.
A3. Refund worker: use the existing queue and worker setup (backend/src/queues, workers). Takes approved refunds (auto-approved up to a configurable amount, above it waiting for an admin), calls the gateway through the existing PaymentGateway adapter (Razorpay refunds API; the development gateway in dev) with the refund id as idempotency key, records the gateway refund id, moves to PROCESSING then PAID when the refund webhook or a status check confirms, retries with backoff (max attempts configurable), marks FAILED with a reason after the last try, never refunds twice (a restart between the gateway call and the save is safe). Events: refund.paid, refund.failed, refund.rejected with full payloads.
A4. Admin endpoints (permissions refunds.read and refunds.manage: append to the catalogue if missing, mirror in packages/shared_permissions, give the right system roles the keys): list with filters (status, date, booking, operator), detail, approve, bulk approve, reject WITH a reason and an optional proof file (use the existing proof-file upload service), retry a failed refund, CSV export. Every change audited (add action names and readable labels).
A5. Message payloads (so S3 can map them to the Meta templates), with these names: booking_cancelled: customer_name, pnr, route, departure, eligible_refund (money text); trip_cancelled: customer_name, route, departure, pnr, refund_initiated; refund_processed: customer_name, refund_amount, pnr, refund_reference; support_replied: customer_name, support_ticket_id, subject; trip_completed_feedback: customer_name, route. The event router uses backend/src/modules/notification-templates/customer_message_templates.ts; backend/src/modules/messages/message_templates.ts is an older list: wire your events into the router's rules, keep email and the app notice working, do not edit the template text.
A6. Reconciliation: for every booking, paid = refunded + remaining; refunds never exceed paid; settlement adjustment data is emitted (settlements belong to S7: only emit). Add a read-only admin check or test for it.

## PART B. Screens
B1. Admin app: apps/admin_app/lib/features/sales/admin_refunds_page.dart on the real endpoints: table with filters, row detail, Approve, Reject (reason and proof), Retry, bulk approve with checkboxes, export, empty and error states, buttons hidden for roles without refunds.manage. Match prototypes/admin_demo_model.html (Refunds page). Admin and client-portal booking detail show cancellations and refund status (read only).
B2. Customer app: My Trips: upcoming, completed, cancelled; booking detail with a Cancel button (only when allowed); the Cancel screen (choose passengers, plain quote, confirm); the refund timeline (requested, approved, processing, paid, amount, reference) in plain words with live refresh through the existing live channel; rejected and failed refunds shown plainly.
B3. About page: use the About text from prototypes/website_demo_model.html (function legal, key about) as the starter text; add it to the starter seed (backend/src/seed/default-content-pages.ts and seed-content-pages.ts) so /about shows real text; invent no facts.

## PART C. Verify the parts already merged (test and fix)
For each of Support tickets, Customers and profile, Notification settings, Languages, Information pages and FAQs: run its backend and Flutter tests, then walk it in the browser against the plan's "Phase 4: your test checklist" line by line and fix what is wrong. Specifically check: a customer raises a ticket with a proof file, admin answers, the customer sees the reply; assignment goes to the least-loaded active agent; a blocked customer cannot sign in; sign out of all devices ends the other session; account deletion refuses while an upcoming booking exists and works otherwise; safety notification topics cannot be turned off; the language choice persists on the customer and the 8-language labels load; Terms, Privacy, About, FAQ and contact come from the backend and show the published text; every admin button and filter on Customers, Tickets, Refunds and Content works and is hidden or refused for a view-only role.

## PART G. Search by the price the customer pays (commission included)
Today the search fare filter (minFare, maxFare) and sort use the stored operator starting fare while the price shown includes commission. Make filter, sort and the price facets use the SAME price that is shown. Preferred design: store on each trip customerStartingFarePaise (shownStartingFarePaise is the field your folder already started), kept up to date when a trip is published or its fares change and when a commission rule or the default changes (a job that recomputes upcoming trips, run on rule change and nightly). Both the displayed price and the stored field use the SAME function (shownSeatFare / seatRate in the commissions module). Tests: table-driven unit tests; e2e: a trip with a 10% rule shows fare X, is found by maxFare just above X and not by maxFare just below; sort follows the shown price; changing the rule updates search after the recompute; the facets match.

## PART D. Automatic tests
D1 Backend: tsc --noEmit; unit tests for every new pure function (quote, slab choice, rounding, partial split, invariants) and the worker (success; failure then retry then FAILED; restart-safety); e2e for every new endpoint: success, validation, permissions (the customer who is not the owner, operator staff, driver, staff without refunds.manage), idempotency, double cancel, cancel after departure, 50 concurrent cancels of one booking give one refund, cancel racing the payment webhook, operator trip cancellation refunds everyone fully, reject with proof, bulk approve, retry.
D2 Flutter: flutter analyze (no errors) and flutter test in customer_app, admin_app, client_portal, driver_app and packages/shared_permissions, shared_notifications. New tests for the cancel screen, the refund timeline, the admin refunds page (filters, approve, reject needs a reason, retry, bulk), and buttons hidden without permission.
D3 Every failure per R8.
D4 ONE final full run: npm test (all unit) and npm run test:e2e (all e2e, --runInBand) with your own database. Report tests run, passed, failed and the NAME of any failing suite; re-run each failing suite alone once more before calling it real.

## PART E. Browser walk-through
Setup per your ports (backend 4400, web 5401 to 5403): use a fresh database whose name ends with _test (npm run seed:demo refuses any other database), run npm run seed:content with your MONGODB_URI, then create through the apps what is needed: make sure there are published trips, refund slabs, Payout and fees settings, one operator with an owner login, an admin, customers, an agent for tickets. Build web apps with --dart-define-from-file=../../build/google-sign-in-defines.json then --dart-define=ABRA_API_BASE_URL=http://localhost:4400 AFTER it.
Walk: book and pay (development gateway), then cancel one passenger: the quote shows the right slab and amount; the seat is free again in a second tab at once; the refund appears REQUESTED; admin approves; the worker pays it; the customer sees PAID with the reference; cancel the rest; a second customer cancels near departure (lower slab); a refund rejected with proof shows the reason to the customer; a failed refund is retried by the admin; the operator cancels a trip and every customer is refunded in full; messages for each event appear in Messages sent (development provider, nothing really sent) with complete values; the support ticket flow; profile, notification settings, language, account deletion; Terms, Privacy, About, FAQ. Keep a table step | expected | result | screenshot | fixed?; save screenshots under documentation/phase4-verification/ (no secrets or personal data).

## PART F. Final proof
Re-run everything touched, the final full run, the Flutter suites, a last quick browser pass. Write documentation/phase4-verification-report.md (exact numbers, bugs with fixes and regression tests, files changed, open items). A search proving no "Not connected yet", "built in Phase 4", mock or sample text remains on the Phase 4 screens. Report per R12 with the A0 questions as decisions, each with the default you used.
```

### 7.4 S3: WhatsApp templates aligned to Meta

```
# S3: make the WhatsApp code match the templates the owner created in Meta

You work for the owner of Abra Travels (short, informal English with typos: read for meaning). This message is the go-ahead for all of it. Follow rules R1 to R12. Worktree: git worktree add ../abra-wt-whatsapp -b whatsapp-templates main . Test database abra_whatsapp_test, Redis db 3, backend port 4500. Before the first e2e run follow rule R6. Do not edit apps/public_website/*. Event payloads come from S2 (cancellation and refunds): coordinate by reading its worktree, not by editing it.

## 1. Source of truth
COVERAGE (rule R13): also read the master plan documentation/abra-master-plan.md Appendix B (events, notifications and messages) and documentation/customer-message-templates.md and keep documentation/coverage/s3-messages.md with one row for EVERY event and message of Appendix B (event | channels | template | wired | enabled | tested), including the events other sessions will emit later.
Read completely first: C:/Users/user/Downloads/Abra_Travels_WhatsApp_Template_Reference.md
It lists the 14 templates the owner created in Meta WhatsApp Manager (checked 2 Nov 2026) with exact names, categories, headers, bodies, footers, buttons, and the numbered body variables in order. Where our code and that file disagree, the FILE wins (Meta has approved or is reviewing these texts; we cannot change them freely).

## 2. What is wrong today (verify in the code first)
- Names: Meta has booking_confirmed, booking_cancelled, refund_processed, payment_failed, bus_delayed, boarding_started, travel_reminder_24h, travel_reminder_2h, trip_completed_feedback, support_replied, bus_changed, trip_cancelled, trip_share, sos_acknowledged (login_otp does not exist). backend/src/modules/messages/message_templates.ts still uses abra_-prefixed names.
- Two template lists exist: backend/src/modules/notification-templates/customer_message_templates.ts (wired into the event router backend/src/modules/notifications/event_router_core.service.ts, uses Meta-style keys and has a Meta-approved selection in the WhatsApp settings) and the older messages/message_templates.ts. FIRST find out which path really sends the WhatsApp message, and whether the order and number of variables match the Meta file. Remove the duplicate or make one the single source; say what you chose and why.
- Variables: only booking_confirmed matches (7 variables in the same order, PDF ticket in the header). The others need a different number or order (bus_delayed needs 6; support_replied 3; payment_failed 5; booking_cancelled 5; refund_processed 4; boarding_started 5; trip_completed_feedback 2: customer_name and route).
- Reminders: Meta has two (24 hours, and 2 hours with driver name and phone).
- Language code: we send "en"; the file says do NOT assume the code (en, en_US or en_GB): make it a setting per template.
- Static "Visit Website" buttons take NO parameter at send time: check the provider (backend/src/integrations/whatsapp/meta-cloud-whatsapp.provider.ts) does not send a button parameter for them.
- Missing in code: bus_changed (PDF header), trip_cancelled (with refund variable), trip_share (category Marketing; variable 4 must be the real live-tracking URL), sos_acknowledged (no variables).

## 3. Build
1. One table that mirrors the reference file exactly: name, category, language code, header type (none, text, PDF), ordered variable keys, static button yes/no, enabled. Keep the email versions as they are. Map each event to its template (booking cancelled; operator cancels a trip; refund paid; trip delayed; feedback request; support reply; reminders 24h and 2h scheduled by the existing reminder job, or note what is missing).
2. Fill every variable from real event data with one small mapper per template and unit tests. Money as "Rs 1,734" (one function), departure as a readable local date and time, seats as "1, 2". If a value is missing (for example no driver assigned) do NOT send a half-filled message: record "not sent: missing <field>" in Messages sent and log it.
3. PDF header templates (booking_confirmed, bus_changed): attach the customer's real ticket PDF (the service and the documentHeader support exist). Never the sample ticket.
4. Per-template switch: a template is sent only if enabled. Defaults: Active ones may be enabled; booking_confirmed and bus_changed DISABLED until the owner turns them on after Meta approves them; login_otp absent; sos_acknowledged and trip_share defined but NOT wired (Phase 5, session S6). Store the switch and the language code per template in admin Settings, Integrations (or the existing messages settings), editable by an admin with the right permission, audited. Show a read-only list of the 14 templates with name, category, language code and state if a suitable page exists.
5. Sign-in codes: SMS is NOT needed now. Meta refused to create login_otp, so there is no approved sign-in template. Keep sending sign-in codes through WhatsApp disabled in production until the owner confirms the template is Active; make sure the customer app and backend do not claim "sent on WhatsApp" when it was not sent and do not fail silently; keep the development provider (writes the code to the server log in development only). Google sign-in is the working sign-in for now.
6. Replace documentation/whatsapp-templates.md so that it describes the templates exactly as in the reference file (names, variables in order, which are enabled) and says the wording lives in Meta, not in our code. Keep a test that fails when the code table and the document drift apart.

## 4. Tests
Unit tests for every mapper (all 14), the money and date formatters, "missing value is not sent", the switch, no button parameter for static buttons, language code from settings, the PDF header only for the two PDF templates. Event-router and sender tests updated to the new names. NO test sends a real WhatsApp message: use the development provider. Run tsc, the unit tests of the messages, notifications and notification-templates modules, and the e2e suites you touched. Report per R12 with a table: Meta template | our event | enabled | wired | tested.
```

### 7.5 The shared template for S4 to S12

Fill the values from section 7.6, then give it to the session.

```
# {SESSION}: build {PHASE_NAME}, test it, fix it, prove it (one session, one report)

You work for the owner of Abra Travels (short, informal English with typos: read for meaning). This message is the go-ahead for all of it: do it in order, fix every problem you find, and send ONE report. Follow rules R1 to R12 (paste them above this line).
Worktree: git worktree add ../abra-wt-{NAME} -b {BRANCH} main . Ports: backend {BACKEND_PORT}, web builds {WEB_PORTS}. Tests: E2E_DB_NAME={DB} E2E_REDIS_DB={REDIS} E2E_QUEUE_PREFIX={NAME}; see documentation/testing-parallel.md (if it is not in your worktree yet, S0 is making it: until then run only unit tests, and run e2e one at a time after checking that no jest process is running). e2e with --runInBand.
FILES YOU OWN (edit only these): {OWNS}. Anything else you must change: make the smallest change and list it in the report under "outside my area".

## Read first
The MAIN DOCUMENT is documentation/abra-master-plan.md. Read Part 0, Part 1, Part 2, Part 3 (three files per feature), Part 5 (rules for every feature) and Part 6 (testing plan), then {PLAN_SECTION} with its "your test checklist" and "Done when" line, then the appendices listed for you in section 7.7 of documentation/five-day-plan-and-session-prompts.md ({APPENDICES}). Also the matching demo pages in prototypes/*_demo_model.html and documentation/architecture.md, authorization.md, notification-architecture.md, testing.md, state-machines.md. Where the master plan and the code disagree, the code wins for what exists and the master plan wins for what to build; say so in the report.

## Coverage (rule R13: nothing may be missed)
Before you build, write documentation/coverage/{NAME}.md with one row for EVERY item of your scope found in the master plan: each feature row of your phase, each screen, button, filter, dialog and endpoint in your appendices, each collection of Appendix A, each event and message of Appendix B, each access value of Appendix C, and each line of your phase's test checklist. Columns: item | master plan location (part, appendix, line) | status | file where built | test that proves it | evidence. Status is exactly: done and tested / built not tested / partly (what is missing) / not done (why, who must act). Update it as you go and at the end. Never drop an item silently. Your report states the counts. At the end add a short paragraph "what was built and tested" for the master plan's Part 9 progress log (the integration step copies it; do not edit Part 9 yourself).

## Build
{SCOPE}

## Rules for every screen
Real data from the backend, no sample or mock data; layout and wording match the demo page (compare side by side in the browser); every button works; buttons are hidden for roles without the permission and the server refuses the call; empty, loading and error states are plain. New permissions: append to the backend permission catalogue, mirror in packages/shared_permissions, give system roles their keys. Every change audited (append action names and labels at the END of the lists). Events with full payloads for messages (S3 maps them to Meta templates).

## Test (exact numbers)
Backend: tsc --noEmit; unit tests for pure logic; e2e for every endpoint (success, validation, permission, ownership, idempotency, concurrency where money or seats are involved). Flutter: flutter analyze (no errors) and flutter test in every app you touched and in packages/shared_permissions and shared_notifications. Every failure per R8.
Browser: build your web apps with flutter build web --profile --dart-define-from-file=../../build/google-sign-in-defines.json and then add --dart-define=ABRA_API_BASE_URL=http://localhost:{BACKEND_PORT} AFTER it; serve with python -m http.server; start your backend with CORS_ALLOWED_ORIGINS for your ports and MONGODB_URI for your own local database. Walk the plan's checklist step by step with screenshots and fix what you find (R10 for sign-in).

## Report
Per R12. Do not commit; ask before anything is committed, pushed or merged.
```

### 7.6 Values for S4 to S12

| Session | NAME and BRANCH | PHASE_NAME and PLAN_SECTION | OWNS | SCOPE |
|---|---|---|---|---|
| S4 | driver, phase5a-driver | Driver app: trips and check-in. Phase 5, feature "Driver app: trips and check-in" | backend drivers, trip-operations, check-in; apps/driver_app | Driver sign-in (mobile number and password), assigned trips, passenger list, QR check-in that verifies the signed ticket QR, board, start, end, delay. Emit events bus.delayed (delay minutes, reason, updated departure) and boarding.started (bus number, boarding point) with the values the Meta templates need. The pre-trip checklist is a placeholder for Phase 9 (S10). A trip needs an assigned driver: handle "Driver: Unassigned" with a plain message. |
| S5 | tracking, phase5b-tracking | Live tracking. Phase 5, feature "Live tracking" | backend live-tracking; the live-tracking screens of customer app, admin app, client portal; the GPS sender in the driver app (coordinate with S4 by reading its folder) | GPS from the driver app every few seconds, stale-position handling, replay. A live-position topic that only people with a paid booking on that trip, the operator and staff can follow (NOT the open trip:<id> topic, which lets any signed-in person follow seat changes). Customer Track screen, admin Live tracking, operator Live buses. Provide the tracking data that the website endpoints track/:pnr and shared-journey/:token will read. Ask the owner which map provider and key to use; until then use the Maps setting in admin Settings, Integrations (it supports an "osm" option). |
| S6 | safety, phase5c-safety | SOS, safety, sharing, incidents. Phase 5, features "SOS and women safety", "Trip sharing", "Incidents" | backend women-safety; the SOS, safety, sharing and incident screens of all apps | SOS from customer or driver (hold to send, I am safe), acknowledge, escalate, resolve or false alarm with proof, SOS board, safety settings (acknowledge and escalate minutes, police number, safety team, SOS hold seconds), emergency contacts alerted on WhatsApp (approved templates sos_acknowledged and trip_share) and in the app, NO SMS. Trip sharing: share link by WhatsApp or copy, ends when the trip ends, admin can revoke, public family view by token. Incidents logged by support with severity, status and proof. sos_acknowledged is sent only when the safety team's call workflow really starts. Note that trip_share is a Marketing template: contact the owner about opt-in before sending to other people's numbers (development provider only for now). |
| S7 | payouts, phase6-payouts | Money out. Phase 6 | backend settlements, reconciliation; the settlement and earnings screens | Booking financials, settlement cycles, adjustments from refunds (S2 emits the data), holds, manual payout and Razorpay Route as a setting (manual first), GST statement, payout file, operator earnings screen. Settlement totals equal payments minus commission minus refunds to the paisa for every operator in the seed data. |
| S8 | admin, phase7-admin | Rest of the admin portal. Phase 7 | apps/admin_app pages not owned by other sessions; backend reports, analytics, notifications, popular-routes, chatbot | Dashboard, reports, announcements, popular routes, global search, AI assistant, removal of the last demo data and every "not connected yet" text. |
| S9 | client, phase8-client | Rest of the client portal. Phase 8 | apps/client_portal pages not owned by other sessions | Operator dashboard, staff and roles, earnings (after S7), live view (after S5), whatever is left of the plan's Phase 8 list. |
| S10 | driverfull, phase9-driver | Driver app in full. Phase 9 | apps/driver_app checklists and reports; backend driver_reports, driver_rules | Pre-trip and end-of-trip checklists maintained by the operator, daily and weekly reports built from system numbers, incident, bus problem and expense reports, operator review, minimum rules set by Abra. Replaces the S4 placeholder. |
| S11 | website, public-website | Public website real data. Phase 10 | apps/public_website; public endpoints in content, onboarding, popular-routes | Merge the existing public-website branch (commit 4444ceb). Replace its temporary track/:pnr and shared-journey/:token data with the real tracking (S5) and sharing (S6). Render CMS text as escaped plain paragraphs, never as HTML. Make the website session's backend support fix identical to the one already in main. |
| S12 | hardening, phase11 | Languages, hardening and launch. Phase 11 | tests, scripts, translation files, documentation | A list of every translated label of the 8 languages for native-speaker review, load and security tests (login rate limits, ownership checks, injection, file upload limits), a backup and restore test of MongoDB, a staging run checklist, release checklist for the stores. Start only when most other sessions have delivered. |

---

### 7.7 Which parts of the master plan each session must cover

The coverage file of each session (rule R13) contains every row of these parts. {APPENDICES} in the template is the "Appendices" column.

| Session | Phase section in Part 4 | Appendices and parts to cover |
|---|---|---|
| S1 | Phase 3 | Appendix F (customer search, results, trip, seats, points, passengers, review, offers, pay, confirmation, ticket), Appendix D (bookings, payments, offers, messages), Appendix E (bookings, offers), Appendix H (offers), Appendix A (bookings, payments, offers, coupons), Appendix B (booking, payment events), Part 6 |
| S2 | Phase 4 | Appendix F (My trips, booking, cancel, refund, support, ticket, profile, edit profile, language, delete account, information pages), Appendix D (refunds, support tickets, customers, content, messages), Appendix E (booking detail), Appendix A (refunds, tickets, replies, customers, pages, faqs, contact), Appendix B (cancel, refund, support events) |
| S3 | Appendix B | Appendix B in full (every event, notification and message), customer-message-templates.md, notification-architecture.md |
| S4 | Phase 5, "Driver app: trips and check-in" | Appendix G (home, trip, profile, check-in, board, start, end, delay), Appendix A (drivers, trips operations, check-in), Appendix B (bus delayed, boarding started) |
| S5 | Phase 5, "Live tracking" | Appendix D (Live tracking), Appendix E (Live buses and safety), Appendix F (Live tracking), Appendix G (GPS), Appendix H (Track my bus), Appendix A (live) |
| S6 | Phase 5, "SOS and women safety", "Trip sharing", "Incidents" | Appendix D (SOS board, Safety settings, Incidents and sharing), Appendix F (Women safety and SOS, Trip sharing), Appendix G (SOS), Appendix A (sos, safetyCfg, sharing, incidents), Appendix B (SOS and sharing events) |
| S7 | Phase 6 | Appendix D (settlements, Payout and fees, commission statements, reports of money), Appendix E (Earnings and settlements), Appendix A (settlements and related), Appendix B (settlement events) |
| S8 | Phase 7 | Appendix D: every page not owned by S2, S5, S6, S7 (dashboard, reports, announcements, popular routes, staff and roles, audit, search, assistant, settings, flags), Appendix C |
| S9 | Phase 8 | Appendix E: every page not owned by S1, S2, S5, S7 (dashboard, staff and roles, notifications, company and the rest), Appendix C |
| S10 | Phase 9 | Appendix G: every screen not owned by S4, S5, S6 (rules, reports, checklists, expenses), Appendix A (driver reports, rules, checklists) |
| S11 | Phase 10 | Appendix H in full, Part 4 Phase 10 (website and partner), Appendix A (partners, api clients, partner webhooks) |
| S12 | Phase 11 | Part 6 (testing plan), Part 7 (open items), Appendix K (languages), Part 5 (rules: rate limits, security, accessibility) |
| S13 | all phases | Every row of Part 4, Appendices A to H, Part 5, Part 6, Part 7 (see 7.8) |

### 7.8 S13: coverage audit of the whole master plan (nothing missed)

```
# S13: audit the whole master plan against the real code, find every gap, get every gap fixed

You work for the owner of Abra Travels (short, informal English with typos: read for meaning). This message is the go-ahead for all of it. Follow rules R1 to R13. Worktree: git worktree add ../abra-wt-audit -b coverage-audit main (or from the integration branch if the owner says so). Backend port 4630, test database abra_audit_test, Redis db 13, web port 5631. You audit and write; you do not rewrite other sessions' features. For a gap you fix only small, safe things yourself (a missing label, a hidden button, a missing test); everything bigger goes into the gap list for the session that owns that area.

## Goal
The owner must be sure that NOTHING in the master plan (documentation/abra-master-plan.md) is missing. You produce the proof, page by page, and you repeat the audit until every gap is either closed or explained.

## Method
1. Read the master plan Part 0, Part 2, Part 3, Part 5, Part 6, Part 7, then every Phase section of Part 4 and Appendices A to H.
2. Build documentation/coverage/audit.md with one row for EVERY: feature row of every phase (Part 4); every page, tab, button, filter, dialog and endpoint in Appendix D (admin), E (client portal), F (customer app), G (driver app), H (website); every collection in Appendix A (does it exist with its indexes?); every event and message of Appendix B (is it emitted, routed, tested?); every access value of Appendix C (does the system role really hold exactly those keys?); every rule of Part 5 (for example rate limits, audit on every change, no secrets in logs, accessibility, languages); every open item in Part 7 (still open? owner?). Columns: item | master plan location with line number | exists in backend (file) | exists in the app (file) | test | works in the browser | status | gap.
3. Check by READING the code and by RUNNING it: for every page row open the page in the running apps (admin, client portal, customer, driver, website; start them yourself on your own ports with your own database, see the template) and confirm it loads real data, each button works, a role without permission sees no buttons and the server refuses. For every endpoint row call it (a script with the development sign-in) and check the permission and the answer. For every event row trigger it and check the message record.
4. Check the demos in prototypes/ against the apps: every page that exists in a demo must exist in the real app, with the same layout and wording. List every difference.
5. Check for leftovers: search all apps and the backend for "not connected yet", "built in Phase", "TODO", "mock", "sample", "demo data", hard-coded numbers and emojis; list each hit.
6. Check the money and safety rules by test: the 500-concurrent-request seat test, the payment race, refund invariants (paid = refunded + remaining), settlement totals, permission tests for every role of Appendix C.

## Output
1. documentation/coverage/audit.md (the full table).
2. documentation/coverage/gaps.md: every gap with: item, master plan location, severity (blocks testing / blocks launch / polish), the session that owns it (S1 to S12), the exact fix needed, and the test that will prove it.
3. Send the gap list to the owner at the end of each audit round. After the owner's sessions fix gaps, run the audit again on the new integration branch. Repeat until every row is "done and tested" or "not done, reason, owner decision".
4. Also write the counts: total rows, done and tested, built not tested, partly, not done, per phase and per app, and the trend from round to round.
5. Master plan Part 9 (progress log): append the real state per phase once the rounds are finished.
Report per R12 and R13. Do not commit.
```

## 8. Daily merge and integration (run each evening)

1. Each session asks the owner "commit?" after its report is checked. Only then commit on its own branch.
2. Make an `integration` branch from `main`. Merge branches in this order, resolving conflicts as you go: S0 (test isolation), S2 (Phase 4), S1 (Phase 3 fixes), S3 (WhatsApp), S4, S6, S5, S11, then the Day 2 and Day 3 sessions.
3. Expected conflict spots: the permission catalogue and the Dart permission keys, the audit-log action lists and labels, the support, content and onboarding modules, `trip.schema.ts` and the trip catalogue repository (S2 search price), `customer_en.arb` and the strings files (append conflicts: keep both).
4. After each merge: `tsc --noEmit`, backend unit tests, the permissions parity test, and `flutter analyze` in the four apps.
5. Day 3 night: a full backend e2e run on the integration branch, with the S0 isolation and one database name.
6. Copy each session's "what was built and tested" paragraph (from its coverage file) into Part 9 of `documentation/abra-master-plan.md`, so the plan shows the real state. Only the integration step edits Part 9.
7. Merge the coverage files from `documentation/coverage/` too. S13 uses them for the audit.
8. Push `integration` or `main` only when the owner says so.

## 9. How the owner checks each report (before saying "commit")

1. Does it show exact numbers: tests run, passed and failed, for backend and every app? A report without numbers is not accepted.
2. Is every failure either fixed (with a regression test) or explained with a root cause?
3. Are there screenshots for the browser steps, and do they show real data?
4. Did it stay in its own folders? Look at "files changed outside my area".
5. Did it avoid Atlas and real messages? A good report says which database name it used.
6. Ask the session one question you can verify: for example "show the command and output of the last full test run".
7. Spot-check one claim yourself in the running apps (backend http://localhost:4000, apps 5001 to 5004).
8. Does the report give the coverage counts (rule R13)? Open the session's `documentation/coverage/<session>.md`, pick three rows at random and check that each one is really built and tested as the row says. Is every row that is not "done and tested" explained? Does any part of the master plan for that session's scope have no row at all? If so, the session has missed something: send it back.

## 10. Owner tasks (calendar days, start today)

| Task | What to do | What to send back |
|---|---|---|
| Razorpay | Save the test Key ID, Key Secret and Webhook secret in admin Settings, Integrations. Point the Razorpay webhook at the backend's payments webhook address and subscribe to payment, refund and payment link events. | Tell S1 when saved |
| Meta sign-in template | Create the Authentication template (name login_otp, Copy code, security recommendation, 5 minutes). If Meta refuses with a permission error: check payment method, business verification and ownership of the WhatsApp account, then open a Meta Business Support request. Or decide Google-only for now. | Template name and language code |
| Meta templates | Get booking_confirmed and bus_changed approved. Read the exact language code of each template in WhatsApp Manager. | The codes, the statuses |
| Accountant | Ask: is GST charged on the price that includes commission; is GST charged on the convenience fee; invoice wording. | The answers |
| Lawyer | Review the Terms and Privacy starter text (admin app, Content, Pages). | Approved text published in admin |
| Security | Rotate the old live Razorpay key and secret in the legacy finance repository. | Confirmation |
| Atlas | The Terms and Privacy starter pages were added to the hosted Atlas database by mistake. Decide: leave them, or have them removed. The Atlas admin password was not changed. | Your decision |
| Background worker | Without the worker, messages and expiry jobs do not run. Tell the sessions when to start it (development providers only). | Your decision |
| Commits | After each checked report, say "commit". Push when you decide. | |

## 11. Risks and how this plan handles them

| Risk | Handling |
|---|---|
| One slow machine for all sessions | Waves, at most 4 or 5 at the same time, builds in the background |
| Sessions wiping each other's test data | S0 first, per-session database and Redis, rule R6 |
| Merge conflicts in shared lists | Append-only lists, daily merge, parity test without a magic number |
| A session touching Atlas | Rule R2 in every prompt; seed and start commands always set MONGODB_URI |
| Reports that over-claim | Section 9 checklist, exact numbers required, R8 and R9 |
| Docker stops or turns unhealthy | `docker restart abra-mongodb` fixes unhealthy; keep Docker Desktop open during full runs |
| Meta and Razorpay not ready | Development providers and signed fake payloads for tests; owner tasks started on Day 1 |
| Something in the master plan is missed | Rule R13 and coverage files for every session; S13 audits the whole plan page by page and repeats until no gap is unexplained; the owner's check number 8 |
| Scope too big for 5 days | The order in section 5 puts the testable core first; later sessions start when an earlier one finishes |
