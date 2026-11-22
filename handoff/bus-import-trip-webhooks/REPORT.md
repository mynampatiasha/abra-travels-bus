# Report: bus import from a file and trip events to partner webhooks

Branch `claude/bus-import-trip-webhooks`. It started from `claude/phase11-launch-readiness`, and `origin/main` 8c21baf
(PR #6 and PR #7) was merged in (merge, nothing force-pushed). PR into `main`, not merged: the owner approves every merge.
Coverage: `documentation/coverage/bus-import-trip-webhooks.md` (27 rows). Contract C37.

## What was built

### A. Bus import (client portal, master plan E.4 Buses "Import")
- `GET /client/buses/import/template?format=csv|xlsx` and `POST /client/buses/import?dryRun=true|false`
  (`backend/src/modules/buses/buses_client_import.ts`). These use the shared `CatalogueImportService` (file reading,
  500-row and 1 MB limits, per-row answers, `catalogue.imported` audit), with a per-operator import spec.
- Columns: Registration, Bus Name, Bus Type, Seats (required); Layout, Amenities, Make, Insurance Expiry,
  Default Driver, Default Conductor, Operator ID (optional).
- Each row is checked with the Add bus form rules (`CreateBusDto`) plus: the bus type must be active, the
  layout must be one the portal offers, the amenities must exist, and the default driver or conductor must be
  in the operator's own crew with the right role. The registration number must not exist on any bus and must
  not repeat in the file. If an Operator ID column names another operator, the row is refused.
- Each row is saved by `BusesClientManageService.create`, so it gets the same audit entry, goes to PENDING_APPROVAL
  and gets its first seat layout, exactly like a bus added by hand.
- Per row, like the crew import: right rows are added and wrong rows are listed with the reason.
  Permission: buses.create.
- Client portal: Import button on the Buses page and `bus_import_dialog.dart`. Steps: download the template
  (CSV or Excel), choose a file, check (preview: ready or refused, with the reasons), add, then a summary;
  the bus list is reloaded.

### B. Trip events to partner webhooks
- `backend/src/modules/partner-webhooks/trip_webhook_events.ts`: `recordTripEvent` writes the event on the
  outbox inside the transaction of the change. It also writes the trip's partner bookings (ids only), read in
  that same transaction.
- Where the events are recorded:
  - trip.delayed: driver app (`TripOperationsCoreService.delayTrip`) and client portal delay.
  - trip.cancelled: client portal cancel and admin cancel (`TripManagementService.cancel`).
  - trip.departed: `departTrip`.
  - trip.arrived: `endTrip` (it was already on the outbox; it now carries the partner bookings).
- Notifications are sent once. When the outbox is wired, these four events are no longer sent to the event
  router directly: the worker hands the single outbox event to the router and to the partner webhooks. Before
  this change, trip.arrived went to the router twice (once by the direct call and once through the outbox, under
  two event ids), so customers got "You have arrived" twice. That is fixed. Without the outbox wiring (the unit
  tests' mocks) the old direct call stays.
- Partner webhook handler: one delivery per subscription of each partner that has live bookings on the trip.
  `data` is `{ tripId, status, departureAt, bookingIds (own only), delayMinutes / expectedArrivalAt / cancelledAt /
  departedAt / arrivedAt }`. It never includes the delay reason or anything about other bookings.
- `WEBHOOK_EVENTS` (appended), the admin app Partners event list, and `api-architecture.md` now include the
  four events.

## Behaviour changes to know
1. A cancellation or delay made in the client portal now notifies the operator owners and staff through the
   existing trip.cancelled and trip.delayed router rules. Before, it reached no one: it went nowhere.
   Customers are not added: these events carry no `customerIds`, exactly as the driver-app delay did before.
   Customers still get their message from the refund worker's booking.cancelled (contract C22).
2. Trip notices now arrive through the worker (outbox relay), like every booking notice, instead of from the API
   process at once.
3. The import accepts only the five seat arrangements the Add bus dialog offers. The single create endpoint
   still accepts any 2-40 character text.

## Not done
- **bus.changed**: nothing in the backend changes the bus of a published trip. A draft can be edited, and drafts
  have no bookings. A bus swap (seat remapping, new tickets) is a separate feature; the event belongs to it.

## Results (real numbers, this container)
- `npx tsc --noEmit`: 0 errors (after the merge of main).
- `npm test`: 112 suites, 1,116 tests, all passed (after the merge of main). That is 110 / 1,105 as before
  plus 2 new suites (11 tests): `buses_client_import.spec.ts` (5) and `trip_webhook_events.spec.ts` (6).
- ESLint on every new and changed backend file: no new problems. `trip_operations_core.service.ts` keeps its
  32 existing problems (32 before, 32 after); `trips_client_manage.service.ts` went from 1 to 0.
- **Not run here**: every e2e suite, and the client_portal and admin_app flutter tests. MongoDB (micromamba from
  conda-forge) and Flutter could not be installed in this container: the session's permission system refused
  the downloads and installs. No test was skipped or weakened.

## Checks left for the parent session
Fresh MongoDB 7.0 single-member replica set `rs0` on localhost:27017 with Redis, databases `*_test`, Node 24
(`export PATH=/opt/node24/bin:$PATH`), from `backend/`:

```
npx tsc --noEmit -p tsconfig.json
npm test
# new suites
npm run test:e2e -- src/modules/buses/tests/bus-import.e2e-spec.ts
npm run test:e2e -- src/modules/partner-webhooks/tests/partner-trip-webhooks.e2e-spec.ts
# suites that touch or depend on the changed code
npm run test:e2e -- src/modules/buses/tests/buses.e2e-spec.ts src/modules/buses/tests/bus-documents.e2e-spec.ts
npm run test:e2e -- src/modules/catalogue-shared/tests/catalogue-import.e2e-spec.ts
npm run test:e2e -- src/modules/trips/tests
npm run test:e2e -- src/modules/trip-operations/tests/trip-operations.e2e-spec.ts
npm run test:e2e -- src/modules/notifications/tests/notifications.e2e-spec.ts
npm run test:e2e -- src/modules/refunds/tests/refunds.e2e-spec.ts
npm run test:e2e -- src/modules/partners/tests/partner-api.e2e-spec.ts
npm run test:e2e -- src/modules/drivers/tests/driver-phase9.e2e-spec.ts
npm run test:e2e -- src/modules/settlements/tests/settlements.e2e-spec.ts
npm run test:e2e -- src/events/tests/outbox.e2e-spec.ts src/workers/tests/worker-process.e2e-spec.ts
```

Flutter (`export PATH=/opt/flutter/bin:$PATH`), from the repository root:

```
(cd apps/client_portal && flutter test)          # new: test/buses_client_test.dart group "bus import" (2 tests)
(cd apps/admin_app && flutter test)              # new: test/partners_test.dart "the webhook event list ..."; 12 known failures on main
(cd apps/client_portal && flutter analyze lib/features/buses test/buses_client_test.dart)
git checkout pubspec.lock apps/driver_app/analysis_options.yaml
```

Things the e2e relies on that I could not see run, in case one fails:
- The bus import e2e signs in BOOKING_STAFF as the view-only role (buses.read without buses.create).
- The trip-webhooks e2e inserts complete trip documents (all required schema fields) and runs the outbox
  events through `DomainEventHandlerRegistry.handlersFor(type)`, as the worker's dispatch processor does.
- The widget test replaces the file chooser with `pickBusImportFile` and fakes
  `POST client/buses/import?dryRun=true|false` (the query is part of the path given to `postForm`).

## Files
- Backend: `buses/buses_client_import.ts` (new), `buses/buses.module.ts`, `partner-webhooks/trip_webhook_events.ts`
  (new), `partner-webhooks/partner_webhooks_core.service.ts`, `trip-operations/trip_operations_core.service.ts`,
  `trips/trips_client_manage.service.ts`, `trips/services/trip-management.service.ts`.
- Tests: `buses/tests/bus-import.e2e-spec.ts`, `buses/tests/buses_client_import.spec.ts`,
  `partner-webhooks/tests/partner-trip-webhooks.e2e-spec.ts`, `partner-webhooks/tests/trip_webhook_events.spec.ts`,
  `apps/client_portal/test/buses_client_test.dart`, `apps/admin_app/test/partners_test.dart`.
- Apps: `apps/client_portal/lib/features/buses/bus_import_dialog.dart` (new), `buses_client_manage_screen.dart`,
  `apps/admin_app/lib/features/sales/partners_api.dart`.
- Docs: `handoff/CONTRACTS.md` (C37), `handoff/BOARD.md`, `documentation/api-architecture.md`,
  `documentation/coverage/bus-import-trip-webhooks.md` (new), rows in `phase8-client-portal.md` and `phase10-partner.md`.

## Checks run by the parent session (MongoDB 7.0 and Flutter available), 22 Nov 2026
Whole backend e2e on this branch, batches of 8 on a fresh mongod each: 95 suites; every batch passed except
`partner-trip-webhooks.e2e-spec.ts` (4 tests), which failed on its own seed data: the seeded bookings had no
`lockId`, a unique index (E11000 on null). Fixed in the test (b7a2f1d); re-run: that suite and bus-import, 2 suites /
12 tests passed. Unit 112 suites / 1,116 passed; tsc 0.

Flutter: **client_portal did not compile** before b7a2f1d (`bus_import_dialog.dart` used `failureOf` and `ApiSuccess`
without their imports), so 16 of its test files failed to load. After the fix: client_portal **92 passed**
(90 + the 2 new bus import tests), analyze 1 issue (the same one as on main). admin_app 311 passed + the same 12
failures that are on main.
