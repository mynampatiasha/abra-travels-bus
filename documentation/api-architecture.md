# API Architecture

## 1. Conventions

- Base path `/api/v1`. Partner API under `/partner/v1` (same services, different guard and response shaping).
- JSON, camelCase fields, ISO-8601 UTC times, money as integer paise plus `currency: "INR"`.
- Success envelope: `{ "success": true, "data": ..., "meta": { "requestId", "page", "pageSize", "total" } }`.
- Error envelope: `{ "success": false, "error": { "code": "SEAT_NOT_AVAILABLE", "message": "...", "details": {...}, "requestId": "..." } }`. Messages are translated using `Accept-Language`.
- Pagination: `?page=1&pageSize=20` (max 100); cursor pagination for logs and events.
- Every mutating transactional endpoint accepts `Idempotency-Key`. Required for seat locks, bookings, payment orders, cancellations and refunds.
- Validation with zod DTOs; unknown fields rejected; request body limit 1 MB (uploads use pre-signed URLs).
- Rate limits (Redis sliding window): anonymous search 60/min/IP, OTP 3/15 min, seat lock 20/min/user, partner per `api_clients.rateLimitPerMinute`.
- Every endpoint in Swagger lists its required permission or scope and idempotency behaviour.

## 2. Error codes (selection)

`VALIDATION_FAILED 400` · `UNAUTHENTICATED 401` · `TOKEN_EXPIRED 401` · `PERMISSIONS_CHANGED 401` · `PERMISSION_DENIED 403` · `SCOPE_MISSING 403` · `RESOURCE_NOT_FOUND 404` · `SEAT_NOT_AVAILABLE 409` · `SEAT_LOCK_EXPIRED 409` · `INVALID_STATE_TRANSITION 409` · `IDEMPOTENCY_KEY_REUSED 422` · `COUPON_INVALID 422` · `COUPON_USAGE_EXCEEDED 422` · `PAYMENT_AMOUNT_MISMATCH 422` · `RATE_LIMITED 429` · `PAYMENT_PROVIDER_UNAVAILABLE 502` · `SERVICE_UNAVAILABLE 503` · `MAINTENANCE_MODE 503`.

## 3. Endpoint map

Permission shown in brackets. `public` = no login. `me` = customer ownership.

### Public / customer

```
GET  /cities?query=                                   public
GET  /popular-routes                                  public
GET  /banners?placement=HOME_HERO                     public (only active + within dates)
POST /banners/:bannerId/events                        public  { type: IMPRESSION|CLICK }
GET  /offers                                          public
GET  /content/:slug                                   public
GET  /trips/search?from=&to=&date=&passengers=        public  filters + sort + pagination (discovery.md)
GET  /trips/search/filters?from=&to=&date=            public  filter values with counts
GET  /trips/:tripId                                   public  bus, route, points, amenities, policy
GET  /trips/:tripId/seat-map                          public  live seat states from master inventory (no PII)
POST /trips/:tripId/seat-locks                        customer  Idempotency-Key
DELETE /seat-locks/:lockId                            owner
POST /bookings                                        customer  { lockId, passengers[], contact, couponCode? }  Idempotency-Key
POST /bookings/:bookingId/coupon                      owner   validate + apply
POST /payments/orders                                 owner   { bookingId } → gateway order
POST /payments/:paymentId/client-callback             owner   triggers server verification only
GET  /bookings/:bookingId                             owner
GET  /me/bookings?status=upcoming|completed|cancelled me
GET  /bookings/:bookingId/cancellation-quote          owner   refund preview per seat
POST /bookings/:bookingId/cancel                      owner   { bookingSeatIds[] }  Idempotency-Key
GET  /tickets/:ticketId  /tickets/:ticketId/pdf       owner
POST /tickets/:ticketId/share                         owner   { channel: EMAIL|WHATSAPP|SMS }
POST /tickets/lookup                                  public  { pnr, phone } rate limited
GET  /trips/:tripId/live-status                       owner of booking on trip, or share-link token
GET/PUT /me/profile  /me/saved-passengers  /me/notification-preferences  /me/emergency-contacts
POST /safety/sos                                      me      { bookingId?, location? }
POST /safety/incidents                                me
POST /safety/trip-shares                              me      → share link
POST /support/tickets   GET /me/support/tickets        me
POST /assistant/chat  /assistant/chat/stream (SSE)   me      AI assistant (see ai-assistant.md)
POST /assistant/actions/:id/confirm|decline           me      a proposed change; confirm calls the normal service
POST /assistant/messages/:turnId/feedback             me      thumbs up or down
GET /assistant/status  /assistant/inbox  POST /assistant/inbox/:id/read  DELETE /assistant/sessions/:id   me
POST /assistant/speech/transcribe|synthesize          me      server speech, off unless set up (503)
GET /admin/assistant/insights                         staff, settings.read
```

### Catalogue management (implemented; see catalogue-management.md)

```
/catalogue/cities  /catalogue/bus-types  /catalogue/operators  /catalogue/locations
/catalogue/buses  /catalogue/routes  /catalogue/trips  (+ /publish, /cancel)
```

The operator and admin sections below are the original design; where they overlap with the catalogue (buses, routes, trips, operators) the `/catalogue/...` paths above are what exists.

### Operator (all filtered by data scope)

```
GET/POST/PUT  /operator/profile                         [operators.update]
GET/POST/PUT/DELETE /operator/staff                     [operator-staff.*]
GET/POST/PUT/DELETE /buses                              [buses.*]
GET/POST /seat-layouts   POST /seat-layouts/:id/versions  [seat-layouts.*]
GET/POST/PUT/DELETE /routes  /routes/:id/stops  /routes/:id/points   [routes.*]
GET/POST/PUT/DELETE /schedules                          [schedules.*]
POST /schedules/:id/generate-trips                      [trips.create]
GET/POST/PUT /trips                                     [trips.*]
POST /trips/:tripId/publish                             [trips.publish]
POST /trips/:tripId/status                              [trip-operations.update]  SCHEDULED→BOARDING...
POST /trips/:tripId/delay                               [trip-operations.update]
POST /trips/:tripId/change-bus                          [trips.update]  preview + confirm, seat mapping
POST /trips/:tripId/cancel                              [trips.cancel]  reason required
GET  /trips/:tripId/inventory                           [inventory.read]
POST /trips/:tripId/inventory/block | unblock           [inventory.block|unblock]
GET/POST /fare-rule-sets  POST /fare-rule-sets/:id/versions   [fares.*]
GET  /bookings?pnr=&phone=&tripId=&status=              [bookings.read]
POST /counter-bookings                                  [bookings.create]
GET  /trips/:tripId/manifest  /manifest.pdf  /manifest.csv   [manifests.read|export]
GET  /settlements  /settlements/:id                     [settlements.read]
GET  /reports/:reportKey  /reports/:reportKey/export    [reports.read|export]
GET  /dashboard/operator                                [dashboard.read]
```

### Driver / conductor

```
GET  /driver/trips?date=today                           [manifests.read]  assigned trips only
GET  /driver/trips/:tripId/manifest                     [manifests.read]
POST /driver/check-ins                                  [check-in.verify]  { qrToken | pnr+seat }
POST /driver/trips/:tripId/status | /delay              [trip-operations.update]
WS   /tracking  event: location.update                  [trip-operations.update]
POST /driver/sos                                        driver
```

### Admin (platform)

```
GET/POST/PUT /operators   POST /operators/:id/approve|reject|suspend|activate   [operators.*]
GET  /admin/trips   /admin/trips/:tripId/timeline        [trips.read]
GET  /admin/inventory/:tripId                            [inventory.read]  seat, state, lock, booking, channel, partner, last change
GET  /admin/bookings  /admin/bookings/:id (timeline, payments, refunds, notifications, API events, audit)   [bookings.read]
GET  /admin/customers                                    [customers.read]
GET  /admin/payments   POST /admin/payments/:id/reconcile   [payments.read|verify]
GET/POST /admin/refunds   POST /admin/refunds/:id/approve|reject   [refunds.*]
GET/POST/PUT /admin/partners  /admin/api-clients  POST /admin/api-clients/:id/rotate  [partners.*, api-clients.*]
GET  /admin/api-monitoring                               [api-monitoring.read]
GET  /admin/webhook-deliveries  POST /admin/webhook-deliveries/:id/retry   [webhooks.*]
GET/POST/PUT /admin/commission-rules                     [commissions.manage]
POST /admin/settlements/generate   POST /admin/settlements/:id/approve|mark-paid   [settlements.*]
CRUD /admin/banners  POST /admin/banners/:id/publish|unpublish|duplicate|archive   GET /admin/banners/:id/analytics
CRUD /admin/offers  /admin/coupons  /admin/content  /admin/popular-routes
CRUD /admin/notification-templates   GET /admin/notifications
CRUD /admin/languages  /admin/translations
GET  /admin/safety/incidents   POST /admin/safety/incidents/:id/acknowledge|escalate|resolve   [safety.*]
GET  /admin/tracking/live                                [tracking.read]
CRUD /users  /roles  + permission endpoints (see authorization.md)
GET  /admin/audit-logs                                   [audit-logs.read]
GET/PUT /admin/settings  /admin/feature-flags  /admin/maintenance
GET  /admin/search?q=                                    global search (PNR, booking, phone, email, bus, operator, trip)
GET  /dashboard/admin                                    [dashboard.read]
```

### Partner API (`/api/v1/partner/...`, scopes) — built in Phase 10

Every call is signed with the key's secret (no user sign-in):

```
X-Abra-Key:       abk_<24 hex>              the public key id
X-Abra-Timestamp: <unix seconds>            refused when more than 5 minutes off
X-Abra-Nonce:     <16-64 of A-Z a-z 0-9 - _> new for every request; a nonce is accepted once per key
X-Abra-Signature: sha256=<hex HMAC-SHA256(secret, timestamp \n nonce \n METHOD \n path-with-query \n sha256hex(body bytes))>
```

The path is the full path as sent (for example `/api/v1/partner/trips/search?from=...`). A missing, wrong,
stale or replayed signature, a revoked key and an unknown key all answer the same `401 UNAUTHENTICATED`; a
suspended partner answers `403 PERMISSION_DENIED`; a key without the endpoint's scope answers
`403 SCOPE_MISSING`; over the key's `rateLimitPerMinute` answers `429 RATE_LIMITED`. Every call (refused ones
included) is written to `api_request_logs` (kept 90 days).

```
GET  /partner/trips/search                     trip:read        same query and answer as GET /trips/search
GET  /partner/trips/:tripId/seats              trip:read        the seat map
POST /partner/seat-holds                       booking:create   Idempotency-Key; {tripId, seatIds, boardingPointId?, droppingPointId?}
POST /partner/seat-holds/:lockId/release       booking:create
POST /partner/bookings                         booking:create   one booking per hold (sending it again returns it)
POST /partner/bookings/:bookingId/confirm      booking:create   pays from the prepaid wallet and confirms in one transaction
GET  /partner/bookings  /partner/bookings/:id  booking:read     own bookings only (another partner's answers 404)
POST /partner/bookings/:bookingId/cancel       booking:cancel   {seatIds?, reason}; refund by the slabs, back to the wallet once Abra approves it
GET  /partner/bookings/:bookingId/refunds      refund:read
GET  /partner/wallet                           booking:read     balance and the latest 100 ledger lines
GET/POST /partner/webhooks  POST /partner/webhooks/:id/remove  GET /partner/webhook-deliveries   webhook:manage
```

Partner bookings go through the same `SeatLocksService.lockFor` and `BookingsCustomerService.createFor` as
customers (one conditional update per seat), so a partner and a customer can never hold or book the same seat.
A partner booking stores `customerId = partnerId`, `partnerId` and `channel: PARTNER_API`; coupons are refused.

Payment model built: **prepaid wallet** (`partners.walletBalancePaise` and the `partner_wallet_entries` ledger:
CREDIT by admin with the bank reference, DEBIT per confirmed booking, REFUND per approved refund; unique per booking
and per refund, so a retry never charges or credits twice). The confirmed booking also gets a `payments` row with
`gateway: PARTNER_WALLET`, so settlements, reports and refunds treat it like any paid booking. Confirming this model
(versus a credit line or customer-pays-Abra) and any partner commission remain the owner's decision.

Admin (Abra staff only, PlatformStaffOnlyGuard; `partners.read` / `partners.create` / `partners.update`; every change audited):

```
GET/POST /admin/partners   GET/PUT /admin/partners/:id   POST /admin/partners/:id/status
GET /admin/partners/:id/wallet   POST /admin/partners/:id/wallet/credit
GET/POST /admin/partners/:id/api-clients   POST /admin/api-clients/:id/rotate   POST /admin/api-clients/:id/revoke
GET/POST /admin/partners/:id/webhooks   POST /admin/partner-webhooks/:id/remove
GET /admin/webhook-deliveries   POST /admin/webhook-deliveries/:id/retry   GET /admin/api-monitoring
```

A key's secret (and a webhook's signing secret) is in the answer that made it and nowhere else; it is stored
encrypted (FIELD_ENCRYPTION_KEY) because the server must recompute the signature. A rotated key keeps working for
24 hours.

### Webhooks in

```
POST /webhooks/payments/:gateway          signature verified, raw body preserved
POST /webhooks/whatsapp/:provider         signature verified
POST /webhooks/sms/:provider/delivery
```

### Webhooks out (to partners)

Headers: `X-Abra-Event-Id`, `X-Abra-Event-Type`, `X-Abra-Timestamp`, `X-Abra-Signature: sha256=HMAC(secret, timestamp + "." + body)`. Partners must reject timestamps older than 5 minutes. Body: `{ id, type, createdAt, data }` where `data` is the partner's own booking (bookingId, pnr, status, tripId, amountPaise, currency, activeSeatIds, cancelledSeatIds, refundId?) — never Abra's internal message texts. One delivery per subscription and event (unique), retried after 1m, 5m, 15m, 1h, 4h, 12h, then `FAILED`; admin can send it again. https only in production, and never to a private-network address.

Events built in Phase 10: `booking.confirmed`, `booking.cancelled`, `refund.updated`.

Trip events (contract C37): `trip.delayed`, `trip.cancelled`, `trip.departed`, `trip.arrived`. They are recorded on the outbox in the transaction of the trip change, with the trip's partner bookings (ids only). A partner that subscribed and has bookings in CONFIRMED, PARTIALLY_CANCELLED or COMPLETED on the trip gets one delivery whose `data` is `{ tripId, status, departureAt, bookingIds, delayMinutes?, expectedArrivalAt?, cancelledAt?, departedAt?, arrivedAt? }`. `bookingIds` holds only that partner's bookings. Nothing about other partners' or customers' bookings is sent, and neither are the operator's or driver's own words (the delay reason).

Not built yet: `bus.changed` (nothing changes the bus of a published trip today), `trip.updated, seat.locked, seat.released, payment.success, payment.failed, tracking.updated`.

## 4. Real-time (Socket.IO)

Namespaces: `/tracking` (rooms `trip:{tripId}`), `/inventory` (room `trip:{tripId}` → "seat map changed, refetch"), `/admin-alerts`. Sockets authenticate with the access token on connect; room joins are permission and ownership checked. Sockets push **hints**; clients always re-read authoritative state over REST before acting.
