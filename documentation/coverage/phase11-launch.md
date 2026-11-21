# Coverage: Phase 11 languages, hardening and launch (rule R13)

Source: master plan Part 4, Phase 11 ("All 8 languages reviewed by native speakers, load and security tests,
backup restore test, staging run, store release. Done when the acceptance criteria in the functional PDF are met
and signed off"), Appendix K (the 8 languages), seat-locking.md section 9 (concurrency tests), deployment.md
(backups), go-live-plan.md step 14.

Status words: **Done and tested**, **Built, not tested**, **Partly**, **Not done** (with the reason), **Owner**
(only the owner can do it; never faked).

## Languages (Appendix K)

| Item | Status | Proof / reason |
|---|---|---|
| The 8 languages (en, hi, te, kn, ta, ml, mr, bn) selectable in the shared picker, in their own script | Done and tested | `AbraLocaleConfig.priorityLanguages`; shared_localization and customer_app tests |
| Every Flutter app that uses the shared loader has a file per language | Done | admin, customer, shared already had 8; the client portal had only English: 7 empty files added (portal 90 tests pass) |
| Missing text shows English, placeholders must match English | Done and tested | shared_localization tests |
| Translation pack for translators: every English message of every app in one CSV | Done | `documentation/translations/abra-translation-pack.csv` (1,865 messages), made by `documentation/_tools/translation_pack.py export` |
| Loading the translators' work back without code, refusing a changed placeholder | Done and tested (by hand) | `translation_pack.py import <csv> [--dry-run]`; a row with a dropped placeholder was refused, a dry run wrote nothing |
| Translations of the 7 languages reviewed by native speakers | Owner | Nothing is machine translated (multilingual.md). Status today: 0 of 1,798 messages in every language; the driver app has 67 Telugu and 67 Hindi strings of unknown review status, marked "please review" in the pack |
| Driver app on the shared loader and all 8 languages | Not done | It has its own 3-language table (en, te, hi) and a 3-chip picker. Moving it to the shared ARB loader is a driver app change for after the translations arrive |
| Runtime translation overrides (`GET /translations`, admin translation editor) | Not done | The backend `translations` module is an empty placeholder. The CSV pack plus import covers the launch; an in-app editor is a later feature |
| Website locale routes (`/kn/...`, hreflang) | Not done | Needs translated website text first (Owner) |

## Load and concurrency (seat-locking.md section 9)

| Item | Status | Proof |
|---|---|---|
| Many customers on many seats of one trip at once: no seat held twice, counts equal seats | Done and tested | `src/tests/launch-concurrency.e2e-spec.ts`: 60 customers x 2 of 40 seats, all at once; 3 runs in a row |
| Same booking sent 20 times at once: one booking | Done and tested | same spec |
| Same payment webhook 10 times at once: one confirmation, one booking.confirmed | Done and tested | same spec |
| Customer and partner on the same seat: exactly one wins | Done and tested | partner-api e2e (Phase 10) |
| **Bug found and fixed:** under that load, holds and repeated bookings answered 500 (MongoDB write conflicts on the trip counters ran out of the 3 retries) | Done and tested | Seat holds now retry up to 6 times and a caller that still loses gets 409 SEAT_NOT_AVAILABLE (as seat-locking.md step 6 always said); a booking for the same hold returns the existing booking; any other transaction that runs out of retries answers 503 SERVICE_UNAVAILABLE with retryAfterSeconds, never a bare 500. The spec failed with 500s before the fix |
| Read load smoke: 600 seat-map reads, 60 at a time | Done and tested | p50 about 100 ms, p95 about 180 to 210 ms, p99 about 200 to 310 ms on the test container; no 5xx |
| k6 load test on staging (production-size data, 500 users) | Owner / not done | Needs the staging environment (deployment is the owner's). The spec above is the local smoke, not the staging figure |

## Security

| Item | Status | Proof |
|---|---|---|
| Backend dependencies: no high or critical advisory in production dependencies | Done | `npm audit fix` (within semver; package.json unchanged): 16 to 7, high 5 to 0 (zod, mongoose, @nestjs/platform-express, body-parser, multer updated). Left: 7 moderate (exceljs/uuid: the only fix is a breaking downgrade of exceljs; the uuid issue needs a caller-supplied buffer to v3/v5/v6, which the code does not do; gaxios, gcp-metadata, glob, minimatch, rimraf: transitive, no fix inside the allowed ranges) |
| **Website: Next.js 14.2.35 has 1 critical and 1 high advisory** (image optimizer DoS with remotePatterns, which the site uses; RSC DoS; request smuggling in rewrites; XSS; cache poisoning; postcss) | Not done: **launch blocker** | The only fix is Next 16 (React 19, async route params in 24 of 57 files). It needs its own PR re-run against the website's Playwright suite. The site must not be deployed on 14.x |
| Sign-in, sessions, MFA, token checks | Done and tested | authentication e2e suites (in the whole run) |
| Role and data-scope isolation (operator, partner, customer) | Done and tested | rbac, scope-probe and every phase's isolation e2e |
| Rate limits (search, OTP, partner keys) | Done and tested | trips search, OTP and partner e2e |
| Security headers, body size limit, CORS, error envelope without internals | Done and tested | `src/tests/http-application.e2e-spec.ts` |
| Signed webhooks in (payment gateway) and out (partners), replay protection | Done and tested | payments e2e, partner-api e2e |
| Secrets never in API answers after creation, logs or audit | Done and tested | partner-api e2e checks keys; authentication e2e checks tokens |
| Penetration test by a third party | Owner | Not something code can sign off |

## Backup and restore

| Item | Status | Proof |
|---|---|---|
| Restore drill: dump, restore into an empty database, every collection, document and index identical, money facts intact | Done and tested | `src/tests/backup-restore.e2e-spec.ts` with mongodump/mongorestore 100.x (installed for the drill); runbook `documentation/backup-restore.md` |
| Atlas continuous backup with point-in-time recovery switched on for production | Owner | A setting of the production Atlas project |

## Redis outage

| Item | Status | Proof |
|---|---|---|
| Redis down: readiness 503, liveness 200, events stay PENDING, everything recovers | Done and tested | `src/queues/tests/redis-outage.e2e-spec.ts`. It stops a Docker container; with no Docker here, a stand-in `docker` script stopped and started the real local redis-server (stop and start only), so the outage was real |

## Whole backend e2e run

| Item | Status | Proof |
|---|---|---|
| Every backend e2e suite against main plus every phase branch (this branch holds all of them) | Done and tested | 94 suites, 1,107 tests, all passed (12 batches of at most 8 plus the transaction-layer suite, a fresh mongod 7.0 replica set each); handoff/phase11/REPORT.md |

## Staging, stores, sign-off

| Item | Status | Reason |
|---|---|---|
| Staging run | Owner | No staging environment exists yet; deploys are the owner's |
| App store and Play store release | Owner | Store accounts, signing keys and listings |
| Acceptance criteria of the functional PDF signed off | Owner | |
| GST statement and rule C24 signed off by the accountant | Owner | Unchanged since Phase 6 |
| Razorpay live/test keys, Razorpay Route | Owner | |
| WhatsApp / Meta credentials | Owner | |

## Totals

35 rows: 18 done and tested, 3 done (files and tools, checked by hand), 4 not done (each with its reason; the
Next.js upgrade is a launch blocker), 10 for the owner (native-speaker review, staging and its k6 load test,
penetration test, Atlas backup setting, stores, sign-off, accountant, Razorpay, Meta).
