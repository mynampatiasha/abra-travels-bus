# Phase 10 REPORT: partner API (and the admin Partners page)

Cloud session, 20 November 2026. Branch **`claude/phase10-partner-api`**, cut from `claude/phase8-client-portal`
(PR #4), which already holds Phases 7B, 8, 9 and the website (PRs #1 to #4). Merge those first; this PR then shows
only the partner work.

## What works now
1. **Signed partner API** under `/api/v1/partner/...` (api-architecture.md has the full contract). Each call carries
   X-Abra-Key, X-Abra-Timestamp (within 5 minutes), X-Abra-Nonce (used once) and an HMAC-SHA256 signature over
   timestamp, nonce, method, path and the body hash. Scopes per key, a rate limit per key, suspended partners refused,
   and every call (refused ones too) logged for 90 days.
2. **Partners book through the same code as customers.** The seat hold and booking code now has one entry for both
   (`lockFor`, `createFor`), so a partner and a customer can never hold or book the same seat. The e2e races a partner
   and a customer on four seats at once; each time exactly one wins and the other gets SEAT_NOT_AVAILABLE.
3. **Prepaid wallet.** Abra adds money after the partner pays (with the bank reference, audited). Confirm takes the
   amount, writes a `payments` row (gateway PARTNER_WALLET), books the seats and records booking.confirmed in one
   transaction. Too little money changes nothing; confirming twice charges once. Because the payment is a normal
   payment row, the admin dashboard, reports, operator settlements and refunds count partner sales like any other.
4. **Cancel and refund.** A partner cancels all seats or some; the seats go back on sale at once; the refund follows
   the slabs, waits for Abra's approval like every refund, then goes back into the wallet once (never twice, even if
   the refund worker runs again).
5. **Webhooks out** for booking.confirmed, booking.cancelled and refund.updated: signed with a per-webhook secret,
   one delivery per event, retried after 1m, 5m, 15m, 1h, 4h and 12h, then FAILED; admin can send it again. The body
   carries only the partner's own booking facts. The sender runs in the worker process.
6. **Admin** (Abra staff only): partners, wallet ledger and top-up, API keys (the secret is shown once and stored
   encrypted; rotate keeps the old key 24 hours; revoke stops it at once), webhooks, deliveries, and API calls of the
   last 24 hours. The admin app has a new **Partners** page (Sales group) on these endpoints; read-only roles see no
   change buttons.
7. Admin and operator booking lists now show the channel (MOBILE_APP or PARTNER_API).

## Problems found and fixed on the way
- Replay protection on the signature alone refused two genuine identical calls made in the same second; changed to a
  nonce in the signature (the standard way). The test that found it stays.
- Refused calls were logged without a partner, so a partner's monitoring hid its own bad signatures; the key id now
  links them.

## Tests (exact numbers, final code)
| Check | Result |
|---|---|
| backend `npx tsc --noEmit` | 0 errors; eslint on every new file: 0 errors (the 2 errors in payments_customer.service.ts and 1 in announcement-scheduler.worker.ts were already on the base branch) |
| backend `npm test` | **110 suites, 1105 tests, all passed** |
| new e2e `partners/tests/partner-api.e2e-spec.ts` | **8 tests passed**: admin and secret once, signatures (wrong, other secret, changed body, stale, replayed nonce, no nonce, scope), the customer-partner seat race, wallet confirm (exact debit, once, short wallet charges nothing), isolation, cancel and refund to wallet once plus signed webhooks with retry, rotate/revoke/suspend, rate limit and monitoring |
| e2e of every module whose code changed or depends on it (fresh mongod 7.0 replica set each batch) | inventory, bookings, payments, refunds, tickets, coupons: 8 suites / 77; feature-flags, audit-logs, trips, settlements, reports: 13 / 217; workers, events, http app, rbac, notifications: 11 / 98; after the last changes partners, bookings, settlements, reports: 8 / 90 and partners, bookings, inventory, refunds: 5 / 47. All passed |
| worker process | WorkerModule booted with the webhook worker (one-off boot test, passed, not kept) |
| admin_app | analyze: 16 issues (the same as the base branch); **310 passed + the same 12 known failures** (payout 10, admin_app_test 1, safety 1); new `partners_test.dart` 2 passed |
| client_portal, driver_app, customer_app, shared_permissions | not changed in this phase (no permission keys added; parity stays 108) |

## Coverage (R13): `documentation/coverage/phase10-partner.md`
**45 rows: 32 done and tested, 5 built not tested, 2 partly, 5 not done, 1 owner decision.**

## Not done and why
- **Partner app** (a 5th Flutter app for partner self-service): the master plan row for this phase says "backend
  only". Partners integrate by API; Abra staff manage them in the admin app. Whether a partner app is needed for launch is
  your decision.
- **Trip webhooks** (trip.delayed, trip.cancelled, bus.changed ...): trip events do not go through the outbox today,
  so they cannot be delivered reliably. A cancelled trip still reaches partners as booking.cancelled. Moving trip
  events to the outbox is listed for Phase 11.
- **Sandbox keys** need a separate staging deployment (Phase 11); **OAuth2 client credentials** not built (HMAC
  keys cover it).

## Owner actions
- Confirm the **partner payment model** (prepaid wallet built; alternatives: credit line, customer pays Abra) and
  whether partners get a **commission or discount** (today they pay the same price as a customer, without coupons).
- Decide whether partner refunds need Abra's approval (built: yes, like every refund) or go back automatically.
- Decide whether Abra sends WhatsApp/SMS tickets to a partner's travellers (today: no; the partner issues its own).
- Before going live: set `FIELD_ENCRYPTION_KEY` in production (it protects the key and webhook secrets; changing it
  later makes every partner key unusable until rotated).
