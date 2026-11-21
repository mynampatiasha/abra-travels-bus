# Phase 11 REPORT: languages, hardening, launch readiness, whole backend e2e run

Cloud session, 20 and 21 November 2026. Branch **`claude/phase11-launch-readiness`**, cut from
`claude/phase10-partner-api` (PR #5). That branch holds main plus every phase branch (PRs #1 to #5), so the whole
run below is "main plus all phase branches". Merge PRs #1 to #5 first.

## Whole backend e2e run (the one asked for)
Every `*.e2e-spec.ts` (94 suites), in batches of at most 8, each batch on a fresh mongod 7.0 replica set, after the
dependency update:

| Batch | Suites | Tests |
|---|---|---|
| 00 | 8 passed | 85 passed |
| 01 | 8 passed | 104 passed |
| 02 | 8 passed | 107 passed |
| 03 | 8 passed | 89 passed |
| 04 | 8 passed | 135 passed |
| 05 | 8 passed | 90 passed |
| 06 | 8 passed | 73 passed |
| 07 | 8 passed | 79 passed |
| 08 | 8 passed | 55 passed |
| 09 | 8 passed | 117 passed |
| 10 | 8 passed | 142 passed |
| 11 | 5 passed | 23 passed |
| transaction-layer (needs the database name abra_travels_test) | 1 passed | 8 passed |
| **Total** | **94 passed** | **1,107 passed, 0 failed, 0 skipped** |

How it was run, honestly:
- The Redis outage suite stops and starts a Docker container. There is no Docker in this environment, so a stand-in
  `docker` command stopped and started the real local redis-server (only `stop` and `start`); the outage was real.
- Batch 11 once kept Jest from exiting after all its tests had finished; the run uses `--forceExit`.
- An earlier attempt of the run (before the fixes below) found 2 real failures: the global search case and the
  concurrency 500s. Both are fixed and the run above is after the fixes.

Also: backend `tsc` 0 errors; `npm test` **110 suites, 1,105 tests passed**; client_portal **90 passed**.

## Problems found and fixed
1. **Under load, seat holds and repeated bookings answered 500.** 60 customers holding seats of one trip at once:
   MongoDB write conflicts on the trip's seat counters used up the 3 transaction retries and the request failed with
   INTERNAL_ERROR. Fixed: a hold now retries up to 6 times and a caller that still loses gets 409
   SEAT_NOT_AVAILABLE (what seat-locking.md step 6 always specified); the same hold booked by 20 requests at once
   gives every one of them the one booking; any other transaction that runs out of retries answers 503
   SERVICE_UNAVAILABLE with retryAfterSeconds, never a bare 500. Nothing was ever double-booked; the problem was the
   answer the customer saw.
2. **Global search test was wrong after Phase 7B** (my change): Accounts got Bookings View in 7B, as the plan's
   Appendix C says, and the test still expected Accounts to see no bookings. The test now uses an Accounts user with
   a DENY override. The same fix is pushed to the Phase 7B branch (PR #3).

## Built in this phase
- `src/tests/launch-concurrency.e2e-spec.ts`: 60 customers x 2 of 40 seats at once; the same booking 20 times at
  once; the same payment webhook 10 times at once; 600 seat-map reads, 60 at a time (p50 99 ms, p95 177 ms, p99
  185 ms in the full run; a local figure, not the staging load test). Passed 3 runs in a row plus the full run.
- `src/tests/backup-restore.e2e-spec.ts` and `documentation/backup-restore.md`: real records made through the API,
  mongodump (gzip archive), mongorestore into an empty database, every collection compared (document count, SHA-256
  of all documents, indexes), wallet balance equal to its ledger, one payment per booking.
- Languages: the client portal had only English, now has the 7 other language files like the other apps.
  `documentation/translations/abra-translation-pack.csv` holds all 1,865 messages for translators, and
  `documentation/_tools/translation_pack.py import` loads their work back, refusing a changed placeholder.
- Backend `npm audit fix` within the allowed versions: production advisories 16 to 7, **high 5 to 0**.

## Coverage (R13): `documentation/coverage/phase11-launch.md`
**35 rows: 18 done and tested, 3 done (checked by hand), 4 not done, 10 for the owner.**

## Not done and why
- **Launch blocker: the public website's Next.js 14.2.35** has a critical and a high advisory (image optimizer DoS
  with remotePatterns, which the site uses; RSC DoS; request smuggling; XSS; cache poisoning). The fix is Next 16
  (React 19, async route params in 24 of 57 files): its own PR, tested with the website's Playwright suite.
- Driver app still on its own 3-language table (en, te, hi); move it to the shared files when translations arrive.
- Runtime translation editor (`GET /translations`, admin editor): the backend module is an empty placeholder.
- Website locale routes: need translated text first.
- 7 moderate backend advisories left (reasons in the coverage file).

## Owner actions
Native-speaker translations of the 7 languages (and a review of the driver app's Telugu and Hindi); staging, the
k6 load test there and a penetration test; Atlas point-in-time backup on production; store releases; acceptance
sign-off; the accountant's GST statement and rule C24; Razorpay keys and Route; WhatsApp/Meta credentials; production
deploy.
