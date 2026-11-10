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
| 6 Money out: settlements and payouts | Claude (builder session) | phase6-payouts / D:/New_project/abra-travels/.claude/worktrees/phase6-payouts-2bb5a6 (git branch claude/phase6-payouts-2bb5a6, commit a29b29c, not pushed) | READY FOR TEST | Claude tester: read handoff/phase6/REPORT.md. Owner: accountant sign-off of the GST statement and rule C24, Razorpay Route on, Phase 5 merged for the end-to-end with real trips |
| 7 Rest of admin: announcements, popular routes, global search | Antigravity (Claude tests) | phase7a-admin / D:/New_project/abra-wt-phase7a | MERGED | Claude PASSED round 4 (95ab0a6); merged into local main 6 Nov 2026 (not pushed). Popular routes waits for the website merge. Whole backend e2e on main still to run |
| 7 Rest of admin: dashboard and reports | not assigned yet | - | WAITING | Phases 4, 5 and 6 merged |
| 8 Rest of client portal | not assigned yet | - | WAITING | Phases 6 and 7 |
| 9 Driver app in full: checklists, reports | Antigravity WIP continued in the cloud by Claude (Claude tests) | phase9-cloud (from phase9-driver-app c863bc9) | READY FOR TEST | Claude tester: read handoff/phase9/REPORT.md (round 1). Two e2e files fail the same on main (payout-cfg-admin, authorization); redis-outage needs Docker. Not run against a live backend |
| 10 Public website | earlier Claude session | public-website (commit 4444ceb) | READY FOR TEST | Claude review; owner's yes to merge |
| 10 Partner app and partner API | not assigned yet | - | NOT STARTED | - |
| 11 Languages, hardening, launch | not assigned yet | - | WAITING | All phases |




