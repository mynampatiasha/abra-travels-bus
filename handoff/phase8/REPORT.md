# Phase 8 REPORT: rest of the client (operator) portal

Cloud session, 20 November 2026. Branch **`claude/phase8-client-portal`**, cut from `claude/phase7b-admin-dashboard-reports` (PR #3, itself on the Phase 10 website branch, PR #2) with **`claude/phase9-driver-app` (PR #1) merged in**, so the operator portal is tested against Phases 7B, 9 and 10 together. Merge #1, #2 and #3 first; this PR then shows only Phase 8.
Merge of Phase 9: conflicts only in the append-only lists (audit actions, labels, BOARD, CONTRACTS) and the reports module; both sides kept (rule C8).

## What works now
1. **Operator dashboard (E.1)** was six "Not connected yet" cards. New `GET /client/dashboard` (own operator only, the same definitions as the admin dashboard, C34): bookings today, earnings for 7 days after Abra commission, average occupancy, upcoming trips, active buses, buses live now, drivers on duty; customer rating shows "—" because no reviews are collected. Needs attention: trips in 48 hours without a driver, bus papers expiring in 14 days, driver reports waiting for review, refunds not paid. Charts for 14 days of bookings and earnings, booking status, occupancy by route.
2. **Commission (E.17)** was a placeholder and had no client endpoint. New `GET /client/commission` (the rules that apply to you, your routes, bus types) and `POST /client/commission/calculate` (your fare in; commission, fare shown, GST, fee, customer pays, you receive out), using Abra's own rule resolution with the operator taken from the signed-in user. A route of another operator answers 404.
3. **Trip manifest (E.13) was always empty** (`bookings: []`, "No bookings yet." whatever was sold). It now lists every live passenger of a paid booking by seat, with boarding and dropping point, phone and the check-in result; cancelled passengers and unpaid bookings are left out. New `GET /client/trips/:id/manifest.pdf`; the portal's "Download manifest" button downloads it (it only showed a message before).
4. **Portal user roles (E.20)**: an operator could store any role key on a portal user, `SUPER_ADMIN` included, and an unknown role silently became Booking staff. Now only Manager, Booking staff or Accounts can be given (operator roles; never the owner, driver, conductor or a full-access role); anything else answers 400. This was not a privilege escalation (permission resolution ignores roles of another user type, so such a user had no access) but it stored wrong data. The regression test fails without the fix.
5. **Bookings (E.14)**: Export CSV (the endpoint did not exist) and Call passenger.
6. **Undo (E.6, E.11)**: removing a crew member or a fare can be undone (`POST /client/crew/:id/restore`, `POST /client/fares/:id/restore`, audited `fare.restored`). The crew restore method existed without an endpoint and skipped the operator check for accounts without an operator; now own operator only.
7. **Offer requests (E.15)**: View one and Export CSV.
8. **No placeholder or mock left in the client portal**: zero "Not connected yet"; the last mock file (`lib/core/mock/abra_mock_db.dart`, unused) is deleted and the no-sample-data test now allows nothing. The staff page's matrix error no longer pretends the feature is missing (the endpoint existed).

## Tests (exact numbers, final code)
| Check | Result |
|---|---|
| backend `npx tsc --noEmit` | 0 errors; eslint on new and changed files: 0 errors |
| backend `npm test` | **110 suites, 1105 tests, all passed** (one earlier run hit main's known flaky `queue-registry` timing test; passed on re-run) |
| backend e2e, touched and merged modules | **32 suites, 428 tests, all passed** (reports, commissions, coupons, fares, trips, operator-staff, drivers, trip-operations, rbac, content, popular-routes, settlements), then after the lint move **20 suites, 241 tests, all passed** for reports, coupons, operator-staff, fares, trips, bookings, commissions |
| new e2e | client-dashboard-commission 4, portal-undo-offers 3, portal-users-bookings 3; every one checks another operator gets 404 or sees nothing |
| client_portal | analyze: 1 issue (the same as main); **90 tests passed** (+2 new, 1 updated wording) |
| admin_app | 16 issues as main; **308 passed + the same 12 known failures** (payout 10, admin_app_test 1, safety 1) |
| driver_app / shared_permissions | analyze clean, 26 passed / 16 passed (permission parity 108) |

## Coverage (R13): `documentation/coverage/phase8-client-portal.md`
**418 items: 135 done and tested, 2 built not tested, 266 partly, 15 not done.** Partly = screen rows on the screen and widget-tested with a fake server, not compared with the demo in a browser.

## Not done and why (owner decisions)
- **Operator cancels a customer booking** (E.14 "Cancel booking"): cancellation belongs to Phase 4 (C9) and `cancelledBy` only allows CUSTOMER, ADMIN or TRIP_CANCELLED. An operator path needs your decision on who bears the refund and whether Abra approves it. Operators can cancel a whole trip today (everyone is refunded).
- **Add role in the portal** (E.20): roles are shared by every operator, so an operator editing a role would change all operators. The portal matrix is read-only. Per-operator roles need a design.
- **Bus import from a file** (E.4): not built (crew import exists).
- **Plan rows that are template copies**: notifications import/export, offer-request restore, PATCH where the code uses PUT (listed on the coverage rows).
- No browser click-through of the 20 portal pages.

## Owner actions
- Decide operator booking cancellation (who pays, approval) and per-operator roles.
- Check live data once: portal users of type OPERATOR_STAFF whose role is not an operator role (they have no access; reassign them).
- Privacy: the operator manifest shows the passenger's full phone number (operators call passengers); the driver app keeps it masked. Confirm this is wanted.
