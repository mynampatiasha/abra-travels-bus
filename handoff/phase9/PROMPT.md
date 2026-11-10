# Abra Travels, Phase 9: driver app in full (rules, checklists and reports)
# You build. Claude tests. Other phases run at the same time, so you stay in sync with them.

This is the owner's go-ahead for all of Phase 9. Follow the project rules you were given ("Abra Travels: how to work on this project"). Do the whole phase without stopping to ask about anything that is plainly part of it. If something blocks you, write it in the mailbox and carry on with the rest.

## 0. Where you work
- Create your copy: in D:/New_project/abra-travels run
  git worktree add D:/New_project/abra-wt-phase9 -b phase9-driver-app main
  (main already contains Phase 3, Phase 4 and Phase 5.) Work ONLY in D:/New_project/abra-wt-phase9. Never edit or build in D:/New_project/abra-travels.
- Your test backend: port 4900, local Docker MongoDB, database abra_phase9_test (set PORT and MONGODB_URI on the command line). Flutter test ports: customer 5901, admin 5902, client portal 5903, driver 5904. Never use ports 3000, 3005, 4000 to 5004, or 5301, 5302.
- One backend e2e process at a time, and before ANY database or e2e test you must take the lock file D:/New_project/handoff/e2e.lock: write ONE line `phase9 <ISO time> <what>`. If the file holds someone else's line, wait; never overwrite or delete another phase's line. Release it (empty the file) the moment your test ends. Run big e2e suites in batches of about 8 files per process (one run of all files runs out of memory).

## 1. Read first
- documentation/abra-master-plan.md: Part 3, Part 4 Phase 9 (the "Driver app in full" section and "Phase 9: your test checklist"), Part 5, Part 9.3, Appendix B (events), Appendices D, E, F, G (every Phase 9 page, button and endpoint), Appendix J. The feature rows are "Driver rules and trip checklists" (driver_rules: 25 new endpoints) and "Driver reports" (driver_reports: 9 new endpoints).
- The demo pages in prototypes/ (open prototypes/index.html): admin Driver rules (drules) and Driver reports (dreports); client portal Driver rules and Driver reports; driver app pre-trip checklist ("Before you start"), end-trip checklist ("End of trip") and the reports tab. The demo is the design.

## 2. What already exists in main (use it, do not rebuild it)
- Phase 5 is merged: trip operations (backend/src/modules/trip-operations), check-in, live-tracking, women-safety, the driver app's real sign-in, trips, check-in, start, end, delay, GPS and SOS.
- The start hook: TripStartHookService.canStartTrip(tripId, driverId) in backend/src/modules/trip-operations/trip_start_hook.service.ts returns { allowed: true } for now. Contract C14 says Phase 9 plugs the pre-trip checklist into it. You change ONLY what is needed inside that hook and its callers' handling of "not allowed" (the reason must reach the driver in plain words); do not rewrite the Phase 5 trip operations.
- Trip statuses and times are owned by Phase 5 (C10). Booking cancellation and refunds belong to Phase 4 (C9). Settlements and payouts belong to Phase 6 (C11). Do not write their fields.
- Empty modules you fill: drivers and the reports module (check what exists; create modules following the same pattern as other modules). Events only through the event router (C5), live updates only through the live-update channel (C6), proofs with ProofFilesService.attach (C7), shared lists append-only (C8).
- Driver app: apps/driver_app/lib/features. Connect your screens to the real backend; no sample data and no "Not connected yet" in what you build.

## 3. What to build
1. driver_rules (checklists): Abra defaults and a locked minimum (admin); each operator edits its own copy and can reset to Abra defaults (client portal); items can be blocking, warning or automatic checks; "Push the minimum to every operator" (admin); export CSV; add, save, remove, add this question; the driver's "Before you start" screen (automatic checks, answer items, Start trip) and "End of trip" screen (End trip). Collections per the plan: ruleDefaults, driverRules, tripChecks.
   A driver cannot start a trip past a blocking check: canStartTrip returns allowed false with a plain reason when a blocking item is unanswered or failed. Warnings do not block but are saved.
2. driver_reports: daily and weekly reports use numbers computed by the system and frozen at send; the driver adds fuel, expenses, incidents, bus problems and notes; the owner (operator, client portal) approves or sends back; admin sees all, filters (Driver or report, Status, Report, Driver), number cards open their records, Export CSV, Tell the operator, Remind the driver. Collection: driverReports.
Every endpoint: permission (new keys appended to the catalogue, mirrored in packages/shared_permissions, parity test updated), audit with plain labels, events through the router, @RequireFeature where the plan says, rate limits where public. View-only roles: buttons hidden and the server refuses.
Do NOT build: cancellation or refunds (Phase 4), payouts and settlements (Phase 6), the dashboard numbers (Phase 7), anything of the public website (Phase 10).

## 4. Sync with the other phases (this part is required)
Shared folder: D:/New_project/handoff/ (BOARD.md, CONTRACTS.md, REQUESTS.md exist; read all three first).
- BOARD.md: keep the Phase 9 row up to date (BUILDING, READY FOR TEST, FIXING, PASSED, MERGED). Change only your own row.
- CONTRACTS.md: only add lines (next free number after the highest C-number there). Never change or delete another phase's line. Write your promises as soon as you start: the checklist result per trip (what Phase 7 dashboard and reports can read), the report states, the events you add, the permission keys.
- REQUESTS.md: lines like "R<n> | From 9 -> 5 | what you need | status: OPEN". Answer requests addressed to Phase 9 the same way.
- Phases 6 (payouts) and 7A (announcements, search) are being built or merged by others; if they land in main while you work, merge main into your branch and keep both sides of shared lists.

Keeping your branch current:
- Before every hand-over, run git merge main inside your worktree, fix any conflicts (keep both sides in shared lists such as the permission catalogue and audit labels), and run all your tests again. Write in REPORT.md which main commit you merged.

## 5. Tests before you hand over
- Backend: tsc --noEmit; unit tests of every new service; e2e tests of every new endpoint (allowed role works, forbidden role refused, bad input gives a plain message, audit written), in batches, under the e2e.lock; the permission parity test; the whole unit suite once.
- Flutter: flutter analyze clean for the apps you touch (driver_app, admin_app, client_portal; mention only new issues, the old ones from main stay); widget tests of every new screen.
- One real run on your test backend: an operator edits its checklist; a driver opens Before you start, a blocking item stops Start trip with the plain reason, answering it lets Start work (Phase 5 flow unchanged); end of trip; the driver sends a daily report; the operator approves or sends it back; the admin sees it with the frozen numbers. The script must exit by itself (process.exit(0)).
- A search that proves driverMockDbProvider and "Not connected yet" are gone from the screens you built.

## 6. The mailbox with Claude
Folder: D:/New_project/handoff/phase9/
- STATUS.md (one line): BUILDING | READY FOR TEST round <n> | FIXES READY round <n> (Claude writes) | PASSED (Claude writes) | BLOCKED: <one sentence>
- REPORT.md (you write): what you built; the commit on phase9-driver-app; the main commit you merged; tests with exact numbers (files, passed, failed); what is not done and why; every file changed outside driver_app, drivers and reports modules; the contracts and requests you added; the test sign-in accounts (from seed or example files) and the ports of each app.
- FIXES.md (Claude writes): numbered fixes.
Steps: write BUILDING and update BOARD.md when you start. When section 3 is built and section 5 passes, commit on phase9-driver-app, write REPORT.md, write READY FOR TEST round 1, update BOARD.md, and stop. When the owner says "continue", read FIXES.md and REQUESTS.md, fix every item, merge main again, test again, commit, update REPORT.md (say which fixes are done), and write READY FOR TEST round <n+1>. PASSED means you are finished. Never write FIXES READY or PASSED yourself. Never merge into main and never push.

## 7. Final words in chat
When you hand over, tell the owner in 3 short lines: the round, the commit, and "Claude can test now".
