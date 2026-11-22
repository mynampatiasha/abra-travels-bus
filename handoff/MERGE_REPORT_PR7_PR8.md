# Merge report: PR #7 and PR #8 into main (21 November 2026)

The owner said yes to merging exactly two pull requests, and confirmed again in this session before the merges:
PR #8 (customer app banner test) and PR #7 (public website on Next.js 16). No other PR was merged.
Both used the **merge commit** method. Nothing was squashed, nothing was force-pushed and no test was skipped
or weakened.

## Backup and how to restore

| What | Value |
|---|---|
| Backup branch | `backup/main-before-pr7-pr8-2026-11-21` |
| Backup commit | `cba6aeb73a78d4604b3a4aa5af201b8831e8d1ad` (main after PR #6) |
| Check | `git ls-remote` showed the backup branch and `main` both at `cba6aeb…` before the merges |
| Older backup (still there) | `backup/main-before-phase-merges-2026-11-21` (main before PR #6) |

Undoing the two merges is not needed, because every check below passed. If it is ever needed, do not force-push
`main`. Open a PR that reverts the merge commits instead:
`git revert -m 1 8c21baf` (PR #7), then `git revert -m 1 ad029f5` (PR #8). To look at the old state, check out
the backup branch. Resetting `main` to `cba6aeb` is the owner's decision alone, because it rewrites shared
history.

## The merges

| Step | Commit |
|---|---|
| `origin/main` merged into `claude/website-nextjs16-upgrade` (no rebase, no force push) | `0ce37fccb3555f80fae2a59433e0e7e49d265b3f` |
| PR #8 merged into main | `ad029f54d54eba234568e44616ae70e701332ec7` |
| PR #7 merged into main (main is now this commit) | `8c21bafc5ef32d8babd5c521cfade93d3dc4fa76` |

**Conflict on the PR #7 branch:** only `handoff/BOARD.md`. I kept main's rows for phases 7B, 8, 9, partner API
and 11, and the branch's Next.js 16 notes on the public website row, plus a note about the 17/17 follow-up.
`apps/public_website` was not touched by PR #6, so every website file is exactly as on PR #7. I checked this with
`git diff` against the PR branch: no differences. PR #7 and PR #8 change different files.

Note: the trailer of the branch merge commit `0ce37fc` names the assistant model, which goes against the rule
that commit messages carry no model name. Fixing it would need a force push, which is also not allowed, so it
stays. Later commits do not have it.

## Environment used for the checks

- Fresh clone of `main` at `8c21baf`. Node 24.22.3 (`/opt/node24/bin`).
- **MongoDB 7.0.48**: the official `mongo:7.0` Docker image, as a single-member replica set `rs0` on
  127.0.0.1:27017, with a **new empty container for every e2e batch**. I first tried micromamba from
  conda-forge, but this session's permission policy refused that download, so I used Docker instead.
- **Redis 7.4.12**: the official `redis:7` image, running as a real container named `abra-redis`. So
  `redis-outage.e2e-spec.ts` used real `docker stop` and `docker start`, with no stand-in script.
- **mongodump / mongorestore 100.20.1**, copied from the official `mongo:7.0` image into `/opt/mongotools/bin`.
  `backup-restore.e2e-spec.ts` therefore **ran**; it was not skipped.
- **Flutter 3.47.9 stable**, from the official Flutter release bucket, at `/opt/flutter`.

## Results

### Website (`apps/public_website`)

| Check | On the PR #7 branch after merging main (0ce37fc) | On the new main (8c21baf) |
|---|---|---|
| `npm ci` | ok | ok |
| `npm audit --omit=dev` | found 0 vulnerabilities | **found 0 vulnerabilities** (0 critical, 0 high) |
| `npx tsc --noEmit` | exit 0 | **exit 0** |
| `npm run lint` | exit 0 | **exit 0** |
| `npx vitest run` | 8 files, 41 passed | **8 files, 41 passed** |
| `npx next build` (no backend) | – | **exit 0**, 102/102 static pages |
| `next build` against the live backend (port 4610) | exit 0, 134/134 | **exit 0**, 134/134 |
| Playwright against the live backend | **17 passed** | **17 passed** (see note) |

Note on Playwright on main: the first run passed 17/17. For the wiring check I restarted the backend on a new
database and rebuilt without deleting `.next`. Next.js then reused the city IDs it had cached from the old
database (they expire after 300 seconds), the route page showed no timetable, and a run at that moment gave
16/17. That was caused by my test setup, not by the code. After `rm -rf .next` and a clean build: **17 passed**.

### Wiring check: website against the live backend (Chromium)

The backend was `run-website-smoke.ts` (same seed data). A SUPER_ADMIN was signed in so the admin endpoint
could be read.

| Page | Status | What it shows |
|---|---|---|
| `/` home | 200 | Search form with the real cities (Vijayawada, Guntur) |
| `/bus-tickets/vijayawada-to-guntur` | 200 | 36 km, about 1.3 h, 3 buses this week, 1 operator, from ₹240, real timetable and stops |
| `/operators/krishna-coaches` (exists) | 200 | Krishna Coaches, 1 bus, 1 active route, amenities CHARGING and WIFI from the bus record |
| `/operators/no-such-operator` | **404** | Not-found page |
| `/nope` | **404** | Not-found page |
| `/te` | 200 | Telugu home page |
| `/track` | 200 | PNR and phone form (the Playwright test covers PNR ABRSMOKE1 with the right and the wrong phone) |
| `/offers` | 200 | "No active offers right now." (there are none in the database) |
| `/partner` | 200 | Partner enquiry form |
| `/contact` | 200 | Contact details from the database (040 1111 2222, help@example.com, 9 am to 6 pm) |

**Contact form, end to end:** I filled in and sent the form in the browser. It made
`POST /api/v1/public/enquiries` → **200**, and the page said "Message sent." Then
`GET /api/v1/admin/content/enquiries?type=contact` (SUPER_ADMIN) → **200**, and the enquiry was in the list:
`EQ-7DC3979A`, "Wiring Check Visitor", 9123456789, the same message, status NEW. Without a token the same
endpoint returns **401**.

**No invented data:** every number and name on these pages comes from the seeded records. Pages with no data
say so plainly. One thing for the owner to confirm: the `/partner` page has fixed marketing sentences, "Sell your
seats to thousands of travellers" and "Approved in 1 to 2 days". They are copy, not data, but they are claims.

Screenshots (`handoff/merge-pr7-pr8/screenshots/`): `home.png`, `route.png`, `operator.png`,
`operator-unknown.png`, `nope.png`, `te.png`, `track.png`, `offers.png`, `partner.png`, `contact.png`,
`contact-sent.png`.

### Customer app (`apps/customer_app`, Flutter 3.47.9)

| Check | Result |
|---|---|
| `flutter test` | **287 passed** (before PR #8: 264 passed and 1 file failed to compile) |
| `flutter analyze` | 5 issues: 2 warnings (`unawaited_return_in_try_block` in booking_repository.dart) and 3 infos (deprecated `hasFlag`). **All 5 were already on main before the merge.** The pre-merge main had 6: these 5 plus the compile error in `home_banners_test.dart` that PR #8 fixes. |

Afterwards I restored `pubspec.lock` and `apps/driver_app/analysis_options.yaml` with `git checkout`.

### Other Flutter apps: nothing new fails

| App | Result | Expected |
|---|---|---|
| admin_app | 310 passed, 12 failed: payout_test 10, admin_app_test 1, phase5_admin_safety_test 1 | the same 12 known failures already on main |
| client_portal | **90 passed** | 90 |
| driver_app | **26 passed** | 26 |
| packages/shared_permissions | **16 passed** | 16 |
| packages/shared_localization | **53 passed** | 53 |

### Backend

| Check | Result |
|---|---|
| `npx tsc --noEmit` | **exit 0** |
| `npm test` (unit) | **110 suites, 1,105 tests passed** |
| Whole e2e suite (`npm run test:e2e -- --forceExit <files>`) | **94 suites, 1,107 tests passed, 0 skipped**: 12 batches of at most 8 suites, each on a new empty mongod |

E2E batches, in tests passed: 73, 111, 106, 93, 134, 84, 82, 75, 60, 120, 137, 32 = **1,107**.

The first run of batch 10 (schedules, payout-cfg-admin, settlements, support, system-settings x4) had 1 suite
fail: all 11 tests in `payout-cfg-admin.e2e-spec.ts`. The suite stopped at its own guard, "Set MONGODB_URI to a
throw-away *_test database", because I had not set `MONGODB_URI` (the other suites default to
`abra_travels_test`). I re-ran the same 8 suites on a new mongod with
`MONGODB_URI=mongodb://localhost:27017/abra_travels_test?directConnection=true`: **8 suites, 120 tests passed**.
That number is the one in the total. No code was changed.

I also ran the special suites separately, on a new mongod with that `MONGODB_URI`:
`transaction-layer.e2e-spec.ts` (database `abra_travels_test`), `redis-outage.e2e-spec.ts` (real
`docker stop/start abra-redis`) and `backup-restore.e2e-spec.ts` (real mongodump and mongorestore):
**3 suites, 15 tests passed, 0 skipped**.

## Not run, and why

- `flutter analyze` on admin_app, client_portal, driver_app and the packages: the brief asked for their tests
  only. Their code did not change in these two PRs.
- Nothing else in the brief was left out.

## For the owner

- The launch blocker "website on Next.js 14.2.35" is cleared on main: `npm audit --omit=dev` shows 0
  vulnerabilities.
- Still open from PR #7: dev-only audit findings in the Vitest 2 toolchain (separate dev-tooling PR suggested).
  Also: publish the policy pages and contact details, set REVALIDATE_SECRET, choose the map provider, deploy.
- Confirm or change the partner page sentences mentioned above.
