# Coverage: Phase 10 partner app and partner API (rule R13)

Sources: master plan Part 4, Phase 10 row "Partner app and partner API" (backend only: API clients, scopes,
signed requests, webhooks; done when partner and customer bookings cannot take the same seat),
api-architecture.md (Partner API, admin partners endpoints, webhooks out), database-architecture.md section 7,
architecture.md (partner_app), authentication.md (partner API, partner portal users).
The master plan's endpoint count for this row is "0 new / 0 existing", so the coverage tool has nothing to
match: every row below was checked by hand against the code and the e2e spec
`backend/src/modules/partners/tests/partner-api.e2e-spec.ts` (8 tests) and `apps/admin_app/test/partners_test.dart` (2 tests).

Status words: **Done and tested** (code plus a test that fails without it), **Built, not tested**, **Partly**, **Not done** (with the reason).

## Done when (master plan)

| Item | Status | Proof |
|---|---|---|
| Partner and customer bookings cannot take the same seat | Done and tested | e2e "a customer and a partner asking for the same seat at the same moment: exactly one wins, every time" (4 seats raced in parallel, then holds both ways). Both use `SeatLocksService.lockFor` (one conditional update per seat in a transaction). |

## Signed requests, keys, scopes

| Item | Status | Proof |
|---|---|---|
| API key id + secret, secret shown once, stored encrypted, never in lists or audit | Done and tested | e2e "admin: adds partners ..." checks list, stored row and audit_logs never contain the secret |
| HMAC-SHA256 signature over timestamp, nonce, method, path, body hash | Done and tested | e2e: wrong signature, another partner's secret, changed body after signing: 401 |
| Timestamp within 5 minutes | Done and tested | e2e: 10 minutes old: 401 |
| Replay protection (nonce once per key, TTL index) | Done and tested | e2e: same nonce twice: second 401; no nonce: 401 |
| Scopes per key (trip:read, booking:create, booking:read, booking:cancel, refund:read, webhook:manage) | Done and tested | e2e: key without webhook:manage: 403 SCOPE_MISSING |
| Rate limit per key per minute | Done and tested | e2e: limit 10, 11th call 429 RATE_LIMITED |
| Rotate (old key works 24 h), revoke (stops at once) | Done and tested | e2e "rotating keeps the old key working ..." |
| Suspended partner refused | Done and tested | e2e: 403 PERMISSION_DENIED, then works again after re-activation |
| Maintenance switch "partner" applies to /partner/* even without the X-Abra-App header | Built, not tested | `flags_admin_manage.service.ts` AvailabilityGuard; existing flags e2e still pass |
| OAuth2 client credentials (`POST /partner-auth/token`) | Not done | authentication.md lists it as an alternative; HMAC keys cover the need. Owner decision if a partner requires OAuth2. |
| SANDBOX vs LIVE keys (`api_clients.environment`) | Not done | A sandbox needs a separate deployment with its own trips and wallet; there is no staging yet (Phase 11). Every key is live. |

## Partner API endpoints

| Endpoint | Status | Proof |
|---|---|---|
| GET /partner/trips/search | Built, not tested | Calls the same `TripDiscoveryService.search` as the public search (covered by trip-search e2e); rate-limited per key |
| GET /partner/trips/:tripId/seats | Done and tested | e2e (20 seats) |
| POST /partner/seat-holds (+ Idempotency-Key) | Done and tested | e2e race and holds |
| POST /partner/seat-holds/:lockId/release | Built, not tested | `SeatLocksService.releaseFor`, shared with the customer release (seat-locks e2e) |
| POST /partner/bookings | Done and tested | e2e; coupons refused (400) |
| POST /partner/bookings/:id/confirm (wallet) | Done and tested | e2e: exact debit, seats BOOKED, one payment row PARTNER_WALLET, repeat charges once, one booking.confirmed event, seat counts equal booked seats; short wallet: 422, nothing charged, seat stays held |
| GET /partner/bookings, GET /partner/bookings/:id | Done and tested | e2e isolation: another partner 404, customer booking 404 |
| POST /partner/bookings/:id/cancel | Done and tested | e2e: seat back on sale, refund INITIATED (cancelledBy PARTNER) |
| GET /partner/bookings/:id/refunds | Done and tested | e2e |
| GET /partner/wallet | Done and tested | e2e: balance and DEBIT line |
| GET/POST /partner/webhooks, remove, deliveries | Done and tested (add), Built not tested (remove, deliveries list) | e2e adds the webhook through the partner API |
| GET /trips/:tripId/availability, GET /refunds/:refundId (old plan names) | Partly | Served as /partner/trips/:id/seats and /partner/bookings/:id/refunds |

## Wallet (payment model)

| Item | Status | Proof |
|---|---|---|
| Admin credit with bank reference, audited | Done and tested | e2e |
| Debit once per booking (unique ledger line) | Done and tested | e2e confirm twice |
| Refund back to the wallet after admin approval, once | Done and tested | e2e: approve, refund worker twice, balance +refund once, one REFUND line |
| Owner choice of model (prepaid wallet vs credit vs customer pays) | Owner decision | Prepaid wallet built (the plan's suggestion); listed under owner actions |

## Webhooks out

| Item | Status | Proof |
|---|---|---|
| booking.confirmed, booking.cancelled, refund.updated | Done and tested | e2e: delivered to a local server, signature verified with the whsec secret, partner payload has no contact phone |
| trip.delayed, trip.cancelled, trip.departed, trip.arrived (added later, contract C37) | Built, unit tested; e2e written, not yet run | partner-trip-webhooks.e2e-spec.ts, trip_webhook_events.spec.ts; see documentation/coverage/bus-import-trip-webhooks.md. bus.changed not built: no bus change of a published trip exists |
| One delivery per subscription and event | Done and tested | e2e handles every event twice; each type arrives once |
| Retries 1m, 5m, 15m, 1h, 4h, 12h, then FAILED | Done and tested (first retry) | e2e: 503, next try after more than 50 s; schedule constant `WEBHOOK_RETRY_MINUTES` |
| Admin retry | Done and tested | e2e and admin widget test |
| Worker in the worker process | Built, not tested in e2e | `PartnerWebhookWorker` every 15 s; WorkerModule boot checked once (temporary boot test, passed) |
| SSRF guard (https only and no private addresses in production) | Built, not tested | `checkWebhookUrl`; tests run outside production so they can use 127.0.0.1 |
| trip.updated, trip.delayed, trip.cancelled, bus.changed, seat.locked, seat.released, payment.success, payment.failed, tracking.updated | Not done | These are not on the outbox today (trip events go straight to the notification router), so they cannot be delivered at least once. Moving trip events to the outbox is a change to Phase 5 code; listed for Phase 11. A trip cancellation does reach partners as booking.cancelled (cancelledBy TRIP_CANCELLED). |

## Admin

| Item | Status | Proof |
|---|---|---|
| Partners list, add, edit, suspend/activate | Done and tested (list, add, suspend); Built not tested (edit) | e2e; duplicate email 409 |
| Wallet ledger, credit | Done and tested | e2e, widget test shows wallet |
| API keys list, make, rotate, revoke | Done and tested | e2e, widget test (secret shown once) |
| Webhooks list, add, remove; deliveries list, retry | Done and tested (add, list, retry); Built not tested (remove) | e2e |
| API monitoring (last 24 h by status, latest 50 calls; refused calls counted for the key's partner) | Done and tested | e2e: 429, 200 and 401 counted |
| Abra staff only, permission partners.*; operators and customers refused | Done and tested | e2e: operator 403, customer 403, signed out 401 |
| Admin app "Partners" page (Sales group) | Done and tested | `partners_test.dart`: data from the server, new key secret once, retry, read-only role sees no change buttons |

## Partner app and partner portal users

| Item | Status | Reason |
|---|---|---|
| partner_app (5th Flutter app: credentials, docs, usage, bookings, webhooks, settlements) | Not done | The master plan row for this phase says "backend only". Partners use the API; Abra staff run keys, wallet and webhooks from the admin app. A partner self-service app needs PARTNER_USER sign-in screens and is a separate build (owner decision whether it is needed for launch). |
| PARTNER_USER accounts (sign-in, OWN_PARTNER scope) | Partly | The user type, role and scope exist since Phase 2; no endpoint creates partner users yet (needed only with the partner app). |
| Partner settlements / partner commission | Not done | No partner commission rule is defined; partner bookings carry Abra's normal commission and the operator is settled as usual. Owner decision. |

## Totals

45 rows: 32 done and tested (in 4 of them a smaller part is only built), 5 built not tested, 2 partly, 5 not done (each with its reason above), 1 owner decision (the payment model).
