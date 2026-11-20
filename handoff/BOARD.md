# Abra Travels: phase board

Every phase session keeps its own row current. Read every row when you start and at every hand-over.
Status words: NOT STARTED, WAITING, BUILDING, READY FOR TEST, FIXING, PASSED, MERGED.
Nothing goes into main without Claude's tests passing and the owner's yes.

Last full update: 19 November 2026 (Claude cloud session finishing the remaining phases; rows 6 and 9 checked against origin).

| Phase | Built by | Branch / folder | Status | Waiting for |
|---|---|---|---|---|
| 0 Foundation | Claude | main | MERGED | - (the 27-step checklist was never run on Atlas) |
| 1 Catalogue, operators, KYC | Claude | main | MERGED | - |
| 2 Supply and commercial terms | Claude | main | MERGED | - |
| 3 Booking journey: open items | Claude | phase3-4-claude / D:/New_project/abra-wt-phase34 | MERGED | Merged into local main 6 Nov 2026 (613bb5f, fast-forward, not pushed). Owner: Razorpay test keys |
| 4 After booking: cancellation, partial cancellation, refund worker, seat back on sale | Claude | phase3-4-claude / D:/New_project/abra-wt-phase34 | MERGED | Merged into local main 6 Nov 2026 (613bb5f, not pushed). Phases 5 and 7A must merge main in |
| 5 Safety, driver GPS, live tracking | Antigravity (Claude tests) | phase5-safety / D:/New_project/abra-wt-phase5 | MERGED | Claude PASSED round 5 (d265a8c); merged into local main 6 Nov 2026, not pushed. Whole backend e2e still to run once on main |
| 6 Money out: settlements and payouts | Claude (builder session) | main (fast-forwarded through 3d617f0 on 10 Nov 2026) | MERGED | Already in main: no PR needed. Re-checked on main 0c3d061 on 18 Nov 2026: tsc 0, unit 103 suites / 1023 tests, settlements e2e 44/44 (settlements 33 + payout-cfg 11) on fresh mongod 7.0. Owner: accountant sign-off of the GST statement and rule C24 (still unconfirmed), Razorpay Route |
| 7 Rest of admin: announcements, popular routes, global search | Antigravity (Claude tests) | phase7a-admin / D:/New_project/abra-wt-phase7a | MERGED | Claude PASSED round 4 (95ab0a6); merged into local main 6 Nov 2026 (not pushed). Popular routes waits for the website merge. Whole backend e2e on main still to run |
| 7 Rest of admin: dashboard and reports | Claude (cloud) | claude/phase7b-admin-dashboard-reports (from claude/phase10-public-website) | PASSED | 19 Nov 2026 (handoff/phase7b/REPORT.md): Dashboard, Reports, Popular routes admin, Permission matrix and Sessions tabs live; every number counted from real collections. tsc 0, unit 104/1027, e2e 14 suites / 154 (new: dashboard-reports 11 with hand-worked totals, popular-routes-admin 5, staff-sessions 3), admin_app 300 pass + the same 12 known failures, 16 issues as main. Coverage 194: 99 done and tested, 84 partly, 11 not done. Left: Settings Company/Booking rules/Security, Banners analytics, 2 Offers sections. Merge PR #2 first |
| 8 Rest of client portal | Claude (cloud) | claude/phase8-client-portal (from claude/phase7b-admin-dashboard-reports, with claude/phase9-driver-app merged in) | PASSED | 20 Nov 2026 (handoff/phase8/REPORT.md): operator dashboard and commission live, trip manifest real (was always empty) with PDF, portal role fix, bookings export, Undo, offer request view/export; no placeholder or mock left. tsc 0, unit 110/1105, e2e 32 suites / 428, client_portal 90, admin_app 308 + 12 known, driver_app 26, shared_permissions 16. Coverage 418: 135 done and tested, 266 partly, 15 not done. Owner: operator booking cancellation, per-operator roles. Merge PRs #1, #2, #3 first |
| 10 Public website | earlier Claude session; reviewed and fixed by Claude (cloud) | claude/phase10-public-website (from public-website 4444ceb + main 0c3d061) | PASSED | 19 Nov 2026 (handoff/phase10-website/REPORT.md): invented data removed everywhere (website and backend), popular routes counted live, Track with PNR and phone, real shared journey, enquiries land in admin, India time. tsc 0, unit 103/1023 (only main's known flaky queue test, intermittently), e2e 18 suites / 255, website vitest 41, Playwright 16 against a live backend, admin_app same 12 known failures and 16 issues as main. Coverage 66 items: 61 done and tested. Owner: publish policy pages and contact details, REVALIDATE_SECRET, map provider, deploy. Not merged: waits for the owner's yes |
| 9 Driver app in full: checklists, reports | Antigravity WIP, built in the cloud by Claude, verified by Claude | claude/phase9-driver-app (from phase9-cloud 1e595ec + main 0c3d061; 108 permission keys) | PASSED | Round 5 (19 Nov 2026, handoff/phase9/REPORT.md): PATCH /driver/reports/:id bug fixed, e2e for every Phase 9 endpoint and event. tsc 0, unit 109 suites / 1101 tests, Phase 9 e2e 53/53 + Phase 5 14/14 x3 on fresh mongod 7.0, driver_app 26, client_portal 88, admin_app same 12 known failures and 16 issues as main. Coverage 258 items: 115 done and tested, 108 partly, 35 not done. Owner: demo comparison in a browser, Table/List switch decision, Meta credentials. Not merged: waits for the owner's yes |
| 10 Partner app and partner API | not assigned yet | - | NOT STARTED | - |
| 11 Languages, hardening, launch | not assigned yet | - | WAITING | All phases |




