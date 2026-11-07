# Abra Travels, Phase 7 part A: announcements and global search
# You build. Claude tests. Other phases run at the same time, so you stay in sync with them.

This is the owner's go-ahead for Phase 7 part A. Follow the project rules you were given ("Abra Travels: how to work on this project"). Do all of it without stopping to ask about anything that is plainly part of it. If something blocks you, write it in the mailbox and carry on with the rest.

Another Antigravity conversation is building Phase 5 at the same time in D:/New_project/abra-wt-phase5. Never touch that folder or its branch.

## 0. Where you work
- Create your copy: in D:/New_project/abra-travels run
  git worktree add D:/New_project/abra-wt-phase7a -b phase7a-admin main
  Work ONLY in D:/New_project/abra-wt-phase7a.
- Your test backend: port 4400, local Docker MongoDB, database abra_phase7a_test (set PORT and MONGODB_URI on the command line). Flutter test ports: admin 5202, customer 5201, client portal 5203, driver 5204. Never use ports 3000, 3005, 4000 to 5004, or 4200 and 5101 to 5104 (Phase 5).
- One backend e2e process at a time. The PC is shared with Phase 5: run one Flutter build at a time and stop the servers you started when you finish a step.

## 1. Read first
- documentation/abra-master-plan.md: Part 3, Part 4 Phase 7, Part 5, Part 9.3, Appendix B (events), Appendix C (access matrix), Appendix D (the admin Announcements page and the global search, every button and endpoint), Appendix J.
- The demo: prototypes/admin_demo_model.html (open prototypes/index.html), the Announcements page and the top-bar search. Also look at where announcements appear in the customer, client and driver demos (notifications and banners). The demo is the design.

## 2. What already exists in main (use it, do not rebuild it)
- Admin Announcements screen: apps/admin_app/lib/features/marketing/admin_announcements_page.dart (212 lines). It looks like the demo but shows fixed sample items ("items: const [ ... ]"). Connect it to the real backend and remove the sample items.
- The access page already exists: admin('announce', 'Announcements', 'notifications') in backend/src/modules/rbac/permissions/access-pages.ts. Use it. Add new permission keys only if needed (append, mirror in packages/shared_permissions, update the parity count test).
- Messages log already has the message type ANNOUNCEMENT (backend/src/modules/messages/messages_admin_manage.service.ts).
- Customer notification settings already treat announcements as a category the customer cannot switch off (backend/src/modules/customers/notification_settings.ts). Keep that rule.
- Event router: backend/src/modules/notifications/event_router_core.ts. Every announcement goes out through it (in-app, push, and WhatsApp or email only if the demo shows it). Never send from an app. SMS stays off.
- Live updates: backend/src/modules/realtime/live_updates_channel*.ts for the bell updating without a reload.
- Each admin list page has a search box that sends 'search' to its own list endpoint. Global search reuses those services; it does not copy their queries.

## 3. What to build
1. announcements (three files: announcements_admin_manage_screen.dart is the existing page connected; backend announcements_admin_manage.ts and announcements_admin_manage.service.ts in a new module backend/src/modules/announcements):
   - Every field, filter (Search, Status), column and button of the demo: Save draft, Send, Export CSV, View, Delete.
   - Audience: customers, operators, drivers (exactly the choices the demo offers). Operators and drivers only of active companies.
   - Statuses: Draft, Scheduled (if the demo has a send time), Sent. A sent announcement cannot be edited, only viewed. Delete is soft delete and only for drafts.
   - Send goes through the event router as one event per announcement; delivery happens in the worker, in batches, so a large audience never blocks the request. Count delivered and failed per channel and show it on View.
   - Each person receives it once (no duplicates on retry). It appears in their notification list in each app and in the messages log with type ANNOUNCEMENT.
   - Permission on every endpoint (announce page: View, Edit, Edit+Delete), audit on save, send and delete with plain labels in AUDIT_ACTION_LABELS, rate limit on Send.
2. global_search (backend global_search_admin_manage.ts and .service.ts in backend/src/modules/reports or a new module; the admin top-bar search in the existing admin shell, as the demo shows it):
   - One box finds bookings (PNR, phone, name), customers (name, phone, email), operators (company name), trips (trip code, route), buses (number), support tickets (number). Use exactly the groups the demo shows.
   - Results are grouped, at most 5 per group with "see all" opening that page's list with the search filled in.
   - Each group is shown only if the person's role can View that page (access matrix). The server checks this; a role without View never gets that group.
   - Phone numbers and emails are masked for roles that only need to see the record (Part 5 privacy rule).
   - Minimum 2 characters, rate limited, fast: use indexes that exist; if a needed index is missing, add it and list it in your report.
Do NOT build: the popular routes page (it waits until the public website branch is merged, because that branch changed the popular-routes backend), the dashboard and reports (they wait for Phases 4, 5 and 6), assistant tools, anything in bookings, payments, refunds, trips, live tracking or safety.

## 4. Sync with the other phases (this part is required)
Shared folder: D:/New_project/handoff/ (BOARD.md, CONTRACTS.md and REQUESTS.md exist; read all three first).
- BOARD.md: change the row "7 Rest of admin: announcements, popular routes, global search" so it says: Built by "Antigravity (Claude tests)", Branch "phase7a-admin / D:/New_project/abra-wt-phase7a", Status BUILDING, and in its text that popular routes waits for the website merge. Keep the row current. Never change another phase's row.
- CONTRACTS.md: add under "Contracts added by phases": the announcement event name and the fields it carries; the global search endpoint and how a new module adds its own group later (one service method each module can register). Only add lines; never change another phase's line.
- REQUESTS.md: if you need something from another phase, write "From 7A -> <phase>: ... | status: OPEN". Answer any request addressed to 7A.
- Phase 5 promised counts for the dashboard (C15). You do not use them now; the dashboard is part B.
- Before every hand-over, run git merge main inside your worktree, fix conflicts (keep both sides in shared lists: permission catalogue, audit labels, admin routes, admin strings), and run all your tests again. Write in REPORT.md which main commit you merged.

## 5. Tests before you hand over
- Backend: tsc --noEmit; unit tests of the new services (audience selection, no duplicates on retry, masking, role filtering of search groups); e2e tests of every new endpoint (allowed role works, forbidden role refused, bad input gives a plain message, audit written), one suite at a time; the permission parity test.
- Flutter: flutter analyze clean for admin_app (and any app whose notification list you touched); widget tests for the announcements page and the search results.
- One real run on your test backend: save a draft, send it to customers, see it arrive in a customer's notification list and in the messages log as ANNOUNCEMENT, sent once only; search a real PNR, a phone number and an operator name and open "see all"; a role without View on bookings gets no bookings group.
- A search that proves the fixed sample items are gone from admin_announcements_page.dart.

## 6. The mailbox with Claude
Folder: D:/New_project/handoff/phase7a/
- STATUS.md (one line): BUILDING | READY FOR TEST round <n> | FIXES READY round <n> (Claude writes) | PASSED round <n> (Claude writes) | BLOCKED: <one sentence>
- REPORT.md (you write): what you built; the commit on phase7a-admin; the main commit you merged; tests with exact numbers (files, passed, failed); what is not done and why; every file changed outside the announcements module, the global search files and the admin app; the contracts and requests you added; any index you added.
- FIXES.md (Claude writes): numbered fixes.
Steps: write BUILDING and update BOARD.md when you start. When section 3 is built and section 5 passes, commit on phase7a-admin, write REPORT.md, write READY FOR TEST round 1, update BOARD.md, and stop. When the owner says "continue", read FIXES.md and REQUESTS.md, fix every item, merge main again, test again, commit, update REPORT.md (say which fixes are done), and write READY FOR TEST round <n+1>. PASSED means you are finished. Never write FIXES READY or PASSED yourself. Never merge into main and never push.

## 7. Final words in chat
When you hand over, tell the owner in 3 short lines: the round, the commit, and "Claude can test now".
