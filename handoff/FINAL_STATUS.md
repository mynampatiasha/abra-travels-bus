# Abra Travels: final status of the phases (21 November 2026)

No pull request was merged by Claude; the owner approves every merge. Each phase has its own branch and PR, a
REPORT with the real test output and a coverage file (rule R13). The PRs stack: each branch was cut from the one
before it, so **merge them in this order: #1, #2, #3, #4, #5, #6**. After each merge the next PR shows only its own
phase.

| Phase | PR | Status | Tests (final code) | Report and coverage |
|---|---|---|---|---|
| 6 Money out: settlements and payouts | none needed: already in `main` | Merged before this session; re-checked on main 0c3d061 | tsc 0, unit 103 suites / 1,023, settlements e2e 44/44 | handoff/phase6 |
| 9 Driver app in full | [#1](https://github.com/mynampatiasha/abra-travels-management/pull/1) | Open, passed | tsc 0, unit 109 / 1,101, Phase 9 e2e 53/53, Phase 5 e2e 14/14 x3, driver_app 26, client_portal 88, admin_app same 12 known failures | handoff/phase9/REPORT.md, documentation/coverage/phase9.md (258 items: 115 done and tested, 35 not done) |
| 10 Public website | [#2](https://github.com/mynampatiasha/abra-travels-management/pull/2) | Open, passed | tsc 0, unit 103 / 1,023, e2e 18 suites / 255, website vitest 41, Playwright 16 against a live backend | handoff/phase10-website/REPORT.md, documentation/coverage/phase10-website.md (66 items: 61 done and tested) |
| 7B Admin dashboard and reports | [#3](https://github.com/mynampatiasha/abra-travels-management/pull/3) | Open, passed (global search test fix added 21 Nov) | tsc 0, unit 104 / 1,027, e2e 14 suites / 154, admin_app 300 + 12 known failures | handoff/phase7b/REPORT.md, documentation/coverage/phase7b-admin.md (194 items: 99 done and tested, 11 not done) |
| 8 Rest of the client portal | [#4](https://github.com/mynampatiasha/abra-travels-management/pull/4) | Open, passed | tsc 0, unit 110 / 1,105, e2e 32 suites / 428, client_portal 90, admin_app 308 + 12 known, driver_app 26, shared_permissions 16 | handoff/phase8/REPORT.md, documentation/coverage/phase8-client-portal.md (418 items: 135 done and tested, 15 not done) |
| 10 Partner API (and admin Partners page) | [#5](https://github.com/mynampatiasha/abra-travels-management/pull/5) | Open, passed | tsc 0, unit 110 / 1,105, partner e2e 8/8, related e2e all passed, admin_app 310 + 12 known | handoff/phase10-partner/REPORT.md, documentation/coverage/phase10-partner.md (45 rows: 32 done and tested, 5 not done) |
| 11 Languages, hardening, launch readiness | [#6](https://github.com/mynampatiasha/abra-travels-management/pull/6) | Open, passed (owner items open) | **Whole backend e2e on main plus every phase branch: 94 suites / 1,107 tests, all passed**; unit 110 / 1,105; client_portal 90 | handoff/phase11/REPORT.md, documentation/coverage/phase11-launch.md (35 rows: 18 done and tested, 4 not done, 10 owner) |

"12 known failures" in admin_app (payout 10, admin_app_test 1, phase5 safety 1) and 16 analyze issues were on `main`
before this work and are unchanged by every PR.

## Bugs found across the apps and fixed (connectivity and correctness)
- Trip manifest was always empty for operators (Phase 8); now real passengers with check-in, and a PDF.
- Operator dashboard and commission page showed placeholders; now live from the backend (Phase 8).
- An operator could store any role (even SUPER_ADMIN) on a portal user (Phase 8).
- Admin dashboard and reports were fixed demo numbers; now counted from real records (Phase 7B).
- Website showed invented data; now only real records (Phase 10 website).
- Driver report edit (`PATCH /driver/reports/:id`) bug (Phase 9).
- Seat holds and repeated bookings answered 500 under concurrent load (Phase 11).
- Global search test out of date after the Accounts role change (Phase 11, fix also on #3).

## Launch blockers (must be done before going live)
1. **Website Next.js 14.2.35**: 1 critical and 1 high security advisory. Upgrade to Next 16 in its own PR and re-run
   the Playwright suite. The site must not be deployed on 14.x.
2. Everything in "Owner actions" below marked (launch).

## Owner actions (only the owner can do these; nothing was faked)
- (launch) The accountant's sign-off of the GST statement and rule C24.
- (launch) Razorpay live/test keys and switching on Razorpay Route.
- (launch) WhatsApp/Meta credentials.
- (launch) Any production deploy; a staging environment; the k6 load test and a penetration test on staging.
- (launch) Atlas point-in-time backup on the production cluster; keep FIELD_ENCRYPTION_KEY in the secret store.
- (launch) Native-speaker translations of the 7 languages (pack: documentation/translations/abra-translation-pack.csv;
  load back with `python3 documentation/_tools/translation_pack.py import <file>`), and a review of the driver app's
  existing Telugu and Hindi.
- (launch) App store and Play store releases; acceptance criteria sign-off.
- Decisions: operator cancellation of a customer booking (Phase 8); per-operator roles (Phase 8); partner payment
  model (prepaid wallet built), partner commission, approval of partner refunds, whether a partner app is needed
  (Phase 10); Table/List switch and demo comparison in a browser (Phase 9); publish the website policy pages and
  contact details, REVALIDATE_SECRET, map provider (website).
