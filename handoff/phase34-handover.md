# Phase 3 and Phase 4 hand-over (Claude)

Branch `phase3-4-claude`, worktree `D:/New_project/abra-wt-phase34`. Not pushed, not merged. `main` has not moved since the branch started (4c0805a), so there was nothing to merge in.

## What works now

Phase 3 open items
- Search sort and the fare filter use the customer price (operator fare plus commission), worked out on the server. Checked live: ₹850 fare + 10% shows ₹935; filter at ₹900 hides it, at ₹935 keeps it.
- Razorpay account name: new field in admin Settings, Integrations, Razorpay ("Account name"). The order sends it; the checkout shows it (default "Abra Travels").
- WhatsApp: the code now uses the 14 Meta templates, exact names and body variable order (from `Abra_Travels_WhatsApp_Template_Reference.md`). Old `abra_*` names retired. Language code per template is a setting (never guessed). No button parameter for the static "Visit Website" buttons. Ticket PDF goes as the header of `booking_confirmed` and `bus_changed`. A template is only sent as itself when ticked as approved in admin WhatsApp settings; keep `booking_confirmed` and `bus_changed` unticked until approved. Support replies now send `ticket.agent-replied`. Nothing real was sent in any test.
- Bug fixed in the customer app: after holding seats, the Passengers step bounced back to the seat map (held seats looked taken). Fixed and checked in the browser.

Phase 4
- Cancel booking (whole or some passengers) with the refund quote from the admin refund slabs the booking was sold under. GST and fee not refunded; a trip cancelled by the operator refunds everything.
- Cancelled seat goes back on sale at once; trip seat counts recounted from the seats.
- Refund records, admin Refunds page (number cards, filters, Approve, bulk Approve selected, Reject with reason and proof, Retry, Mark paid with UTR, View, Export CSV), admin "Cancel booking" dialog on the booking page.
- Refund worker: sends approved refunds to Razorpay, retries after 1, 5, 15, 60 minutes, then Failed; closes refunds the gateway confirms; cancels bookings of cancelled trips with a full refund.
- Customer My Trips (Upcoming, Completed, Cancelled), Booking details, Cancel booking, Refund status: all on the real backend.
- Admin Customers: Block now takes a proof file and shows "Block proof"; the demo warning is shown. Account self-deletion now also removes names, phone, email and GST from past bookings and message addresses (amounts, PNR and seats stay).

## Browser run (local, test database `abra_phase34_web_test`, development gateway)

Search → trip → seats → sign in (code from the development log) → boarding → passengers worked. Booking and payment were then made through the API (see "Not done"), then in the browser: My Trips → Booking details → Cancel seats (1 of 2) → quote 75%, ₹701.25 → confirmed → Refund status. Database: booking PARTIALLY_CANCELLED, seat 6 AVAILABLE, booked count 1 = active passengers 1. Admin approve (API) → worker → COMPLETED in under 30 s → the app showed "Refunded" with the reference. WhatsApp was skipped (templates not turned on); email went to the development log only.

## Re-run on 6 November 2026 (second session, after the PC restart)

- Typecheck (`tsc --noEmit`, backend): clean.
- Backend unit tests: 887 of 888 pass (89 files). The one failure is `queues/tests/queue-registry.service.spec.ts` ("F: repeated failed recoveries"): it counts 10 queue instances where it expects 11. The branch does not touch `src/queues`; it is a timing test (mixes `Date.now()` with its own clock). Not in a Phase 3/4 area, left alone.
- Backend e2e: 78 files, run in batches of 8 (one run of all 78 in one Node process ran out of memory after 24 minutes, so the full suite needs batches or more heap). 918 of 919 tests pass. Two suites first failed because of my own Phase 4 changes (passenger `status` in the ticket, extra agent fields in support availability); the tests were corrected (commit 613bb5f). The remaining failure, `database/tests/transaction-layer.e2e-spec.ts`, only checks that the database is literally named `abra_travels_test`; I used my own `abra_phase34_test` as required, so it cannot pass here.
- Flutter: customer app 283 widget tests pass, analyze 3 info items (none errors). Admin app 279 widget tests pass, analyze 17 items (info and 1 unused-variable warning in `trips_admin_manage_screen.dart`, not my area).
- Browser (real backend on port 4600, database `abra_phase34_web_test`, development gateway):
  - Passengers step: typed name, age and gender for 2 passengers plus mobile and email; every value stayed (the typing bug is fixed; the earlier loss was the automation tool). Review booking then showed both names and the fare split (1,870 + GST 93.50 + fee 49 = 2,012.50 rupees).
  - My Trips (Upcoming 1, Completed 0, Cancelled 1), Refund status (935 rupees refunded, bank reference shown), Booking details, Cancel seats (quote under 24 hours: 0% refund; not confirmed).
  - Admin web app opened for the first time: staff sign-in, Refunds page (cards, filters, 2 completed refunds, table and list), booking page and its Cancel booking dialog (seat chips, refund percent override, reason, proof). Nothing was cancelled there.
  - Admin dashboard numbers (1,428 bookings etc.) are placeholder figures from another phase, not real.
- Not re-run this time: payment in the browser (earlier session did it through the API), WhatsApp and email (development adapters only).

## Not done / not proven

- Razorpay test mode: no test keys in the environment, so payment used the development gateway.
- Passenger form: now checked in the browser (see re-run above). A hand try on a real phone is still worth doing.
- `payment.failed` WhatsApp is not sent: a failed payment releases the seats at once, which contradicts the template's "seat hold remaining". Owner decision.
- Phone checkout on a real Android/iOS phone: not run.

## Shared files changed

- `handoff/BOARD.md`: rows 3 and 4.
- `handoff/REQUESTS.md`: R1 answered.
- `handoff/CONTRACTS.md`: appended C18 to C23.
- Repo shared lists: permission catalogue (+ refunds.read, refunds.manage, refunds.export; Dart parity 90), audit actions (+6), Accounts role gets the refund keys, event router (booking.cancelled message by who cancelled, ticket PDF on booking_confirmed and bus_changed, refund message on COMPLETED), `documentation/whatsapp-templates.md` rewritten.
- `D:/New_project/.claude/launch.json`: added `p34-customer-web` (5301) and `p34-admin-web` (5302).
