# Abra Travels, Phase 5: safety, driver GPS and live tracking
# You build. Claude tests. Other phases run at the same time, so you stay in sync with them.

This is the owner's go-ahead for all of Phase 5. Follow the project rules you were given ("Abra Travels: how to work on this project"). Do the whole phase without stopping to ask about anything that is plainly part of it. If something blocks you, write it in the mailbox and carry on with the rest.

## 0. Where you work
- Create your copy: in D:/New_project/abra-travels run
  git worktree add D:/New_project/abra-wt-phase5 -b phase5-safety main
  Work ONLY in D:/New_project/abra-wt-phase5. Never edit or build in D:/New_project/abra-travels.
- Your test backend: port 4200, local Docker MongoDB, database abra_phase5_test (set PORT and MONGODB_URI on the command line). Flutter test ports: driver 5104, customer 5101, admin 5102, client portal 5103. Never use ports 3000, 3005, 4000 to 5004.
- One backend e2e process at a time.

## 1. Read first
- documentation/abra-master-plan.md: Part 3, Part 4 Phase 5, Part 5, Part 9.3, Appendix B (events), Appendices D, E, F, G (every Phase 5 page, button and endpoint), Appendix J.
- The demo pages in prototypes/ (open prototypes/index.html): driver home, your trip, profile, GPS, SOS; customer live tracking, women safety and SOS, trip sharing; admin live tracking, SOS board, safety settings, incidents and sharing; client portal live buses and safety; website track my bus. The demo is the design.

## 2. What already exists in main (use it, do not rebuild it)
- Trips: backend/src/modules/trips/schemas/trip.schema.ts. TRIP_STATUSES = DRAFT, SCHEDULED, BOARDING, DEPARTED, IN_TRANSIT, ARRIVED, DELAYED, CANCELLED. Each trip has driverId and conductorId.
- Bookings: backend/src/modules/bookings/bookings_customer.service.ts. BOOKING_STATUSES = INITIATED, SEAT_LOCKED, PAYMENT_PENDING, CONFIRMED, FAILED, EXPIRED, PARTIALLY_CANCELLED, CANCELLED, REFUND_PENDING, REFUNDED, COMPLETED.
- Ticket QR: backend/src/modules/tickets/tickets_customer.service.ts. The QR text starts with ABR1 and carries the booking, the PNR and a signature (qrSignature). Check-in MUST verify this signature; a made-up or changed QR is refused.
- Drivers: drivers are users with userType DRIVER, created by the operator in the crew page (backend/src/modules/operator-staff/crew_client_manage*.ts). Sign-in with a verification code is switched off in the driver app; read the driver app's auth_access screen and use the sign-in it has now.
- Event router: backend/src/modules/notifications/event_router_core.ts already has rules for trip, SOS and sharing events, including the SOS WhatsApp message to the customer's emergency contact. Use the event names that are there. Add a rule only if one is missing.
- Live updates: backend/src/modules/realtime/live_updates_channel*.ts (Socket.IO rooms and topics). Use it for GPS, SOS and trip status.
- Proof files: backend/src/modules/files/files_core* (ProofFilesService.attach).
- Empty modules you fill: live-tracking, women-safety, check-in, drivers, trip-operations (each has only a module file).
- Driver app: apps/driver_app/lib/features has driver_core, tracking and sos screens running on driverMockDbProvider with "Not connected yet". Connect them to the real backend and remove the sample data from them.

## 3. What to build
1. driver_core: the driver's assigned trips (only their own: trip.driverId or conductorId), passenger list, QR check-in (signature checked), board, start, end, delay with reason (the customers are told).
   Trip status changes you own: SCHEDULED -> BOARDING -> DEPARTED -> IN_TRANSIT -> ARRIVED, and DELAYED. Save the real time of each change (boardingStartedAt, departedAt, arrivedAt).
2. tracking: GPS from the driver app every few seconds while the trip runs; "last seen" when the position is old; replay of a past trip; live maps for the customer, the admin and the operator by Socket.IO; a public website endpoint by PNR that returns only route, date, status and position (never names or phones; a wrong PNR gets the same answer as a missing one; rate limited).
3. sos: raised by a customer or a driver; admin SOS board (acknowledge, escalate, resolve or false alarm; resolve and false alarm need a proof); timers from the Safety settings page (acknowledge within, escalate after, police number, contacts); the customer's contacts get WhatsApp through the existing sender (SMS stays off); "I am safe"; add and remove contacts.
4. sharing: start sharing, send by WhatsApp or copy; a public family view; the link stops at trip end; admin can revoke.
5. incidents: support logs a complaint with severity, status and proof; admin Incidents and sharing page.
Every endpoint: permission (new keys appended to the catalogue, mirrored in packages/shared_permissions, parity test updated), audit with plain labels, events through the router, @RequireFeature for live_tracking and the safety switch, rate limits on public endpoints.
Do NOT build: cancellation or refunds (Phase 4), payouts (Phase 6), pre-trip and end-trip checklists or driver reports (Phase 9), dashboard numbers (Phase 7).

## 4. Sync with the other phases (this part is required)
Shared folder: D:/New_project/handoff/ (BOARD.md, CONTRACTS.md and REQUESTS.md already exist; read all three first).
- BOARD.md: a table with one row per phase: Phase | Built by | Branch | Status | Waiting for. Keep the Phase 5 row up to date (BUILDING, READY FOR TEST, FIXING, PASSED, MERGED). Read the other rows before you start and at every hand-over.
- CONTRACTS.md: promises between phases. Only add to it. Never change or delete another phase's line. If one must change, write a request (below) and wait for an answer; carry on with the rest meanwhile.
- REQUESTS.md: lines like "From 5 to 4: <what you need> | status: OPEN". Answer requests addressed to Phase 5 the same way (status: DONE or NO, with one sentence).

What Phase 5 depends on:
- Phase 4 (cancellation, being finished by another session): a cancelled booking (CANCELLED, REFUND_PENDING, REFUNDED) and a cancelled passenger inside a PARTIALLY_CANCELLED booking must NOT show on the passenger list and must be refused at check-in with a plain message. Read the booking and passenger status from the bookings collection; never keep your own copy. If Phase 4 has not yet said how a cancelled passenger is marked, look in CONTRACTS.md; if it is not there, write a request "From 5 to 4: how is one cancelled passenger marked in a PARTIALLY_CANCELLED booking?", use the booking status for now, and say so in your report.
- Never write the fields Phase 4 owns: booking cancellation, refund amounts, refund statuses.

What Phase 5 promises (write these into CONTRACTS.md, under "Contracts added by phases", as soon as you start):
- To Phase 6 (payouts): when a trip ends, its status becomes ARRIVED with arrivedAt (real time, stored as UTC, shown in India time), and the router event for the trip ending is sent once. Bookings that were CONFIRMED or PARTIALLY_CANCELLED become COMPLETED at that moment. Phase 5 never touches REFUND_PENDING or REFUNDED bookings. A cancelled trip stays CANCELLED and is never set to ARRIVED.
- To Phase 6 and Phase 7: each passenger has a check-in result (CHECKED_IN or NO_SHOW, set at trip end) that reports and payouts can read.
- To Phase 9 (checklists): one service method, for example canStartTrip(tripId, driverId), that Start calls first. It returns "allowed" for now. Phase 9 will plug the checklist into it. Write its name and file in CONTRACTS.md.
- To Phase 7 (dashboard): service methods that give the count of live trips and of open SOS cases.

Keeping your branch current:
- Before every hand-over, run git merge main inside your worktree, fix any conflicts (keep both sides in shared lists such as the permission catalogue and audit labels), and run all your tests again. Write in REPORT.md which main commit you merged.
- If a shared file was changed by another phase in a way that breaks you, do not undo their change: write a request and work around it.

## 5. Tests before you hand over
- Backend: tsc --noEmit; unit tests of every new service; e2e tests of every new endpoint (allowed role works, forbidden role refused, bad input gives a plain message, audit written), one suite at a time; the permission parity test.
- Flutter: flutter analyze clean for driver_app, customer_app, admin_app, client_portal; widget tests of every new screen.
- One real run on your test backend: a driver signs in, opens the trip, checks in a passenger with a real ticket QR, a made-up QR is refused, a cancelled passenger is not listed, starts the trip, sends GPS; the customer, admin and operator maps move; the customer raises SOS and the admin board shows it; a share link opens and stops at trip end; ending the trip sets ARRIVED, arrivedAt and COMPLETED as promised.
- A search that proves driverMockDbProvider and "Not connected yet" are gone from the screens you connected.

## 6. The mailbox with Claude
Folder: D:/New_project/handoff/phase5/
- STATUS.md (one line): BUILDING | READY FOR TEST round <n> | FIXES READY round <n> (Claude writes) | PASSED round <n> (Claude writes) | BLOCKED: <one sentence>
- REPORT.md (you write): what you built; the commit on phase5-safety; the main commit you merged; tests with exact numbers (files, passed, failed); what is not done and why; every file changed outside driver_app, live-tracking, women-safety, check-in, drivers and trip-operations; the contracts and requests you added.
- FIXES.md (Claude writes): numbered fixes.
Steps: write BUILDING and update BOARD.md when you start. When section 3 is built and section 5 passes, commit on phase5-safety, write REPORT.md, write READY FOR TEST round 1, update BOARD.md, and stop. When the owner says "continue", read FIXES.md and REQUESTS.md, fix every item, merge main again, test again, commit, update REPORT.md (say which fixes are done), and write READY FOR TEST round <n+1>. PASSED means you are finished. Never write FIXES READY or PASSED yourself. Never merge into main and never push.

## 7. Final words in chat
When you hand over, tell the owner in 3 short lines: the round, the commit, and "Claude can test now".
