# Phase 7B REPORT: admin dashboard, reports, popular routes, staff matrix and sessions

Cloud session, 19 November 2026. Branch **`claude/phase7b-admin-dashboard-reports`**, cut from **`claude/phase10-public-website`** (PR #2), because the popular-routes admin page needs the website's popular-routes module and the live route counts. Merge PR #2 first; this PR then shows only the Phase 7B changes.
Environment: Node 24.22.3, MongoDB 7.0 replica set (conda-forge, fresh data dir per e2e run), Redis 7, Flutter 3.47.9.

## What works now
1. **Dashboard (D.1) is live.** It was a page of fixed demo numbers ("1,428 bookings", "Rs 14.2 L"). New `GET /admin/dashboard?range=today|7d|30d` counts, in India days: bookings, gross sales and commission (paid bookings only) with the change against the previous period; active operators (and how many joined this month); active trips; buses that sent a position in the last 5 minutes; refunds pending; average occupancy of the trips that left. "Needs your attention": KYC waiting, open SOS, failed payments, settlements to approve, bus papers expiring in 14 days, place requests. Charts for bookings, revenue and commission per day; booking status; top routes and operators; latest activity from the audit log. Every card and attention item opens the admin page that lists the records behind it. Export downloads the same numbers as CSV. Roles without `bookings.read` see a plain note and no call is made.
2. **Reports (D.32) are live.** Sales, Operators, Routes, Cancellations, Refunds, Occupancy, Commission for 7, 30 or 90 days with search; Table or List; a row opens the bookings behind it inline ("Export these rows", "Close details"); Export CSV and "Excel (CSV)"; Print. Totals and the sales-by-day chart. CSV cells are formula-safe, money in rupees with two decimals.
3. **Popular routes (D.28)**: admin list in order with bookings of the last 30 days and the live numbers; Add route (only city pairs that have an active route); move up / down; show / hide; delete with Undo; View; Export CSV. Every change is audited (`popular-route.*`). The website and the customer home follow this order (Phase 10 public endpoint).
4. **Staff and roles (D.35)**: the Permission matrix tab was a placeholder although the `/access-matrix` API existed; it now shows every admin role on every page, lets Super Admin (roles.manage) set one cell, set every area for a role, and add a role. The Sessions tab (placeholder) now lists every signed-in staff device (person, device, IP, signed in) with Sign out (new `GET /admin/staff/sessions`, `DELETE /admin/staff/sessions/:id`, audited as `staff.session.revoked`, the device can no longer refresh).
5. **Access (Appendix C)**: Dashboard needs `bookings.read` (Support and Accounts may look), Reports need `reports.read` (Accounts yes, Support no), Popular routes use the help-content keys (Support and Accounts no). Accounts gained `bookings.read` and `reports.read`; no permission key was added to the catalogue (parity count unchanged).

## Tests (exact numbers, final code)
| Check | Result |
|---|---|
| backend `npx tsc --noEmit` / eslint on the new and changed files | 0 errors / clean |
| backend `npm test` | **104 suites, 1027 tests, all passed** (+1 suite, +4 tests: report ranges and CSV) |
| backend e2e: reports, popular-routes, content, rbac, sessions, settlements | **14 suites, 154 tests, all passed** (fresh mongod) |
| of which new: `dashboard-reports.e2e-spec.ts` | 11/11, every number hand-worked from the seed (7 days: 4 bookings, gross 110,001 paise, commission 10,999; 30 days: gross 150,001; per operator, per route, refunds, occupancy 50 % and 75 %) |
| of which new: `popular-routes-admin.e2e-spec.ts` | 5/5 |
| of which new: `staff-sessions.e2e-spec.ts` | 3/3 |
| admin_app `flutter analyze` | 16 issues, the same as main |
| admin_app `flutter test` | **300 passed, 12 failed**: the same 12 known failures of main (payout_test 10, admin_app_test 1, phase5_admin_safety_test 1). New: insights_test.dart 7, staff_test.dart +2 |

## Coverage (R13): `documentation/coverage/phase7b-admin.md`
**194 items: 99 done and tested, 0 built not tested, 84 partly, 11 not done.** Partly = screen rows widget-tested with a fake server and not compared with the demo in a browser. Not done: listed below.

## Not done and why
- **Settings: Company, Booking rules, Security tabs** (D.34) still say "Not connected yet". No backend exists. Booking rules would change the seat-hold time (600 s), seat limit (6) and sales cut-off that Phase 3 hard-codes; that needs the owner's decision on who may change them and a Phase 3 regression run. Company and Security can follow the same pattern as Help content.
- **Banners, Analytics** (D.25): impressions and clicks are not recorded by the customer app or the website.
- **Offers page**: two sections say "Not connected yet - built in Phase 3"; not reviewed here.
- **Driver rules / Driver reports placeholders** remain on this branch; they are replaced by PR #1 (Phase 9).
- Reports "Rating" column: no rating data exists. Popular routes "Searches (30 d)": searches are not logged (null, the page says so).
- Client portal Dashboard and Staff (Phase 7 checklist lines 507, 512) belong to Phase 8.
- No browser click-through of all 38 admin pages and no side-by-side comparison with the demo pages.

## Master plan differences
- Refunds tab "View / Edit -> GET /admin/reports/:id": the Refunds tab opens the bookings behind a refund inline; refunds are viewed and edited on the Refunds page (Phase 4).
- "Excel (CSV)" downloads the same CSV (Excel opens it); there is no .xlsx writer.
- Dashboard number cards link to the existing list pages rather than a new "records" endpoint.

## Files changed outside the reports and popular-routes modules and the admin pages
`backend/src/modules/rbac/roles/system-roles.ts` (Accounts: bookings.read, reports.read), `backend/src/modules/rbac/staff_admin_manage.ts` and `.service.ts` (sessions endpoints), `backend/src/modules/sessions/schemas/auth-session.schema.ts` (appended revocation reason REVOKED_BY_ADMIN), `backend/src/modules/audit-logs` (appended `popular-route.*`), `apps/admin_app/lib/routing/admin_routes.dart` (dashboard -> bookings.read, popular routes -> content.read), `apps/admin_app/lib/core/browser_files*.dart` (printPage), `apps/admin_app/lib/features/staff/*`.

## Owner actions
- Decide who may change the booking rules (seat hold, seat limit, sales cut-off) before that Settings tab is built.
- Compare the new pages with `prototypes/admin_demo_model.html` in a browser.
