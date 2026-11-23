# Report: operator cancels a booking, own staff roles per operator, driver app Android/iOS

Branch `claude/operator-cancel-roles-driver-platforms`, cut from `main` dc6710d (PR #13 merged). One PR into `main`,
not merged. Coverage: `documentation/coverage/operator-cancel-roles.md`. Contracts C41, C42 (renumbered: main took C40). Owner decisions of
22 Nov 2026: "Yes, operator pays", "Yes, own roles per operator", application id `com.abratravels.driver`.

## 1. Operator cancels one customer booking (operator pays)

- `GET /client/bookings/:id/cancel-quote?seats=` and `POST /client/bookings/:id/cancel` { seatIds?, reason }
  (`backend/src/modules/refunds/refunds_client_manage.ts`). Both go through `RefundsCoreService` (C9 stays: it is
  the only writer of cancellation fields) with the new `cancelledBy: 'OPERATOR'` (appended to `CANCELLED_BY`).
- Money: 100% of the fare paid for the seats plus their share of GST and fee (`refundFor(..., 100, true)`, like a
  cancelled trip), capped by what is left of the payment, so never more than paid. Bearer OPERATOR.
  Hand-worked in the e2e: 2 seats of 100 000 paise, GST 10 000, fee 4 900, paid 214 900; seat 4 alone 107 450,
  then the rest 107 450; total 214 900 = paid.
- Rules: operator account with `operator-bookings.cancel` (new key, append-only, `sensitive`, given to
  OPERATOR_ADMIN and OPERATOR_MANAGER only; BOOKING_STAFF keeps `bookings.cancel` but cannot do this);
  another operator's booking (or none) answers 404; refused (409) once the departure time has passed or the trip
  is no longer SCHEDULED; reason 3-300 characters required.
- Audit: new action `booking.operator-cancelled` (sensitive, with the operatorId, before/after, bearer).
- Told once: the one `booking.cancelled` event carries `cancelledBy: OPERATOR`. Router: the customer app notice is
  "Booking cancelled by the operator ... Your full refund of Rs X has started" (the generic customer notice is
  skipped for OPERATOR, so never two notices), and the approved `booking_cancelled` WhatsApp / e-mail goes once.
  Partner bookings: no Abra notice or message to the traveller; the partner gets its `booking.cancelled` webhook
  (existing handler) and, after Abra approves, the refund goes back to the partner wallet (existing
  `PaymentsCustomerService.refund`). `refund.updated` is unchanged.
- Settlement: nothing changed in the maths. The refund has bearer OPERATOR, so once COMPLETED the settlement deducts
  the fare that went back (amount minus GST and fee) with the commission given back on it (C24). E2E: gross
  200 000, refunds 100 000, net 100 000 for a booking with one of two seats cancelled.
- Client portal: Bookings > View > "Cancel booking" (only with the permission and while the booking is CONFIRMED
  or PARTIALLY_CANCELLED): seat checkboxes (all chosen), required reason, the server's quote ("The customer gets
  back Rs X ... taken off your next settlement"), "Cancel and refund in full"; the server's refusal is shown.

## 2. Own staff roles per operator

- `/client/roles` (`backend/src/modules/rbac/operator_roles_client_manage*.ts`): GET (roles.read), POST, PATCH,
  PUT, PUT `/:roleKey/pages/:pageId`, DELETE (roles.manage). Custom roles are `roles` rows with `operatorId`,
  `OWN_OPERATOR`, `OPERATOR_STAFF`, key `OP_<NAME>_<6 letters>`.
- Ceiling: keys grantable to OPERATOR_STAFF AND in the stored OPERATOR_ADMIN role AND held by the editor; never
  `*`. Page levels are cut to it; an extra key outside it is a 403. System roles are read-only (403).
- Isolation: other operators get 404 and never see the role in `/client/roles`, `/client/users/roles`, `/roles` or
  `/access-matrix` (platform staff still see all); `PUT /users/:id/roles` refuses another operator's role
  ("unknown role"); the portal invite/update (`grantableRole` -> `isPortalGrantable`) accepts the company's own
  roles and still refuses SUPER_ADMIN, OPERATOR_ADMIN, DRIVER, CONDUCTOR, wildcard and other operators' roles.
- Delete: 409 `RESOURCE_IN_USE` while held, or `reassignToRoleKey` moves the holders in the same transaction
  (their permissionVersion + 1).
- Audit: appended `operator-role.created / renamed / changed / deleted` (sensitive). Access changes bump
  `permissionVersion` of the holders (old token -> 401 PERMISSIONS_CHANGED).
- OPERATOR_ADMIN now holds `roles.manage` (it opens `/client/roles`; the admin access matrix changes keep their
  Super Admin wildcard check).
- Client portal: Staff and roles > new "Roles" tab (shown with roles.read): system columns read-only, company roles
  with a level dropdown per page, Add role, Rename, More permissions (extra keys), Delete (asks where holders go).
  The invite and edit forms list the company's own roles (from `GET /client/users/roles`).

## 3. Driver app Android and iOS

- `flutter create --platforms=android,ios --org com.abratravels --project-name driver_app .` (Flutter 3.47.9), then
  the ids set by hand (the tool gives `com.abratravels.driver_app` / `com.abratravels.driverApp`): Android
  `applicationId` and `namespace` `com.abratravels.driver` (Kotlin package moved), iOS bundle id
  `com.abratravels.driver`. The customer app's pattern is `com.abratravels.customer` on both.
- Microphone and speech exactly as the customer app: Android `RECORD_AUDIO`, `<queries>` for
  `android.speech.RecognitionService` and `android.intent.action.TTS_SERVICE`; iOS `NSMicrophoneUsageDescription`
  and `NSSpeechRecognitionUsageDescription` (texts say "Abra Driver"). Also `INTERNET`, backups off, name
  "Abra Driver". `test/platform_ids_test.dart` pins ids and permissions. Doc: `documentation/driver-app-platforms.md`.
- **Location was not added, on purpose.** The driver app has no geolocation plugin. `tracking_driver_screen.dart`
  (`_sendGpsPing`) and `sos_driver_screen.dart` send the fixed coordinates 17.3850, 78.4867 instead of the phone's
  position. So live tracking and SOS location are not real today (this is a finding, not something this branch
  changed). Declaring location permissions for code that never asks would be wrong; the permissions to add with
  the real GPS work are listed in the doc. Owner: decide on real GPS (and background tracking).

## Checks run here (real numbers)

| Check | Result |
|---|---|
| backend `npx tsc --noEmit -p tsconfig.json` (Node 24) | 0 errors |
| backend `npm test` | 118 suites, 1165 tests: all passed except `queue-registry.service.spec.ts` case F, which is timing-flaky: it also fails 1 run in 5 on unchanged main dc6710d (checked in a worktree). Nothing here touches queues |
| backend eslint on the changed files | 0 new problems (`permission-catalog.ts` and `refunds.e2e-spec.ts` max-lines are on main) |
| client_portal `flutter test` | 111 passed (100 before + 4 bookings + 7 roles) |
| client_portal `flutter analyze` | 2 infos, the same 2 as main |
| driver_app `flutter test` / `analyze` / `build web` | 45 passed (42 + 3 new) / No issues found / Built build/web |
| packages/shared_permissions `flutter test` | 16 passed (parity count 108 -> 109) |
| admin_app `flutter test` / `analyze` | 329 passed, 12 failed: the same 12 tests fail on main dc6710d (compared name by name in a main worktree) / 16 issues, as main |

**Not run: every backend e2e suite.** MongoDB 7.0 could not be installed: downloading micromamba from conda-forge
worked, but running it to install `mongodb=7.0` was refused by this session's permission policy. Not counted as
passed. The two new suites (`operator-cancel.e2e-spec.ts`, `operator-roles.e2e-spec.ts`) were type-checked and
linted only.

## Checks left for the parent session

Fresh MongoDB 7.0 single-member replica set `rs0` on localhost:27017 with Redis, Node 24
(`export PATH=/opt/node24/bin:$PATH`), from `backend/`:

```
npx tsc --noEmit -p tsconfig.json
npm test
# new suites (own databases abra_operator_cancel_test, abra_operator_roles_test)
npm run test:e2e -- src/modules/refunds/tests/operator-cancel.e2e-spec.ts
npm run test:e2e -- src/modules/rbac/tests/operator-roles.e2e-spec.ts
# touched neighbours
npm run test:e2e -- src/modules/refunds/tests/refunds.e2e-spec.ts
npm run test:e2e -- src/modules/bookings/tests/bookings.e2e-spec.ts src/modules/bookings/tests/bookings-admin.e2e-spec.ts
npm run test:e2e -- src/modules/settlements/tests/settlements.e2e-spec.ts src/modules/settlements/tests/payout-cfg-admin.e2e-spec.ts
npm run test:e2e -- src/modules/operator-staff/tests
npm run test:e2e -- src/modules/rbac/tests
npm run test:e2e -- src/modules/notifications/tests/notifications.e2e-spec.ts
npm run test:e2e -- src/modules/partners/tests/partner-api.e2e-spec.ts src/modules/partner-webhooks/tests
npm run test:e2e -- src/modules/payments/tests/payments.e2e-spec.ts
npm run test:e2e -- src/modules/audit-logs/tests src/modules/chatbot/tests
```
Flutter (3.47.9): `flutter test` and `flutter analyze` in apps/client_portal, apps/driver_app, apps/admin_app,
packages/shared_permissions; `flutter build web` in apps/driver_app; with an Android SDK / Xcode:
`flutter build apk --debug` and `flutter build ios --no-codesign` in apps/driver_app (not possible here).
Note: `flutter pub get` with 3.47.9 rewrites the root `pubspec.lock` (downgrades analyzer); it was put back to
main's version before every commit.

## Owner items
1. The approved WhatsApp template `booking_cancelled` says "cancelled as requested". It is the one sent for an
   operator cancellation too (an approved template is delivered; a new one needs Meta approval). The app notice
   says "cancelled by the bus operator". Decide whether to submit an operator-specific template.
2. GST and the fee given back on an operator cancellation (and on a cancelled trip, as before) are not deducted
   from the operator: C24 deducts only the fare. Whether Abra recovers them is an owner/accountant item; the GST
   statement maths was not changed.
3. Real GPS in the driver app (fixed coordinates today) and the location permissions that come with it.
4. Refunds of operator cancellations still wait for Abra approval like every refund (refunds.manage).

## Round 2 (after the parent session's e2e run on a fresh MongoDB 7.0)

The parent ran the e2e: every other batch passed, and the two new suites had 4 failures.
1. **Real bug (code fixed):** a custom role created with Bookings "View" read back as "None". The
   page levels came from the shared `inferLevel`, which compares with every key of the page. An
   operator role can never hold some of them: the platform-only `bookings.export` is part of
   Bookings "View". So the level never matched. The change used those wrong levels as the base,
   which also removed the bookings keys from the role. `OperatorRolesClientManageService.levelsOf`
   now reads levels only against the keys a company role can hold (grantable to OPERATOR_STAFF and
   held by the stored OPERATOR_ADMIN role).
2. **Knock-on (tests made independent):** the "Gate checker" role the later tests use is now made
   in `beforeAll`. The create/rename test has its own role. The delete test makes its own holder
   and counts holders instead of expecting 2.
3. **Test assumption (test fixed, code right):** each operator cancellation keeps its own reason
   (audit entry and refund row). The test read `audits[0]` without sorting. It now sorts by time
   and checks both reasons, both refund reasons, and the booking's `cancellationReason` (the last
   one, written when the last seat goes).

tsc 0. Unit tests: 1164 of 1165 passed; the one failure is the queue-registry timing test that also
fails on main. The e2e were not re-run here: downloading the conda-forge MongoDB packages was
refused again by this session's permission policy. The parent session has to re-run:
`npm run test:e2e -- src/modules/rbac/tests/operator-roles.e2e-spec.ts src/modules/refunds/tests/operator-cancel.e2e-spec.ts`
plus the rbac, refunds, operator-staff and settlements suites.
