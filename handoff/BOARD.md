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
| 7 Rest of admin: dashboard and reports | not assigned yet | - | WAITING | Phases 4, 5 and 6 merged |
| 8 Rest of client portal | not assigned yet | - | WAITING | Phases 6 and 7 |
| 9 Driver app in full: checklists, reports | Antigravity WIP continued in the cloud by Claude (Claude tests) | phase9-cloud (from phase9-driver-app c863bc9; main 3d617f0 merged in, 108 permission keys) | FIXES READY round 3 | Claude tester round 1 (see handoff/phase9/FIXES.md): merge clean, tsc 0, unit 106 suites / 1054 tests pass, Phase 9 e2e 29/29, Phase 5 trip-operations e2e 14/14, driver_app 25 pass, client_portal 88 pass, admin_app same 12 failures and 16 issues as main. Defects: staff can switch off or unlock the locked minimum on the defaults; approve and send back not atomic with audit; checklist re-send overwrites override record. Not run against a live backend Round 2 (fixer): items 1 to 4 of FIXES.md fixed (locked minimum cannot be switched off or unlocked, approve and send back atomic, checklists only in valid trip states with history kept, random ids); item 5 left for the owner. tsc 0, unit 107 suites / 1086 tests, Phase 9 e2e 38/38, Phase 5 e2e 14/14; no Dart changed. Claude tester round 2 (handoff/phase9/FIXES.md, merge 0d77da6 with main 354f8a6): merge clean, items 1 to 4 proven fixed by probes (locked minimum, atomic approve/send back, trip states with history, random ids), item 5 unchanged. tsc 0, unit 109 suites / 1090 tests, Phase 9 e2e 38/38, Phase 5 e2e 14/14, wider sweep 1024 of 1025 (only the known authorization role-list test), Flutter nothing new. Two small new defects: two simultaneous End-of-trip sheets give 2 records; operator PATCH locked:false answers 200 (ignored). Round 3 (fixer, handoff/phase9/REPORT.md): A two simultaneous End-of-trip sheets now one 200 + one 400 (unique index on kind+tripId); B operator PATCH locked:false now 400; C owner decision for automatic checks (no licence date, no bus papers = FAIL with plain messages; location is a question the driver answers); D at launch a driver without licence expiry or bus papers on file cannot start a trip until the operator enters them. main merged (108 permission keys). tsc 0, unit 109 suites / 1098 tests, Phase 9 e2e 45/45, Phase 5 e2e 14/14, driver_app analyze clean, 26 tests. READY FOR TEST round 3 Claude tester round 3 (handoff/phase9/FIXES.md, commit cdc07f8, main 7bf3286 already contained, 108 permission keys): B and C proven fixed; A fixed for two simultaneous End sheets (1x200 + 1x400, one record, database refuses a second row with 11000) but simultaneous first Before-you-start sheets are not reliable (400 try again, rarely a lost earlier sheet) and the app refuses to start on a database holding duplicate END rows. tsc 0, unit 109 suites / 1098 tests, Phase 9 e2e 45/45 (1 failed run in 6), Phase 5 e2e 14/14, wide sweep 1030 of 1032 (1 name artifact, 1 flake), Flutter nothing new. |
| 10 Public website | earlier Claude session | public-website (commit 4444ceb) | READY FOR TEST | Claude review; owner's yes to merge |
| 10 Partner app and partner API | not assigned yet | - | NOT STARTED | - |
| 11 Languages, hardening, launch | not assigned yet | - | WAITING | All phases |




