# Coverage: Phase 7B, rest of the admin portal (dashboard, reports, popular routes, staff and roles)

Rule R13. Scope: master plan Part 4 Phase 7 (lines 488-512) for what Phase 7A (announcements, global search; merged) did not cover, Appendix D.1 Dashboard (1043-1064), D.28 Popular routes (2181-2207), D.32 Reports (2313-2422), D.35 Staff and roles (2485-2530), and the Phase 7 goal "every admin page is now live and no mock remains", Appendix C rows for these pages.
Branch `claude/phase7b-admin-dashboard-reports`, cut from `claude/phase10-public-website` (it needs the website's popular-routes module). Updated 19 November 2026.

## 1. Feature rows, checklist, access, the "no mock remains" sweep (by hand)

| # | item | plan line | status | built in | test that proves it |
|---|---|---|---|---|---|
| F1 | Feature: Dashboards and reports: every number card opens the records behind it; reports render on the page and export | 498 | done and tested (cards and attention items link to the pages that list the records; reports export CSV that Excel opens) | backend/src/modules/reports/*; admin_app features/dashboard, features/reports | dashboard-reports.e2e-spec.ts (11, hand-worked numbers); insights_test.dart |
| F2 | Feature: Announcements and popular routes: ordered popular routes | 499 | done and tested (announcements were Phase 7A) | popular-routes/popular_routes_admin_manage*.ts; admin_popular_routes_page.dart | popular-routes-admin.e2e-spec.ts (5); insights_test.dart |
| F3 | Feature: Staff, roles and access matrix (matrix editable, operator staff limited to their company) | 500 | done and tested for the admin side: the Permission matrix tab now reads and edits /access-matrix (the backend existed); the Sessions tab lists every signed-in staff device with Sign out (new endpoints) | staff_access_tabs.dart; staff_admin_manage*.ts | staff_test.dart (2 new); staff-sessions.e2e-spec.ts (3); rbac e2e 6 suites / 58 |
| F4 | Done when: reports match the transactions | 494 | done and tested: every report and card is counted from bookings, refunds and trips at the time of the call; the e2e checks hand-worked totals to the paisa (7 and 30 days, per operator, per route, refunds, occupancy) | dashboard_admin_manage.service.ts | dashboard-reports.e2e-spec.ts |
| F5 | Done when: all 38 admin pages pass the click-through against the real backend | 494 | partly: see S1 to S4 (placeholders left) and T9 (no browser click-through of all 38 pages was possible here) | | |
| T1 | Checklist Admin Dashboard: list loads; each card opens its records; Today, 7 days, 30 days, Export; view-only refused | 505 | done and tested (server refuses roles without bookings.read; roles without it see a plain note and no call) | | e2e; insights_test.dart; banners_test.dart (no call without the key) |
| T2 | Checklist Admin Reports: filters (Search); 7, 30, 90 days, Export CSV, Excel (CSV), Export these rows, View; view-only refused | 506 | done and tested ("Excel (CSV)" downloads the same CSV, as the plan's label says) | | e2e; insights_test.dart |
| T3 | Checklist Client portal Dashboard | 507 | not done here: belongs to Phase 8 (client portal) | | |
| T4 | Checklist Admin Announcements | 508 | done in Phase 7A (merged) | | 7A tests |
| T5 | Checklist Admin Popular routes: list loads; Add, Export CSV, View, Delete; view-only refused | 509 | done and tested | | e2e; insights_test.dart |
| T6 | Checklist Website Home: Search; Banners / offers / popular routes | 510 | done and tested in Phase 10 (PR #2); the home now follows the admin order | | website Playwright |
| T7 | Checklist Admin Staff and roles: filters; Export CSV, Send invitation, Save, Deactivate, View, Activate, Add role | 511 | done and tested (staff list was merged earlier; Add role is on the matrix tab) | | staff_test.dart; staff-admin e2e |
| T8 | Checklist Client portal Staff and roles | 512 | not done here: Phase 8 | | |
| T9 | "The screen looks the same as the demo page" | 505-512 | not done: no side-by-side browser comparison in this session | | |
| C1 | Access D.1 Dashboard: Super Admin / Admin full, Support View, Accounts View | 1009-ish (Appendix C) | done and tested: the endpoint needs bookings.read; Accounts now has bookings.read (plan: Bookings View) | system-roles.ts | e2e "Support and Accounts may look" |
| C2 | Access D.32 Reports: Admin full, Support None, Accounts View | Appendix C | done and tested: reports.read; Accounts gets reports.read | system-roles.ts | e2e "Accounts may read reports; Support ... may not" |
| C3 | Access D.28 Popular routes: Admin full, Support None, Accounts None | Appendix C | done and tested: content.read / content.manage (the page sits in the help-content group of the access matrix) | | e2e "Support and operators are refused" |
| S1 | No mock remains: Settings tabs Company, Booking rules, Security (D.34) still say "Not connected yet" | 2461-2480 | not done: no backend exists for them; Booking rules would change the seat-hold time, seat limit and sales cut-off that Phase 3 hard-codes (SEAT_HOLD_SECONDS 600, MAX_SEATS_PER_HOLD 6), which needs an owner decision on who may change them and a Phase 3 regression run | | |
| S2 | No mock remains: Banners, Analytics tab (impressions and clicks) | D.25 | not done: impressions and clicks are not recorded by the customer app or the website; needs app-side events first | | banners_test.dart still expects the placeholder |
| S3 | No mock remains: two Offers page sections say "Not connected yet - built in Phase 3" | D.26 | not done: not reviewed in this session (Phase 3 area) | admin_offers_page.dart | |
| S4 | No mock remains: driver rules and driver reports pages | D.5, D.6 | done on the Phase 9 branch (PR #1); this branch still has main's placeholders until both are merged | | |
| S5 | Dashboard, Reports and Popular routes pages were fake (fixed numbers like "1,428 bookings", "Rs 14.2 L") | D.1, D.32, D.28 | done and tested: all replaced by server data | | insights_test.dart asserts the old fixed numbers are gone |
| P1 | Reports "Operators" column Rating | 2329 | not done: there is no rating or review data in the system | | |
| P2 | Popular routes column "Searches (30 d)" | 2190 | not done: searches are not logged; the column answers null and the page says so | | |

## 2. Every row of D.1, D.28, D.32 and D.35 (generated)

| # | item | plan line | endpoint | status | built in | e2e test |
|---|---|---|---|---|---|---|
| 1 | D.1 Dashboard (`dashboard`): Menu group / Overview | 1047 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 2 | D.1 Dashboard (`dashboard`): Feature / phase / Dashboards and reports / Phase 7 | 1048 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 3 | D.1 Dashboard (`dashboard`): API base / `/admin/dashboard` | 1049 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 4 | D.1 Dashboard (`dashboard`): Files / `dashboard_admin_manage_screen.dart`, `dashboard_admin_manage.ts`, `dashboard_admin_manage.service.ts` | 1050 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 5 | D.1 Dashboard (`dashboard`): Starting access / Super Admin: Edit+Delete; Admin: Edit+Delete; Support: View; Accounts: View | 1051 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 6 | D.1 Dashboard (`dashboard`): On the screen / Contents | 1053 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 7 | D.1 Dashboard (`dashboard`): Sections of the page / Needs your attention / Bookings over time (chart, today / 7 days / 30 days) / Booking s | 1055 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 8 | D.1 Dashboard (`dashboard`): Number cards (each opens the records behind it) / Bookings / Gross sales / ommission earned / Active operators | 1056 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 9 | D.1 Dashboard (`dashboard`): Page / Today | 1060 | GET /admin/dashboard | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 10 | D.1 Dashboard (`dashboard`): Page / 7 days | 1061 | GET /admin/dashboard | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 11 | D.1 Dashboard (`dashboard`): Page / 30 days | 1062 | GET /admin/dashboard | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 12 | D.1 Dashboard (`dashboard`): Page / Export | 1063 | GET /admin/dashboard/export | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 13 | D.28 Popular routes (`popular`: Menu group / Marketing | 2185 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 14 | D.28 Popular routes (`popular`: Feature / phase / Announcements and popular routes / Phase 7 | 2186 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 15 | D.28 Popular routes (`popular`: API base / `/admin/popular-routes` | 2187 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 16 | D.28 Popular routes (`popular`: Files / `announce_admin_manage_screen.dart`, `announce_admin_manage.ts`, `announce_admin_manage.service.ts` | 2188 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 17 | D.28 Popular routes (`popular`: Starting access / Super Admin: Edit+Delete; Admin: Edit+Delete; Support: None; Accounts: None | 2189 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 18 | D.28 Popular routes (`popular`: On the screen / Contents | 2191 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 19 | D.28 Popular routes (`popular`: Table columns / Order ▲ / Route / Searches (30 d) / Bookings (30 d) / Shown / Actions | 2193 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 20 | D.28 Popular routes (`popular`: Page / Add route | 2197 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 21 | D.28 Popular routes (`popular`: Page > dialog / Add | 2198 | POST /admin/popular-routes | done and tested | backend/src/modules/popular-routes/popular_routes_admin_manage.ts | popular-routes-admin.e2e-spec.ts |
| 22 | D.28 Popular routes (`popular`: Page / Export CSV | 2199 | GET /admin/popular-routes/export | done and tested | backend/src/modules/popular-routes/popular_routes_admin_manage.ts | popular-routes-admin.e2e-spec.ts |
| 23 | D.28 Popular routes (`popular`: Page / Table | 2200 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 24 | D.28 Popular routes (`popular`: Page / List | 2201 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 25 | D.28 Popular routes (`popular`: Page / (icon) | 2202 | PATCH /admin/popular-routes/order | done and tested | backend/src/modules/popular-routes/popular_routes_admin_manage.ts | popular-routes-admin.e2e-spec.ts |
| 26 | D.28 Popular routes (`popular`: Page / (icon) | 2203 | PATCH /admin/popular-routes/:id/active | done and tested | backend/src/modules/popular-routes/popular_routes_admin_manage.ts | popular-routes-admin.e2e-spec.ts |
| 27 | D.28 Popular routes (`popular`: Page / View | 2204 | GET /admin/popular-routes/:id | done and tested | backend/src/modules/popular-routes/popular_routes_admin_manage.ts | popular-routes-admin.e2e-spec.ts |
| 28 | D.28 Popular routes (`popular`: Page > dialog / Edit | 2205 | GET /admin/popular-routes/:id | done and tested | backend/src/modules/popular-routes/popular_routes_admin_manage.ts | popular-routes-admin.e2e-spec.ts |
| 29 | D.28 Popular routes (`popular`: Page > dialog / Delete | 2206 | DELETE /admin/popular-routes/:id | done and tested | backend/src/modules/popular-routes/popular_routes_admin_manage.ts | popular-routes-admin.e2e-spec.ts |
| 30 | D.28 Popular routes (`popular`: Page > dialog / Delete | 2206 | POST /admin/popular-routes/:id/restore | done and tested | backend/src/modules/popular-routes/popular_routes_admin_manage.ts | popular-routes-admin.e2e-spec.ts |
| 31 | D.32 Reports (`reports`): Menu group / Insights | 2317 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 32 | D.32 Reports (`reports`): Feature / phase / Dashboards and reports / Phase 7 | 2318 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 33 | D.32 Reports (`reports`): API base / `/admin/reports` | 2319 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 34 | D.32 Reports (`reports`): Files / `dashboard_admin_manage_screen.dart`, `dashboard_admin_manage.ts`, `dashboard_admin_manage.service.ts` | 2320 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 35 | D.32 Reports (`reports`): Starting access / Super Admin: Edit+Delete; Admin: Edit+Delete; Support: None; Accounts: View | 2321 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 36 | D.32 Reports (`reports`): On the screen / Contents | 2323 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 37 | D.32 Reports (`reports`): Sections of the page / Reports (Sales, Operators, Routes) / Gross sales by day chart / rows that open their de | 2325 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 38 | D.32 Reports (`reports`): Tabs / Sales / Operators / Routes / Cancellations / Refunds / Occupancy / Commission | 2326 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 39 | D.32 Reports (`reports`): Filters / Search | 2327 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 40 | D.32 Reports (`reports`): Table columns / Day / Bookings / Gross sales / Commission | 2328 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 41 | D.32 Reports (`reports`): Tab "Sales" / filters: Search. columns: PNR, Passenger, Route, Operator, Amount, Commission, Status. columns:  | 2329 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 42 | D.32 Reports (`reports`): Tab "Operators" / filters: Search. columns: Operator, Bookings, Sales, Cancelled, Rating | 2330 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 43 | D.32 Reports (`reports`): Tab "Routes" / filters: Search. columns: Route, Bookings, Sales, Occupancy | 2331 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 44 | D.32 Reports (`reports`): Tab "Cancellations" / filters: Search. columns: PNR, Route, Operator, Amount, Booked | 2332 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 45 | D.32 Reports (`reports`): Tab "Refunds" / filters: Search. columns: Refund, PNR, Amount, Paid by, Status, Actions | 2333 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 46 | D.32 Reports (`reports`): Tab "Occupancy" / filters: Search. columns: Trip, Route, Operator, Occupancy | 2334 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 47 | D.32 Reports (`reports`): Tab "Commission" / filters: Search. columns: Operator, Bookings, Commission earned | 2335 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 48 | D.32 Reports (`reports`): Page / 7 days | 2339 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 49 | D.32 Reports (`reports`): Page / 30 days | 2340 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 50 | D.32 Reports (`reports`): Page / 90 days | 2341 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 51 | D.32 Reports (`reports`): Page / Print | 2342 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 52 | D.32 Reports (`reports`): Page / Row (open the record) | 2343 | GET /admin/reports/:type/rows | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 53 | D.32 Reports (`reports`): Page / Export CSV | 2344 | GET /admin/reports/export | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 54 | D.32 Reports (`reports`): Page / Excel (CSV) | 2345 | GET /admin/reports/export | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 55 | D.32 Reports (`reports`): Page / Table | 2346 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 56 | D.32 Reports (`reports`): Page / List | 2347 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 57 | D.32 Reports (`reports`): Tab: Sales / 7 days | 2348 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 58 | D.32 Reports (`reports`): Tab: Sales / 30 days | 2349 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 59 | D.32 Reports (`reports`): Tab: Sales / 90 days | 2350 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 60 | D.32 Reports (`reports`): Tab: Sales / Print | 2351 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 61 | D.32 Reports (`reports`): Tab: Sales / Row (open the record) | 2352 | GET /admin/reports/:type/rows | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 62 | D.32 Reports (`reports`): Tab: Sales / Export these rows | 2353 | GET /admin/reports/:type/export | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 63 | D.32 Reports (`reports`): Tab: Sales / Close details | 2354 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 64 | D.32 Reports (`reports`): Tab: Sales / Export CSV | 2355 | GET /admin/reports/export | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 65 | D.32 Reports (`reports`): Tab: Sales / Excel (CSV) | 2356 | GET /admin/reports/export | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 66 | D.32 Reports (`reports`): Tab: Sales / Table | 2357 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 67 | D.32 Reports (`reports`): Tab: Sales / List | 2358 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 68 | D.32 Reports (`reports`): Tab: Operators / 7 days | 2359 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 69 | D.32 Reports (`reports`): Tab: Operators / 30 days | 2360 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 70 | D.32 Reports (`reports`): Tab: Operators / 90 days | 2361 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 71 | D.32 Reports (`reports`): Tab: Operators / Print | 2362 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 72 | D.32 Reports (`reports`): Tab: Operators / Row (open the record) | 2363 | GET /admin/reports/:type/rows | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 73 | D.32 Reports (`reports`): Tab: Operators / Export CSV | 2364 | GET /admin/reports/export | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 74 | D.32 Reports (`reports`): Tab: Operators / Excel (CSV) | 2365 | GET /admin/reports/export | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 75 | D.32 Reports (`reports`): Tab: Operators / Table | 2366 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 76 | D.32 Reports (`reports`): Tab: Operators / List | 2367 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 77 | D.32 Reports (`reports`): Tab: Routes / 7 days | 2368 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 78 | D.32 Reports (`reports`): Tab: Routes / 30 days | 2369 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 79 | D.32 Reports (`reports`): Tab: Routes / 90 days | 2370 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 80 | D.32 Reports (`reports`): Tab: Routes / Print | 2371 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 81 | D.32 Reports (`reports`): Tab: Routes / Row (open the record) | 2372 | GET /admin/reports/:type/rows | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 82 | D.32 Reports (`reports`): Tab: Routes / Export CSV | 2373 | GET /admin/reports/export | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 83 | D.32 Reports (`reports`): Tab: Routes / Excel (CSV) | 2374 | GET /admin/reports/export | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 84 | D.32 Reports (`reports`): Tab: Routes / Table | 2375 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 85 | D.32 Reports (`reports`): Tab: Routes / List | 2376 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 86 | D.32 Reports (`reports`): Tab: Cancellations / 7 days | 2377 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 87 | D.32 Reports (`reports`): Tab: Cancellations / 30 days | 2378 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 88 | D.32 Reports (`reports`): Tab: Cancellations / 90 days | 2379 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 89 | D.32 Reports (`reports`): Tab: Cancellations / Print | 2380 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 90 | D.32 Reports (`reports`): Tab: Cancellations / Row (open the record) | 2381 | GET /admin/reports/:type/rows | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 91 | D.32 Reports (`reports`): Tab: Cancellations / Export CSV | 2382 | GET /admin/reports/export | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 92 | D.32 Reports (`reports`): Tab: Cancellations / Excel (CSV) | 2383 | GET /admin/reports/export | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 93 | D.32 Reports (`reports`): Tab: Cancellations / Table | 2384 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 94 | D.32 Reports (`reports`): Tab: Cancellations / List | 2385 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 95 | D.32 Reports (`reports`): Tab: Refunds / 7 days | 2386 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 96 | D.32 Reports (`reports`): Tab: Refunds / 30 days | 2387 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 97 | D.32 Reports (`reports`): Tab: Refunds / 90 days | 2388 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 98 | D.32 Reports (`reports`): Tab: Refunds / Print | 2389 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 99 | D.32 Reports (`reports`): Tab: Refunds / Row (open the record) | 2390 | GET /admin/reports/:type/rows | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 100 | D.32 Reports (`reports`): Tab: Refunds / Export CSV | 2391 | GET /admin/reports/export | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 101 | D.32 Reports (`reports`): Tab: Refunds / Excel (CSV) | 2392 | GET /admin/reports/export | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 102 | D.32 Reports (`reports`): Tab: Refunds / Table | 2393 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 103 | D.32 Reports (`reports`): Tab: Refunds / List | 2394 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 104 | D.32 Reports (`reports`): Tab: Refunds / View | 2395 | GET /admin/reports/:id | not done: master plan difference: the Refunds tab opens the bookings behind a refund in the inline panel (GET /admin/reports/refunds/rows?key=PNR); refunds are viewed and edited on the Refunds page (Phase 4). The tool matched this row to /admin/reports/:type by shape only | | |
| 105 | D.32 Reports (`reports`): Tab: Refunds > dialog / Edit | 2396 | GET /admin/reports/:id | not done: master plan difference: the Refunds tab opens the bookings behind a refund in the inline panel (GET /admin/reports/refunds/rows?key=PNR); refunds are viewed and edited on the Refunds page (Phase 4). The tool matched this row to /admin/reports/:type by shape only | | |
| 106 | D.32 Reports (`reports`): Tab: Occupancy / 7 days | 2397 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 107 | D.32 Reports (`reports`): Tab: Occupancy / 30 days | 2398 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 108 | D.32 Reports (`reports`): Tab: Occupancy / 90 days | 2399 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 109 | D.32 Reports (`reports`): Tab: Occupancy / Print | 2400 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 110 | D.32 Reports (`reports`): Tab: Occupancy / TRP-300193% | 2401 | GET /admin/reports/:type/rows | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 111 | D.32 Reports (`reports`): Tab: Occupancy / TRP-300589% | 2402 | GET /admin/reports/:type/rows | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 112 | D.32 Reports (`reports`): Tab: Occupancy / TRP-302289% | 2403 | GET /admin/reports/:type/rows | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 113 | D.32 Reports (`reports`): Tab: Occupancy / TRP-300874% | 2404 | GET /admin/reports/:type/rows | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 114 | D.32 Reports (`reports`): Tab: Occupancy / TRP-304270% | 2405 | GET /admin/reports/:type/rows | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 115 | D.32 Reports (`reports`): Tab: Occupancy / TRP-302068% | 2406 | GET /admin/reports/:type/rows | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 116 | D.32 Reports (`reports`): Tab: Occupancy / TRP-300264% | 2407 | GET /admin/reports/:type/rows | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 117 | D.32 Reports (`reports`): Tab: Occupancy / TRP-300664% | 2408 | GET /admin/reports/:type/rows | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 118 | D.32 Reports (`reports`): Tab: Occupancy / Export CSV | 2409 | GET /admin/reports/export | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 119 | D.32 Reports (`reports`): Tab: Occupancy / Excel (CSV) | 2410 | GET /admin/reports/export | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 120 | D.32 Reports (`reports`): Tab: Occupancy / Table | 2411 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 121 | D.32 Reports (`reports`): Tab: Occupancy / List | 2412 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 122 | D.32 Reports (`reports`): Tab: Commission / 7 days | 2413 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 123 | D.32 Reports (`reports`): Tab: Commission / 30 days | 2414 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 124 | D.32 Reports (`reports`): Tab: Commission / 90 days | 2415 | GET /admin/reports/:type | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 125 | D.32 Reports (`reports`): Tab: Commission / Print | 2416 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 126 | D.32 Reports (`reports`): Tab: Commission / Row (open the record) | 2417 | GET /admin/reports/:type/rows | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 127 | D.32 Reports (`reports`): Tab: Commission / Export CSV | 2418 | GET /admin/reports/export | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 128 | D.32 Reports (`reports`): Tab: Commission / Excel (CSV) | 2419 | GET /admin/reports/export | done and tested | backend/src/modules/reports/dashboard_admin_manage.ts | dashboard-reports.e2e-spec.ts |
| 129 | D.32 Reports (`reports`): Tab: Commission / Table | 2420 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 130 | D.32 Reports (`reports`): Tab: Commission / List | 2421 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 131 | D.35 Staff and roles (`staff`): Menu group / System | 2489 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 132 | D.35 Staff and roles (`staff`): Feature / phase / Staff, roles and access matrix / Phase 7 | 2490 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 133 | D.35 Staff and roles (`staff`): API base / `/admin/staff` | 2491 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 134 | D.35 Staff and roles (`staff`): Files / `staff_admin_manage_screen.dart`, `staff_admin_manage.ts`, `staff_admin_manage.service.ts` | 2492 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 135 | D.35 Staff and roles (`staff`): Starting access / Super Admin: Edit+Delete; Admin: None; Support: None; Accounts: None | 2493 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 136 | D.35 Staff and roles (`staff`): On the screen / Contents | 2495 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 137 | D.35 Staff and roles (`staff`): Tabs / Staff / Permission matrix / Sessions | 2497 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 138 | D.35 Staff and roles (`staff`): Filters / Search / Role [All / Super Admin / Admin / Support / Accounts] / Status [All / Active / Invited / De | 2498 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 139 | D.35 Staff and roles (`staff`): Table columns / Person / Role / Two-step / Status / Overrides / Last seen / Actions | 2499 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 140 | D.35 Staff and roles (`staff`): Tab "Staff" / filters: Search, Role [All / Super Admin / Admin / Support / Accounts], Status [All / Active / I | 2500 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 141 | D.35 Staff and roles (`staff`): Tab "Permission matrix" / filters: Set every area for Admin [Set all to... / None / View / Edit / Edit + Delet | 2501 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 142 | D.35 Staff and roles (`staff`): Tab "Sessions" / columns: Person, Device, IP address, Signed in | 2502 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 143 | D.35 Staff and roles (`staff`): Page / Export CSV | 2506 | GET /admin/staff/export | done and tested | backend/src/modules/rbac/staff_admin_manage.ts | staff-admin.e2e-spec.ts |
| 144 | D.35 Staff and roles (`staff`): Page / Add staff | 2507 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 145 | D.35 Staff and roles (`staff`): Page > dialog / Send invitation | 2508 | POST /admin/staff | done and tested | backend/src/modules/rbac/staff_admin_manage.ts | staff-admin.e2e-spec.ts |
| 146 | D.35 Staff and roles (`staff`): Page > dialog / Send invitation | 2508 | PATCH /admin/staff/:id | done and tested | backend/src/modules/rbac/staff_admin_manage.ts | staff-admin.e2e-spec.ts |
| 147 | D.35 Staff and roles (`staff`): Page / Table | 2509 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 148 | D.35 Staff and roles (`staff`): Page / List | 2510 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 149 | D.35 Staff and roles (`staff`): Page / Edit | 2511 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 150 | D.35 Staff and roles (`staff`): Page > dialog / Save | 2512 | POST /admin/staff | done and tested | backend/src/modules/rbac/staff_admin_manage.ts | staff-admin.e2e-spec.ts |
| 151 | D.35 Staff and roles (`staff`): Page > dialog / Save | 2512 | PATCH /admin/staff/:id | done and tested | backend/src/modules/rbac/staff_admin_manage.ts | staff-admin.e2e-spec.ts |
| 152 | D.35 Staff and roles (`staff`): Page / Deactivate | 2513 | POST /admin/staff/:id/deactivate | done and tested | backend/src/modules/rbac/staff_admin_manage.ts | staff-admin.e2e-spec.ts |
| 153 | D.35 Staff and roles (`staff`): Page / View | 2514 | GET /admin/staff/:id | done and tested | backend/src/modules/rbac/staff_admin_manage.ts | staff-admin.e2e-spec.ts |
| 154 | D.35 Staff and roles (`staff`): Page / Activate | 2515 | POST /admin/staff/:id/activate | done and tested | backend/src/modules/rbac/staff_admin_manage.ts | staff-admin.e2e-spec.ts |
| 155 | D.35 Staff and roles (`staff`): Tab: Staff / Export CSV | 2516 | GET /admin/staff/export | done and tested | backend/src/modules/rbac/staff_admin_manage.ts | staff-admin.e2e-spec.ts |
| 156 | D.35 Staff and roles (`staff`): Tab: Staff / Add staff | 2517 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 157 | D.35 Staff and roles (`staff`): Tab: Staff > dialog / Send invitation | 2518 | POST /admin/staff | done and tested | backend/src/modules/rbac/staff_admin_manage.ts | staff-admin.e2e-spec.ts |
| 158 | D.35 Staff and roles (`staff`): Tab: Staff > dialog / Send invitation | 2518 | PATCH /admin/staff/:id | done and tested | backend/src/modules/rbac/staff_admin_manage.ts | staff-admin.e2e-spec.ts |
| 159 | D.35 Staff and roles (`staff`): Tab: Staff / Table | 2519 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 160 | D.35 Staff and roles (`staff`): Tab: Staff / List | 2520 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 161 | D.35 Staff and roles (`staff`): Tab: Staff / Edit | 2521 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 162 | D.35 Staff and roles (`staff`): Tab: Staff > dialog / Save | 2522 | POST /admin/staff | done and tested | backend/src/modules/rbac/staff_admin_manage.ts | staff-admin.e2e-spec.ts |
| 163 | D.35 Staff and roles (`staff`): Tab: Staff > dialog / Save | 2522 | PATCH /admin/staff/:id | done and tested | backend/src/modules/rbac/staff_admin_manage.ts | staff-admin.e2e-spec.ts |
| 164 | D.35 Staff and roles (`staff`): Tab: Staff / Deactivate | 2523 | POST /admin/staff/:id/deactivate | done and tested | backend/src/modules/rbac/staff_admin_manage.ts | staff-admin.e2e-spec.ts |
| 165 | D.35 Staff and roles (`staff`): Tab: Staff / View | 2524 | GET /admin/staff/:id | done and tested | backend/src/modules/rbac/staff_admin_manage.ts | staff-admin.e2e-spec.ts |
| 166 | D.35 Staff and roles (`staff`): Tab: Permission matrix / Add role | 2525 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 167 | D.35 Staff and roles (`staff`): Tab: Permission matrix > dialog / Add role | 2526 | POST /access-matrix/roles | done and tested | backend/src/modules/rbac/access_matrix_admin_manage.ts | payout-cfg-admin.e2e-spec.ts |
| 168 | D.35 Staff and roles (`staff`): Tab: Sessions / Table | 2527 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 169 | D.35 Staff and roles (`staff`): Tab: Sessions / List | 2528 | - | partly (widget-tested with a fake server; not compared with the demo in a browser) |  | |
| 170 | D.35 Staff and roles (`staff`): Tab: Sessions / Sign out | 2529 | DELETE /me/sessions/:sessionId | done and tested | backend/src/modules/sessions/controllers/my-sessions.controller.ts | tokens-sessions.e2e-spec.ts |



## 3. Counts

Section 2 (170 generated rows): 85 endpoint rows done and tested (route exists and an e2e spec calls it), 83 screen rows partly (on the screen, widget-tested with a fake server, not compared with the demo), 2 not done (the refund "View / Edit" rows, a master plan difference).
Section 1 (24 hand rows): 14 done and tested (2 of them, T4 and T6, by Phase 7A and Phase 10), 1 partly (F5), 9 not done (T3 and T8 belong to Phase 8; T9 demo comparison; S1, S2, S3 placeholders left; S4 waits for PR #1; P1 no ratings exist; P2 searches are not logged).

**Totals: 194 items: 99 done and tested, 0 built not tested, 84 partly, 11 not done.** Every not-done item has its reason above.

## 4. What was built and tested (for Part 9 of the master plan)

Phase 7B (branch `claude/phase7b-admin-dashboard-reports`, on top of the Phase 10 website branch): the admin Dashboard, Reports and Popular routes pages were fixed demo numbers and are now live. New backend module `reports` (GET /admin/dashboard, /admin/dashboard/export, /admin/reports/:type, /rows, /export, /admin/reports/export) counts sales, commission, refunds, cancellations, occupancy, routes and operators from the real collections in India days; the e2e proves hand-worked totals to the paisa. Popular routes got the admin API (list with bookings of 30 days, candidates, add, order, show/hide, delete with undo, export; audited) and the website follows that order. Staff and roles: the Permission matrix tab edits the existing /access-matrix API and a new Sessions tab lists every signed-in staff device with Sign out. Accounts gets bookings.read and reports.read (Appendix C). Left: Settings Company / Booking rules / Security, Banners analytics, two Offers sections.
