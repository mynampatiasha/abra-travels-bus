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
| 7 Rest of admin: dashboard and reports | not assigned yet | - | WAITING | Phases 4, 5 and 6 merged |
| 8 Rest of client portal | not assigned yet | - | WAITING | Phases 6 and 7 |
| 9 Driver app in full: checklists, reports | Antigravity WIP, built in the cloud by Claude, verified by Claude | claude/phase9-driver-app (from phase9-cloud 1e595ec + main 0c3d061; 108 permission keys) | PASSED | Round 5 (19 Nov 2026, handoff/phase9/REPORT.md): PATCH /driver/reports/:id bug fixed, e2e for every Phase 9 endpoint and event. tsc 0, unit 109 suites / 1101 tests, Phase 9 e2e 53/53 + Phase 5 14/14 x3 on fresh mongod 7.0, driver_app 26, client_portal 88, admin_app same 12 known failures and 16 issues as main. Coverage 258 items: 115 done and tested, 108 partly, 35 not done. Owner: demo comparison in a browser, Table/List switch decision, Meta credentials. Not merged: waits for the owner's yes |
| 10 Public website | earlier Claude session | public-website (commit 4444ceb) | READY FOR TEST | Claude review; owner's yes to merge |
| 10 Partner app and partner API | not assigned yet | - | NOT STARTED | - |
| 11 Languages, hardening, launch | not assigned yet | - | WAITING | All phases |




