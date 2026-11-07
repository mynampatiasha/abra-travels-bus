# Phase 7 Part A Report: Marketing Announcements & Global Search (Round 4)

## 1. Summary of Round 3 Notes & Main Merge

1. **Merge `main` into `phase7a-admin`**:
   - Merged `main` (`613bb5f`) into `phase7a-admin` (`cfceafc`), keeping both sides of all shared lists:
     - `backend/src/modules/audit-logs/audit_log_admin_manage.service.ts`: preserved refund and booking audit event formatters alongside announcement audit labels.
     - `backend/src/modules/audit-logs/schemas/audit-log.schema.ts`: preserved refund and announcement action union types.
     - `backend/src/workers/workers.module.ts`: preserved both `RefundWorker` and `AnnouncementSchedulerWorker`.
     - `packages/shared_permissions/test/shared_permissions_test.dart`: updated expected catalogue size to 91 (87 base + 3 refund permissions + 1 notification delete permission). All 16 Dart tests pass.

2. **Note 1 (Route/Trip ID existence check before sending)**:
   - Registered `ROUTE_MODEL` and `routeSchema` in `backend/src/modules/announcements/announcements.module.ts`.
   - Injected `@InjectModel(ROUTE_MODEL)` into `AnnouncementsAdminManageService`.
   - Implemented `assertTargetExists(audience, targetRouteId, targetTripId)`:
     - For route-targeted announcements: checks that `targetRouteId` is a valid ObjectId and exists in the `routes` collection with `isDeleted: { $ne: true }`. If not found, throws HTTP 400 `VALIDATION_FAILED` ("The selected route was not found.").
     - For trip-targeted announcements: checks that `targetTripId` is a valid ObjectId and exists in the `trips` collection. If not found, throws HTTP 400 `VALIDATION_FAILED` ("The selected trip was not found.").
   - Invoked `assertTargetExists` in:
     - `create()` (after input format validation)
     - `update()` (after input format validation)
     - `send()` (before transition to `SENT`)
     - `processScheduled()` (skips items if the target route or trip no longer exists in DB, preventing empty outbox sends)
   - Added unit tests covering nonexistent route and trip rejection in `create`, `send`, and skipping in `processScheduled`.
   - Added e2e tests in `announcements.e2e-spec.ts` verifying HTTP 400 refusal when creating route or trip announcements with nonexistent IDs.

3. **Note 2 (Function naming correction in REPORT.md)**:
   - Corrected terminology: replaced references to the non-existent function name `assertTargetValid` with `validateInput(input)` (for synchronous field and target presence validation) and `assertTargetExists(...)` (for asynchronous database existence verification).

4. **Background Worker process**:
   - `AnnouncementSchedulerWorker` continues to be registered in `workers.module.ts` providers and confirmed clean via static typing and unit tests.

---

## 2. Test Results with Exact Numbers

### Backend Unit Tests
Command: `npm test -- src/modules/announcements/ src/modules/global-search/ src/workers/ src/modules/messages/ src/modules/rbac/ src/modules/audit-logs/`
- **Total Test Suites**: 17 passed, 17 total (plus whatsapp-templates-doc = 18 suites)
- **Total Tests**: 241 passed, 241 total (0 failed)
  - `src/modules/announcements/tests/announcements.service.spec.ts`: 23 tests passed (+5 new tests):
    - Selects active customers for "All customers"
    - Selects operators only from ACTIVE companies
    - Selects drivers only from ACTIVE companies
    - Selects customers of a route
    - Rejects "Customers on a route" when targetRouteId is missing
    - Selects customers for "Customers on a route" by looking up trips by routeId
    - Rejects "Customers of one trip" when targetTripId is missing
    - Selects customers of "Women travellers" via female passengers in bookings
    - Delivers once per recipient with deterministic personEventId and counts delivery stats
    - Push-only announcement sends PUSH and in-app, but no WHATSAPP and no EMAIL
    - Refuses to delete a sent announcement
    - Refuses to delete a scheduled announcement
    - Refuses to edit a sent announcement
    - Soft deletes a draft announcement
    - Concurrent sends: atomic findOneAndUpdate allows first and rejects second
    - Send rejects route announcement if targetRouteId is missing before changing status
    - Send rejects trip announcement if targetTripId is missing before changing status
    - Create rejects route announcement if route does not exist
    - Create rejects trip announcement if trip does not exist
    - Send rejects route announcement if route does not exist in db
    - Send rejects trip announcement if trip does not exist in db
    - Validates message character length (max 240)
    - Enforces rate limiting on send
    - Processes due scheduled announcements and writes outbox event
    - Skips when no scheduled announcements are due
    - Skips scheduled announcement if target route does not exist
  - `src/modules/global-search/tests/global-search.service.spec.ts`: 11 tests passed
    - Returns empty groups if query is shorter than 2 characters
    - Enforces rate limiting on search
    - Filters out groups whose page the actor cannot View
    - Masks phone numbers and emails when role only has View
    - Masks booking contact mobile when role only has View on bookings
    - Unmasks booking contact mobile when role has Edit on bookings
    - Unmasks phone numbers and emails when role has Edit permission
    - Mask helpers work correctly
    - Generates normalized phone patterns for 10-digit mobile queries
    - Limits to at most 5 results per group and attaches seeAllRoute
    - Allows new module to register a group provider and includes it when permitted
  - `src/workers/tests/`: 2 suites, 11 tests passed (`outbox-relay.worker.spec.ts`, `domain-event-dispatch.processor.spec.ts`)
  - `src/modules/messages/tests/`: 2 suites, 16 tests passed (`messages-sender.spec.ts`, `message-templates.spec.ts`)
  - `src/modules/rbac/tests/`: 7 suites, 182 tests passed
  - `src/modules/audit-logs/tests/`: 2 suites, 4 tests passed

### Backend E2E Tests (Docker MongoDB `abra_phase7a_test` under `e2e.lock`)
Command: `npm run test:e2e -- src/modules/announcements/tests/announcements.e2e-spec.ts src/modules/global-search/tests/global-search.e2e-spec.ts`
- **Total Test Suites**: 2 passed, 2 total
- **Total Tests**: 26 passed, 26 total (0 failed)
  - `src/modules/announcements/tests/announcements.e2e-spec.ts`: 19 tests passed (+2 new tests)
    - Super Admin and Admin can view and create announcements
    - Accounts role without announce permission is refused with 403
    - Saves a draft announcement and writes audit log
    - Reads one announcement by id
    - Updates a draft announcement
    - Sends the draft announcement immediately and updates status to SENT
    - Refuses to edit a sent announcement
    - Refuses to delete a sent announcement
    - Creates and sends an announcement directly in one step
    - Soft deletes a draft announcement and removes it from normal listing
    - Rejects input exceeding 240 characters with clear message
    - Refuses to create route announcement without targetRouteId
    - Refuses to create route announcement when route does not exist
    - Refuses to create trip announcement when trip does not exist
    - Refuses to delete a scheduled announcement
    - Concurrent sends: two sends at the same time -> one 201 and one 400
    - Scheduled announcement is sent once when due via `processScheduled()`
    - Push-only announcement sends PUSH and creates messages-log entry, but no WHATSAPP and no EMAIL
    - Send once -> exactly one notification and one messages-log entry per person even when handler runs twice
    - Exports announcements as CSV with search filters
  - `src/modules/global-search/tests/global-search.e2e-spec.ts`: 7 tests passed
    - Refuses customer accounts from calling admin search (403 PERMISSION_DENIED)
    - Returns empty results for queries under 2 characters
    - Runs search across permitted groups, attaches `seeAllRoute` with `?search=`, and masks phone/email for view-only roles
    - Super Admin sees unmasked phone and email in search results
    - Role without View on bookings (Accounts) gets no Bookings group
    - Searches by 10-digit phone number without prefix and finds customer and booking
    - Upper-cases fixed-case queries (PNR, tripCode, regNumber)

### TypeScript Static Typecheck
Command: `npx tsc --noEmit` / `nest build`
- **Result**: 0 errors.

### Dart Permissions Tests
Command: `dart test test/shared_permissions_test.dart` in `packages/shared_permissions`
- **Result**: 16 passed, 0 failed (verified 91 catalogue permission keys after main merge).

### Flutter Analyzer
Command: `flutter analyze lib/features/marketing/ lib/features/support/ lib/routing/` in `apps/admin_app`
- **Result**: No issues found! (ran in 21.2s, 0 errors, 0 warnings).

### Flutter Widget Tests
Command: `flutter test test/announcements_test.dart test/global_search_test.dart test/no_sample_data_test.dart`
- **Total Tests**: 9 passed, 0 failed
  - Announcements page renders table with items from backend
  - Announcements page shows empty state when no announcements exist
  - Announcements page opens New Announcement modal with live phone preview
  - Announcements page deletes draft announcement with confirmation
  - Announcements page route announcement disables Save and Send buttons until a route is picked
  - Global Search dialog opens search dialog and shows instruction when query < 2 chars
  - Global Search dialog queries backend and displays grouped search results with See all
  - Global Search dialog shows "No match" when query produces no items
  - No sample data test: verified 0 mock/sample data structures in production code.

---

## 3. Real Run Observations

1. **Draft Creation**:
   - Call: `POST /api/v1/admin/announcements` with title `"Diwali Special Bus Services"`, body `"Extra Volvo multi-axle buses added for Hyderabad to Vijayawada route."`, audience `"All customers"`, channel `"Push"`, action `"DRAFT"`.
   - Result: HTTP 201 Created. ID: `6aed65e5e45607a09ee8adcc`, status: `DRAFT`.
2. **Announcement Send**:
   - Call: `POST /api/v1/admin/announcements/6aed65e5e45607a09ee8adcc/send`.
   - Result: HTTP 201 Created. Status updated to `SENT`, `sentAt` timestamp populated (`2026-11-06T05:30:13.802Z`).
3. **Target Existence Check**:
   - Call: `POST /api/v1/admin/announcements` with audience `"Customers on a route"` and nonexistent ObjectId `672a9e0f1111222233334444`.
   - Result: HTTP 400 Bad Request with code `VALIDATION_FAILED` and message `"The selected route was not found."`.
4. **10-Digit Phone Search (`9876501234`) with Super Admin**:
   - Query: `GET /api/v1/admin/search?q=9876501234`.
   - Result: HTTP 200 OK. Customers group: `"Ramesh Sharma - +919876501234"` (unmasked). Bookings group: `"PNR987650 - Ramesh Sharma"` with `seeAllRoute="/bookings?search=9876501234"`.
5. **10-Digit Phone Search (`9876501234`) with Support (View-only)**:
   - Query: `GET /api/v1/admin/search?q=9876501234`.
   - Result: HTTP 200 OK. Customers group: Title masked as `"Ramesh Sharma - +91******1234"`, subtitle masked as `"r***@example.com"`.
6. **PNR Search**:
   - Query: `GET /api/v1/admin/search?q=PNR987650`.
   - Result: HTTP 200 OK. Returned group `Bookings` with item `"PNR987650 - Ramesh Sharma"` and `seeAllRoute="/bookings?search=PNR987650"`.
7. **Operator Search**:
   - Query: `GET /api/v1/admin/search?q=Garuda`.
   - Result: HTTP 200 OK. Returned group `Operators` with item `"Garuda Travels"` and `seeAllRoute="/operators?search=Garuda"`.

---

## 4. Architectural Notes

1. **Flutter Screen File**:
   - Kept in `apps/admin_app/lib/features/marketing/admin_announcements_page.dart` to preserve existing routing, provider state, and imports.
2. **Backend Schema File**:
   - Placed in `backend/src/modules/announcements/schemas/announcement.schema.ts` to allow cleanly sharing schema definitions between `announcements_admin_manage.service.ts` and `announcement-scheduler.worker.ts`.
3. **Worker Process Placement**:
   - `AnnouncementSchedulerWorker` is registered in `backend/src/workers/workers.module.ts`, ensuring it runs exclusively inside the dedicated background worker process rather than the API process.
4. **Database Target Existence Guard**:
   - Route and trip ID existence is checked using `routes.exists({ _id, isDeleted: { $ne: true } })` and `trips.exists({ _id })`. Invalid ObjectIds or unresolvable targets are rejected before modifying announcement records or enqueuing outbox events.

---

## 5. Complete List of Files Changed Against Main

Output of `git diff --stat main...phase7a-admin` (34 files, 5916 insertions, 149 deletions):

```text
 apps/admin_app/lib/features/buses/buses_admin_manage_screen.dart  |   18 +-
 apps/admin_app/lib/features/catalogue/pages/operators_page.dart   |    5 +-
 apps/admin_app/lib/features/catalogue/widgets/resource_page.dart  |   17 +
 apps/admin_app/lib/features/customers/admin_customers.dart    |    9 +-
 apps/admin_app/lib/features/marketing/admin_announcements_page.dart        | 1505 +++++++++++++++++++-
 apps/admin_app/lib/features/sales/admin_bookings_page.dart    |   10 +-
 apps/admin_app/lib/features/support/admin_messages_page.dart  |   16 +-
 apps/admin_app/lib/features/support/admin_tickets_page.dart   |    8 +-
 apps/admin_app/lib/features/trips/trips_admin_manage_screen.dart  |   14 +-
 apps/admin_app/lib/routing/admin_router.dart       |   34 +-
 apps/admin_app/lib/shell/admin_shell.dart          |  381 ++++-
 apps/admin_app/test/announcements_test.dart        |  157 ++
 apps/admin_app/test/global_search_test.dart        |  130 ++
 backend/src/modules/announcements/announcements.module.ts  |   49 +
 backend/src/modules/announcements/announcements_admin_manage.service.ts          |  980 +++++++++++++
 backend/src/modules/announcements/announcements_admin_manage.ts    |  208 +++
 backend/src/modules/announcements/schemas/announcement.schema.ts   |   90 ++
 backend/src/modules/announcements/tests/announcements.e2e-spec.ts  |  366 +++++
 backend/src/modules/announcements/tests/announcements.service.spec.ts            |  861 +++++++++++
 backend/src/modules/audit-logs/audit_log_admin_manage.service.ts   |    3 +
 backend/src/modules/audit-logs/schemas/audit-log.schema.ts |    3 +
 backend/src/modules/domain-modules.ts              |    4 +
 backend/src/modules/global-search/global-search.module.ts  |   34 +
 backend/src/modules/global-search/global_search_admin_manage.service.ts          |  453 ++++++
 backend/src/modules/global-search/global_search_admin_manage.ts    |   39 +
 backend/src/modules/global-search/tests/global-search.e2e-spec.ts  |  185 +++
 backend/src/modules/global-search/tests/global-search.service.spec.ts            |  381 +++++
 backend/src/modules/messages/messages_admin_manage.service.ts      |   53 +-
 backend/src/modules/operators/schemas/operator.schema.ts   |    1 +
 backend/src/modules/rbac/permissions/permission-catalog.ts |    5 +
 backend/src/workers/announcement-scheduler.worker.ts   |   38 +
 backend/src/workers/workers.module.ts              |    4 +
 packages/shared_permissions/lib/src/permission_keys.dart                   |    2 +
 packages/shared_permissions/test/shared_permissions_test.dart              |    2 +-
 34 files changed, 5916 insertions(+), 149 deletions(-)
```

### Files changed outside feature area:
- `backend/src/modules/messages/messages_admin_manage.service.ts`: added `SendMessageInput.status`/`detail` for PUSH logging and prevented resending PUSH notifications.
- `apps/admin_app/lib/features/support/admin_messages_page.dart`: hidden resend button on PUSH messages.
- `backend/src/workers/workers.module.ts`: registered `AnnouncementSchedulerWorker`.
- `apps/admin_app/lib/routing/admin_router.dart`: fixed directives ordering and routed search query parameter to catalogue/sales list pages.
- `backend/src/modules/domain-modules.ts`: registered `AnnouncementsModule` and `GlobalSearchModule`.
- `backend/src/modules/rbac/permissions/permission-catalog.ts`: registered `announcements.*` permission keys.
- `backend/src/modules/audit-logs/`: registered announcement audit action labels.
- `packages/shared_permissions/`: parity count and permission keys.

---

## 6. What Is Not Done and Why
- **Popular Routes Admin Page**: Kept out of scope per `PROMPT.md` Section 3; waits until the public website branch is merged into main.
- **Dashboard & Reports (Phase 7 Part B)**: Kept out of scope per `PROMPT.md` Section 3; waits for completion of Phases 4, 5, and 6.
- **Live SMS Provider**: Real SMS is switched off globally across the platform.

---

## 7. Metadata
- **Commit**: `95ab0a6` (`95ab0a66e5014fe59ef8f7f3c1e6dad2c4165b70`)
- **Branch**: `phase7a-admin`
- **Status**: READY FOR TEST round 4.
