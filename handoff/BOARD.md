# Abra Travels: phase board

Every phase session keeps its own row current. Read every row when you start and at every hand-over.
Status words: NOT STARTED, WAITING, BUILDING, READY FOR TEST, FIXING, PASSED, MERGED.
Nothing goes into main without Claude's tests passing and the owner's yes.

Last full update: 4 November 2026 (Claude, from the git history of main).

| Phase | Built by | Branch / folder | Status | Waiting for |
|---|---|---|---|---|
| 0 Foundation | Claude | main | MERGED | - (the 27-step checklist was never run on Atlas) |
| 1 Catalogue, operators, KYC | Claude | main | MERGED | - |
| 2 Supply and commercial terms | Claude | main | MERGED | - |
| 3 Booking journey: open items | Claude | phase3-4-claude / D:/New_project/abra-wt-phase34 | MERGED | Merged into local main 6 Nov 2026 (613bb5f, fast-forward, not pushed). Owner: Razorpay test keys |
| 4 After booking: cancellation, partial cancellation, refund worker, seat back on sale | Claude | phase3-4-claude / D:/New_project/abra-wt-phase34 | MERGED | Merged into local main 6 Nov 2026 (613bb5f, not pushed). Phases 5 and 7A must merge main in |
| 5 Safety, driver GPS, live tracking | Antigravity (Claude tests) | phase5-safety / D:/New_project/abra-wt-phase5 | MERGED | Claude PASSED round 5 (d265a8c); merged into local main 6 Nov 2026, not pushed. Whole backend e2e still to run once on main |
| 6 Money out: settlements and payouts | Claude (builder session) | claude/phase6-payouts-2bb5a6 (pushed to origin; main merged in, 102 permission keys) | PASSED | Cloud verification 10 Nov 2026: tsc 0 errors, backend unit 101 suites / 1019 tests pass, settlements e2e 33/33 twice (fresh mongod each), shared_permissions 16/16 (parity 102), client_portal 81 pass, admin_app 289 pass with the same 12 failures and 16 analyze issues as main (nothing new). Owner: accountant sign-off of GST statement and rule C24 (the 'owner said yes' note in REPORT.md is unconfirmed), Razorpay Route, Phase 5 e2e. Not merged: waits for the owner's yes |
| 7 Rest of admin: announcements, popular routes, global search | Antigravity (Claude tests) | phase7a-admin / D:/New_project/abra-wt-phase7a | MERGED | Claude PASSED round 4 (95ab0a6); merged into local main 6 Nov 2026 (not pushed). Popular routes waits for the website merge. Whole backend e2e on main still to run |
| 7 Rest of admin: dashboard and reports | Claude (cloud) | claude/phase7b-admin-dashboard-reports (from claude/phase10-public-website) | PASSED | 19 Nov 2026 (handoff/phase7b/REPORT.md): Dashboard, Reports, Popular routes admin, Permission matrix and Sessions tabs live; every number counted from real collections. tsc 0, unit 104/1027, e2e 14 suites / 154 (new: dashboard-reports 11 with hand-worked totals, popular-routes-admin 5, staff-sessions 3), admin_app 300 pass + the same 12 known failures, 16 issues as main. Coverage 194: 99 done and tested, 84 partly, 11 not done. Left: Settings Company/Booking rules/Security, Banners analytics, 2 Offers sections. Merge PR #2 first |
| 8 Rest of client portal | not assigned yet | - | WAITING | Phases 6 and 7 |
| 9 Driver app in full: checklists, reports | Antigravity (Claude tests) | phase9-driver-app / D:/New_project/abra-wt-phase9 | BUILDING | - |
| 10 Public website | earlier Claude session; reviewed and fixed by Claude (cloud) | claude/phase10-public-website (from public-website 4444ceb + main 0c3d061) | PASSED | 19 Nov 2026 (handoff/phase10-website/REPORT.md): invented data removed everywhere (website and backend), popular routes counted live, Track with PNR and phone, real shared journey, enquiries land in admin, India time. tsc 0, unit 103/1023 (only main's known flaky queue test, intermittently), e2e 18 suites / 255, website vitest 41, Playwright 16 against a live backend, admin_app same 12 known failures and 16 issues as main. Coverage 66 items: 61 done and tested. Owner: publish policy pages and contact details, REVALIDATE_SECRET, map provider, deploy. Not merged: waits for the owner's yes |
| 10 Partner app and partner API | not assigned yet | - | NOT STARTED | - |
| 11 Languages, hardening, launch | not assigned yet | - | WAITING | All phases |




