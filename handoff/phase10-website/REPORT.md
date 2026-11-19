# Phase 10 REPORT: public website (review, fixes, real data)

Cloud session, 19 November 2026. Branch **`claude/phase10-public-website`**, cut from `origin/public-website` (4444ceb, the earlier session's build, READY FOR TEST), with `origin/main` 0c3d061 merged in (clean, no conflicts).
Environment: Node 24.22.3, MongoDB 7.0 replica set (conda-forge, fresh data dir per e2e run), Redis 7, Flutter 3.47.9, Chromium from the environment.

## What works now
1. **Only real data.** The review against Appendix H and rule R7 found invented data almost everywhere the API had nothing to say, in the website and in its backend: three made-up trips on every search, made-up routes (560 km, 42 buses, Rs 650 on every real route), FAQs, travel guides, full legal texts, operators with ratings and reviews, offers (FIRST100), banners, support phone numbers, email and address, a GSTIN in the footer, five invented operators in the sitemap and a phone in the structured data. All of it is gone. When nothing is published the site shows plain empty states or a 404.
2. **Popular routes are counted live** from active routes and bookable trips of the next 7 days: distance and time from the routes, buses this week, and the lowest fare **as the customer pays it** (commission included, the same rule as search). The old code also **wrote its invented routes into the real database at start-up**; that is removed. Admin can pick and order routes in `popular_routes` (the admin page is Phase 7B).
3. **Track my bus** (H.5) now asks for the **PNR and the phone number** of the booking (`POST /public/track`). It shows the real trip, operator, bus type, status and the last GPS point the driver app sent, with a map link. A wrong phone gets exactly the same answer as an unknown PNR. Rate limited (20 per minute per address). Before, anyone could look up any PNR, and any 6-letter text showed an invented moving bus.
4. **Shared journey** reads Phase 5's real family view (`GET /public/share/:token`); an expired or unknown link says so.
5. **Contact us and Partner with us land in admin** (`POST /public/enquiries`, type contact or partner): stored in `website_enquiries`, an `enquiry.received` event gives staff with `content.read` a notice, and a new **Website enquiries** tab on admin's Help content page lists them with filters and Mark contacted / Close with a note (audited). Rate limited (10 per 10 minutes per address), with a honeypot. Before, contact messages were written as raw support tickets with a random customer id and racy numbers, errors were swallowed while the visitor read "sent", and partner enquiries were stored where no admin screen read them.
6. **The partner form no longer tells anyone whether an email is registered** (it answered "This email is already registered with us": account enumeration).
7. **Times are shown in India time** on every page. The server renders in UTC, so a 10:30 pm bus showed as 05:00 pm.
8. The CMS-to-website refresh secret has **no built-in default** any more (the route answers 503 until `REVALIDATE_SECRET` is set; header only; constant-time compare), and the backend does not call the website unless both `PUBLIC_WEBSITE_URL` and the secret are set.
9. Contact details gained **WhatsApp** and **emergency** fields in admin (Appendix A lists them); policy pages **refund** and **grievance** can now be written in admin (the website had routes for them).
10. CMS text renders as escaped plain paragraphs (a `<script>` in a page shows as text; checked in the browser). The support module is identical to main after the merge.

## Tests (exact numbers, final code)
| Check | Result |
|---|---|
| backend `npx tsc --noEmit` | 0 errors |
| backend `npm test`, 4 runs | 103 suites / 1023 tests; 2 runs all passed, 2 runs had the same 1 failure: `src/queues/tests/queue-registry.service.spec.ts` "F: repeated failed recoveries never hold more than one live instance per queue" (main's known flaky timing test, noted since Phase 6; passes on re-run) |
| backend eslint on content, popular-routes, event router | clean |
| backend e2e: content (3 files: website-public 16, website-enquiries 6, content-admin), live-tracking, women-safety, coupons, admin-banners, notifications, support, trips, commissions | **18 suites, 255 tests, all passed** (fresh mongod) |
| website `vitest run` | 8 files, **41 passed** |
| website `tsc --noEmit`, `next lint`, `next build` | clean, no warnings, build passes |
| website **Playwright against a live backend** (`backend/test-support/run-website-smoke.ts` on port 4610, site built against it) | **16 passed** (every page, Track with PNR and phone, Contact and Partner forms, 404s for unknown route, operator, guide and unpublished page) |
| browser smoke (same setup): Contact and Partner submitted in Chromium | both rows stored in `website_enquiries` with 2 `enquiry.received` events |
| admin_app `flutter analyze` / `flutter test` | 16 issues, the same as main / **291 passed, 12 failed**: the same 12 known failures as main (payout_test 10, admin_app_test 1, phase5_admin_safety_test 1); `content_test.dart` 9/9 incl. 2 new |

Regression tests that fail without the fix: the vitest and e2e "nothing is invented" cases (every list empty, every page 404 on an empty database), `india-time.spec.tsx`, the e2e "a wrong phone gets exactly the same answer", "the answer never says whether the email is known", "nothing was written to popular_routes at start-up".

## Coverage (R13): `documentation/coverage/phase10-website.md`
**66 items: 61 done and tested, 1 built not tested, 3 partly, 1 not done.** Built not tested: the revalidation secret change (no automated test). Partly: real Google indexing (needs production), side-by-side comparison with the demo page, an embedded map (needs the owner's map provider). Not done: an admin screen for travel guides (not in the plan; the owner decides).

## Owner actions
- Before launch, **publish** Terms, Privacy, About, Refund and Grievance and **save the contact details** in admin (Help content). Until then the site shows 404s for those pages and no contact numbers, on purpose.
- Set `REVALIDATE_SECRET` (website and backend) and `PUBLIC_WEBSITE_URL` (backend) in production.
- Choose the map provider and key for the website (now a link to OpenStreetMap).
- Production deploy and Google Search Console for indexing.
- Compare the pages with `prototypes/website_demo_model.html` in a browser.
- Decide whether travel guides need an admin screen.

## Master plan differences
- Plan `GET /public/routes/:slug` is served as `GET /popular-routes/:slug`; plan `GET /faqs` and `GET /pages/:slug` are Phase 4's `GET /content/faqs` and `GET /content/pages/:key`.
- New collection `website_enquiries` and event `enquiry.received` (the plan says enquiries land in admin but names no collection or event).
- `popular_routes` stores only the admin's choice and order (slug, priority, active); the numbers are always counted live.

## Files changed outside apps/public_website and the content module
`backend/src/modules/popular-routes/*` (rewritten: no seeding, live counts), `backend/src/modules/audit-logs` (appended `website.enquiry.updated` and its label; the guide actions came from the website branch), `backend/src/modules/notifications/event_router_core.ts` (appended the `enquiry.received` rule), `apps/admin_app/lib/features/support/admin_content_page.dart`, `content_api.dart` and `test/content_test.dart` (WhatsApp and emergency fields, Website enquiries tab), `backend/test-support/run-website-smoke.ts` (new), `documentation/environment-variables.md`, `.gitignore` (track `documentation/coverage`), `documentation/_tools/coverage_tool.py` (same as on the Phase 9 branch).

## How to repeat the live run
1. Fresh mongod 7.0 replica set and Redis.
2. `cd backend && MONGODB_URI=mongodb://localhost:27017/abra_website_smoke_test?directConnection=true TS_NODE_TRANSPILE_ONLY=1 npx ts-node -P tsconfig.json test-support/run-website-smoke.ts`
3. `cd apps/public_website && NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4610 API_BASE_URL=http://127.0.0.1:4610 npx next build && npx next start -p 3005` (build after the backend is up: route pages are pre-rendered).
4. `PW_CHROMIUM_PATH=<your chromium> npx playwright test`
