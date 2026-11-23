# Coverage: operator cancels a booking, own staff roles per operator, driver app Android/iOS

Rule R13. Scope: the three owner decisions of 22 Nov 2026 as given to branch
`claude/operator-cancel-roles-driver-platforms` (from main dc6710d). Updated 23 November 2026.
Status words: done and tested / built, not yet tested / partly (what is missing) / not done (why, who must act).
"e2e written, not run" means the spec exists and type-checks but no MongoDB was available here (see the report).

| # | item | status | built in | test that proves it |
|---|---|---|---|---|
| O1 | Client portal Bookings: "Cancel booking", all seats or chosen seats, required reason | done and tested (widget) | apps/client_portal/lib/features/bookings/client_bookings_screen.dart (CancelBookingDialog) | client_portal test/bookings_client_test.dart "chosen seats, a required reason, ..." |
| O2 | Button only with the permission and while seats can be cancelled | done and tested (widget) | same | bookings_client_test.dart "is offered only with the permission ...", "a cancelled booking has no Cancel button" |
| O3 | Permission key operator-bookings.cancel, append-only, OPERATOR_ADMIN and OPERATOR_MANAGER only; shared_permissions mirrored | done and tested | rbac/permissions/permission-catalog.ts, roles/system-roles.ts, packages/shared_permissions | shared_permissions parity test (109); unit effective-permissions; e2e operator-cancel "staff without the permission get 403" (written, not run) |
| O4 | POST /client/bookings/:id/cancel through RefundsCoreService.cancel, cancelledBy OPERATOR, bearer OPERATOR | built, e2e written, not run | refunds/refunds_client_manage.ts, refunds_customer.service.ts | operator-cancel.e2e-spec.ts "cancels chosen seats then the rest" |
| O5 | Full refund: 100% of paid fare share + GST and fee, never more than paid (hand-worked numbers) | built, e2e written, not run | refunds_customer.service.ts (fullRefund) | operator-cancel.e2e "quotes everything back", "... exactly what was paid, never more" (107 450 + 107 450 = 214 900) |
| O6 | Own operator only (another operator's booking 404) | built, e2e written, not run | refunds_client_manage.ts | operator-cancel.e2e "another operator's booking answers 404 ..." |
| O7 | Only before departure (also refused once the trip started) | built, e2e written, not run | refunds_customer.service.ts | operator-cancel.e2e "is refused once the bus has left or the trip has started" |
| O8 | Audited (appended audit action booking.operator-cancelled) | built, e2e written, not run | audit-logs/schemas/audit-log.schema.ts, audit_log_admin_manage.service.ts | operator-cancel.e2e (2 entries, operatorId); unit audit label typing (tsc) |
| O9 | Customer told once: app notice + booking_cancelled message; no double through the router | built, e2e written, not run | notifications/event_router_core.ts | operator-cancel.e2e "tells the customer once" (router handles the event twice: 1 notice, 1 message per channel, no trip_cancelled); unit event-router specs still pass |
| O10 | Partner booking: refund to the partner wallet, partner gets booking.cancelled webhook, traveller not messaged by Abra | built, e2e written, not run | existing PaymentsCustomerService.refund and PartnerWebhooksCoreService; router rule | operator-cancel.e2e "a partner booking: ..." (wallet 109 900, 1 wallet line, 1 delivery) |
| O11 | Operator bears it: deducted in the settlement like other operator-borne refunds (C24), GST maths unchanged | built, e2e written, not run | no settlement code change (bearer OPERATOR) | operator-cancel.e2e "the operator bears it" (gross 200 000, refunds 100 000, net 100 000) |
| O12 | Docs: payment-flow §5 points 5-6, state-machines §3 | done | documentation/payment-flow.md, state-machines.md | - |
| R1 | Roles get optional operatorId; custom role created for the operator | built, e2e written, not run | rbac/operator_roles_client_manage.service.ts | operator-roles.e2e "creates, renames and changes a role" |
| R2 | Create, rename, change (per page and extra keys), delete in the portal | done and tested (widget); backend e2e written, not run | apps/client_portal/lib/features/staff/operator_roles_panel.dart; /client/roles | client_staff_custom_roles_test.dart (7); operator-roles.e2e |
| R3 | System roles stay read-only | done and tested (widget); backend e2e written, not run | same | widget "system roles are read-only"; e2e "the system roles cannot be changed here" |
| R4 | Only keys grantable to OPERATOR_STAFF AND held by the operator admin role (and the editor); never '*' | built, e2e written, not run | ceiling() and keysFor() | operator-roles.e2e "can never hold more than the operator administrator holds, nor the wildcard" |
| R5 | Visible and assignable only inside its own operator | built, e2e written, not run | /client/roles, isPortalGrantable, access-matrix visibleTo, /roles, PUT /users/:id/roles | operator-roles.e2e "another operator cannot see or touch the role" |
| R6 | Deleting an assigned role refused (RESOURCE_IN_USE) or reassign | built, e2e written, not run; widget tested | remove() | operator-roles.e2e "deleting a role somebody holds ..."; widget "deleting a held role first asks where its people go" |
| R7 | Every change audited (appended operator-role.* actions) | built, e2e written, not run | audit-log.schema.ts | operator-roles.e2e audit counts |
| R8 | Permission changes bump permissionVersion of affected users | built, e2e written, not run | setAccess(), replaceRoleForHolders() | operator-roles.e2e "a change reaches them on the next token" (401 PERMISSIONS_CHANGED), delete reassign (+1) |
| R9 | Portal invite/update accepts own custom roles, refuses SUPER_ADMIN, OPERATOR_ADMIN, DRIVER, CONDUCTOR, other operators' roles | built, e2e written, not run; widget tested (dropdown) | operator-staff/staff_client_manage.service.ts | operator-roles.e2e "the portal invite and edit ..."; widget "the invite form offers the company's own role"; existing portal-users-bookings.e2e message kept |
| R10 | Assignment and effective permissions | built, e2e written, not run | effective permissions unchanged (roleIds) | operator-roles.e2e "a holder gets exactly the role keys" |
| R11 | Docs: authorization.md §3a and endpoints | done | documentation/authorization.md | - |
| D1 | Android applicationId and iOS bundle id exactly com.abratravels.driver; customer pattern stated | done and tested | apps/driver_app/android, ios | driver_app test/platform_ids_test.dart |
| D2 | Microphone and speech permissions as the customer app | done and tested | AndroidManifest.xml, Info.plist | platform_ids_test.dart |
| D3 | Location permissions if the app uses geolocation | not done, on purpose: the app has no geolocation plugin and sends fixed coordinates (finding). Owner decides on real GPS | documentation/driver-app-platforms.md | - |
| D4 | Still builds for web; tests and analyze green | done and tested | - | flutter build web OK, 45 tests, analyze clean |
| D5 | Android / iOS builds | not done: no Android SDK or Xcode in this container | - | parent session or a local machine |
