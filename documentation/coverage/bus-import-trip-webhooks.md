# Coverage: bus import from a file and trip events to partner webhooks (rule R13)

Source: master plan Appendix E.4 Buses "Import" (listed not done in phase8-client-portal.md row 38);
phase10-partner.md and api-architecture.md "Webhooks out" (trip.delayed, trip.cancelled, bus.changed
not delivered because trip events did not go through the outbox). Contract C37.

Status words: **Done and tested**, **Built, unit tested** (logic tested without a database),
**Built, e2e written, not run** (the e2e exists but could not run here: MongoDB and Flutter could not be
installed in this container; the parent session runs them), **Not done** (with the reason).

## A. Bus import (client portal)

| Item | Status | Proof / reason |
|---|---|---|
| GET /client/buses/import/template (csv, xlsx): the bus columns and one example row | Built, e2e written, not run | bus-import.e2e-spec.ts "the template ..." |
| POST /client/buses/import: csv or xlsx, dry run (default) saves nothing, then dryRun=false saves | Built, e2e written, not run | bus-import.e2e-spec.ts "a good file ...", "an xlsx file ..." |
| Each row checked like one Add bus: form rules of CreateBusDto (registration, name, seats 1-100, insurance date) | Built, unit tested | buses_client_import.spec.ts "every wrong value is named"; e2e "bad rows ..." |
| Bus type must be an active bus type (name or id) | Built, unit tested | spec and e2e |
| Seat layout must be one the portal offers (2+2 Seater, 2+1 Seater, 2+1 Sleeper, 1+1 Sleeper, 2+1 Semi-sleeper); empty means 2+2 Seater as Add bus | Built, unit tested | spec and e2e. The backend's single create still accepts any arrangement text (2-40 characters); the import is stricter on purpose, to the list the Add bus dialog offers |
| Amenities must exist and be active (key or name, separated by ; , or \|) | Built, unit tested | spec and e2e |
| Default driver / conductor: phone or crew id of an active person of the operator's own crew with that role | Built, unit tested | spec and e2e |
| Registration number unique (buses.registrationNumber index, every operator, removed buses too) and not twice in one file | Built, unit tested | spec "a registration that exists ..."; e2e "a registration number that exists (any operator) ..."; the save goes through create, whose duplicate-key refusal also becomes the row's error |
| Own operator only: the operator comes from the signed-in user; an Operator ID column naming another company is refused; another operator's crew id or phone is refused | Built, unit tested | spec "another operator's id ..."; e2e "another operator's ids are refused" |
| Per-row result list (OK / CREATED / ERROR with the reasons) | Built, unit tested | e2e checks each row's reason |
| All-or-nothing: per row, as the crew import (right rows are added, wrong rows listed and left out) | Built, e2e written, not run | e2e "bad rows are refused ...; the right rows of the same file are still added". A missing required column, an empty file or more than 500 rows refuses the whole file (e2e last test) |
| Audited: each bus catalogue.created (entityType bus, as Add bus) and the file catalogue.imported (entityType my_buses, total / created / skipped) | Built, e2e written, not run | e2e "a good file ..." checks both |
| Each added bus goes for approval (PENDING_APPROVAL) with its first seat layout, as Add bus | Built, e2e written, not run | same service method (BusesClientManageService.create) |
| Permission as creating a bus (buses.create); a view-only role (BOOKING_STAFF) gets 403; signed out 401 | Built, e2e written, not run | e2e "a view-only role ..." |
| Client portal Buses page: Import button, template (CSV / Excel), choose file, check (preview with reasons), confirm, summary, list reloaded | Built, widget test written, not run | apps/client_portal/test/buses_client_test.dart group "bus import" (2 tests) |

## B. Trip events to partner webhooks

| Item | Status | Proof / reason |
|---|---|---|
| trip.delayed on the outbox in the same transaction (driver app delayTrip, client portal delay) | Built, e2e written, not run | partner-trip-webhooks.e2e-spec.ts (driver delay); recordTripEvent unit test checks the session is passed |
| trip.cancelled on the outbox in the same transaction (client portal cancel, admin cancel) | Built, e2e written, not run | e2e (client portal cancel); admin path uses the same helper inside its changes.run transaction |
| trip.departed, trip.arrived on the outbox (cheap: same helper) | Built, unit tested (payload) | trip.arrived was already on the outbox; it now carries the partner bookings. No e2e for these two (not required) |
| bus.changed | Not done | Nothing in the backend changes the bus of a published trip (a draft can be edited, and drafts have no bookings). Building a bus swap with seat remapping is a separate feature |
| Event router gets each event once (no double notices) | Built, e2e written, not run | The direct router calls for these four events were removed when the outbox is wired; e2e: no owner notice before dispatch, exactly one after the event was handled twice. This also fixes trip.arrived, which before went to the router twice (direct call plus outbox, two event ids) |
| Customer and operator notifications as before | Built, e2e written, not run | Same router rules and payload fields (route, minutes, reason, departureText, operatorId). Change: client-portal cancel and delay now reach the router (before they sent no notice at all) |
| Partner webhook: one delivery per partner with live bookings on the trip and a subscription for the event | Built, e2e written, not run | e2e: partner A (subscribed, bookings) gets one; B (subscribed, no bookings) and C (bookings, not subscribed) get none; event handled twice, delivered once |
| Signed (X-Abra-Signature) | Built, e2e written, not run | e2e verifies the HMAC with the partner's secret |
| Payload: tripId, the partner's bookingIds, status, delayMinutes; never other partners' or customers' data | Built, unit tested | trip_webhook_events.spec.ts (facts, no reason text); e2e checks the body has no other booking ids, phone, email or reason |
| A cancellation still reaches the partner after the refund worker cancelled its bookings | Built, e2e written, not run | bookings are read inside the change's transaction and travel with the event |
| A refused change records no event | Built, e2e written, not run | e2e last test |
| WEBHOOK_EVENTS (appended), admin app Partners event list, api-architecture.md | Done (admin test written, not run) | partner_webhooks_core.service.ts; apps/admin_app/lib/features/sales/partners_api.dart; admin_app/test/partners_test.dart; api-architecture.md "Webhooks out" |

Totals: 27 rows. 1 done (the lists and docs; its admin test is written, not run); 10 built and unit tested;
15 built with e2e or widget tests written but not run here; 1 not done (bus.changed, with the reason).
