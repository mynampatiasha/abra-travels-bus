# Coverage: Phase 10, public website

Rule R13. Scope: master plan Part 4 Phase 10 (lines 547-565, the website half), Appendix H in full (3844-3958), Appendix A rows for the website's data (pages, faqs, contact, popular), Appendix B (the new enquiry notice), and the S11 brief in `documentation/five-day-plan-and-session-prompts.md` section 7.6 (real tracking and sharing, CMS text as escaped plain paragraphs, support change identical to main).
Branch `claude/phase10-public-website` (from `public-website` 4444ceb, main 0c3d061 merged in). Updated 19 November 2026.
Status words: done and tested / built, not yet tested / partly / not done. Section 2 comes from `documentation/_tools/coverage_tool.py` (command at the end).

## 1. Feature row, test checklist, data, events, the S11 brief and the review findings (by hand)

| # | item | plan line | status | built in | test that proves it |
|---|---|---|---|---|---|
| F1 | Feature: Public website: Next.js pages with SEO; partner and contact enquiries land in admin | 557 | done and tested | apps/public_website; backend content/website_public*.ts; admin_app Help content, Website enquiries tab | vitest 41, Playwright 16 (live backend), website-public and website-enquiries e2e, admin_app content_test 9 |
| F2 | Done when: route pages are indexed and booking opens in the customer app | 553 | partly: route pages are server-rendered with JSON-LD and listed in the sitemap; "Book in app" and "Continue in Customer App" open the customer app link. Real indexing needs the production deploy and Search Console (owner) | route-view.tsx, sitemap.ts, booking-app-links.ts | Playwright route and search tests; seo-and-sitemap.spec.ts |
| T1 | Checklist: Website, Partner with us: Send | 562 | done and tested | partner-view.tsx -> POST /public/enquiries (partner) | Playwright Flow 3; e2e "partner: stored once per open email"; browser smoke: row stored with its event |
| T2 | Checklist: Website, Contact us: Send | 563 | done and tested | contact-view.tsx -> POST /public/enquiries (contact) | Playwright Flow 2; e2e "contact: stored, admin notice event" |
| T3 | Checklist: Website, About, Terms, Privacy: Open | 564 | done and tested (a published page opens; an unpublished one is a 404, never invented text) | legal-view.tsx -> GET /content/pages/:key | Playwright "Published Terms render as plain text; an unpublished page is a 404"; vitest LegalView |
| T4 | "Looks the same as the demo page" (prototypes/website_demo_model.html) | H rule | partly: the CSS and layout are the earlier session's copy of the demo; not compared side by side in this session | app/globals.css | none (no side-by-side comparison) |
| A1 | Collection pages `cms_pages` (keys terms, privacy, about, refund, grievance) | 803 | done and tested (refund and grievance added so admin can publish them) | content_admin_manage.service.ts PAGE_KEYS | content-admin.e2e-spec.ts "lists all five pages" |
| A2 | Collection faqs | 802 | done and tested | content service | e2e; Playwright Help |
| A3 | Collection contact (phone, WhatsApp, email, hours, emergency) | 804 | done and tested (WhatsApp and emergency added as admin fields; nothing invented when empty) | content service; admin_content_page.dart | e2e "contact details are empty until admin saves them"; admin_app content_test |
| A4 | Collection popular `popular_routes` (ordered routes; numbers counted live) | 807 | done and tested for reading and ordering; the admin page that edits the order belongs to Phase 7B (Appendix D popular) | popular-routes module | e2e "admin curation picks and orders the list" |
| A5 | New collection `website_enquiries` (contact and partner; not in Appendix A) | 3933, 3945 | done and tested | website_public.service.ts | website-enquiries.e2e-spec.ts |
| B1 | New event `enquiry.received` -> admin notice "New website message" or "New partner enquiry" (not in Appendix B; the plan says enquiries land in admin) | 557 | done and tested (outbox row; router rule) | event_router_core.ts | e2e checks the outbox payload |
| S1 | S11: replace the temporary track/:pnr data with real tracking | 7.6 | done and tested: POST /public/track with PNR and phone (H.5): the real trip, operator and last GPS point; a wrong phone answers exactly like an unknown PNR | website_public.service.ts track() | e2e Track section; Playwright Track |
| S2 | S11: replace the temporary shared-journey/:token data with real sharing | 7.6 | done and tested: the page reads Phase 5's GET /public/share/:token | shared-journey-view.tsx | vitest; Playwright; e2e |
| S3 | S11: render CMS text as escaped plain paragraphs, never HTML | 7.6 | done and tested | components/plain-text-body.tsx | plain-text-body.spec.tsx; Playwright "script stays plain text" |
| S4 | S11: the website session's support change identical to main | 7.6 | done and tested: after the merge `git diff origin/main -- backend/src/modules/support` is empty | - | git diff |
| R1 | Review finding: invented data whenever the API was empty (fake trips in search, routes, FAQs, guides, legal text, operators with ratings, offers, banners, support numbers, a GSTIN, sitemap operators, a phone in JSON-LD) | R7 | done and tested: all removed; empty lists and 404s instead | api-client.ts, views, footer, sitemap, seo builder, content service | vitest "nothing published yet"; e2e "with an empty database nothing is invented"; Playwright |
| R2 | Review finding: the popular-routes module wrote invented rows into the real database at start-up | R7 | done and tested: no seeding; counted from active routes and bookable trips of the next 7 days; fare = what the customer pays (commission included) | popular-routes.service.ts | e2e "nothing was written to popular_routes at start-up", "counted from active routes" |
| R3 | Review finding: track by PNR alone showed any booking's trip, and invented a moving bus for any 6-letter text | H.5 | done and tested (S1) | | |
| R4 | Review finding: the contact form wrote raw support tickets with a random customer id and racy numbers, and swallowed errors while saying "sent" | 3933 | done and tested: website_enquiries with a real error path and the admin tab | | |
| R5 | Review finding: the partner form told anyone whether an email was registered (account enumeration) | security | done and tested: the same answer always | | e2e "the answer never says whether the email is known" |
| R6 | Review finding: the revalidation secret had a hard-coded default and was accepted in the URL | security | built, not yet tested: no default (503 when unset), header only, constant-time compare; the backend skips the call when unset | app/api/revalidate/route.ts; content service | no automated test |
| R7 | Review finding: times shown in the server's UTC (a 10:30 pm bus showed 05:00 pm) | - | done and tested | route-schedule-summary.tsx and 4 views | india-time.spec.tsx; Playwright route page |
| R8 | Rate limits on the public form and track endpoints | Part 5 | done and tested (10 enquiries per 10 minutes and 20 tracks per minute, per address) | website_public.service.ts | e2e "rate limited per visitor" |
| O1 | Admin screen for travel guides (the website reads them; admin API exists) | not in plan | not done: the owner decides whether guides need an admin screen | | |
| O2 | Map on Track and the shared journey | H.5 | partly: the real last position with an OpenStreetMap link; an embedded map needs the owner's map provider and key | live-position.tsx | Playwright |

## 2. Every row of Appendix H (generated)

| # | item | plan line | endpoint | status | built in | e2e test |
|---|---|---|---|---|---|---|
| 1 | H.1 Home: Feature / phase / Public website / Phase 10 | 3854 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 2 | H.1 Home: Files / `website_public_page.tsx`, `website_public.ts`, `website_public.service.ts` | 3855 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 3 | H.1 Home: On the screen / Header (logo, language, menu), search box with Swap and Search, banners, offers, popular route | 3856 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 4 | H.1 Home: Search / Opens results and hands over to the customer app to book | 3860 | GET /trips/search | done and tested | backend/src/modules/trips/controllers/trip-discovery.controller.ts | catalogue-publishing.e2e-spec.ts |
| 5 | H.1 Home: Search / Opens results and hands over to the customer app to book | 3860 | GET /cities | done and tested | backend/src/modules/cities/controllers/cities.controller.ts | trip-catalogue.e2e-spec.ts |
| 6 | H.1 Home: Banners / offers / popular routes / Public lists | 3861 | GET /banners | done and tested | backend/src/modules/admin-banners/admin-banners.controller.ts | flags.e2e-spec.ts |
| 7 | H.1 Home: Banners / offers / popular routes / Public lists | 3861 | GET /offers | done and tested | backend/src/modules/coupons/coupons.ts | coupons.e2e-spec.ts |
| 8 | H.1 Home: Banners / offers / popular routes / Public lists | 3861 | GET /popular-routes | done and tested | backend/src/modules/popular-routes/controllers/popular-routes.controller.ts | website-public.e2e-spec.ts |
| 9 | H.2 Search results: Feature / phase / Public website / Phase 10 | 3867 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 10 | H.2 Search results: Files / `website_public_page.tsx`, `website_public.ts`, `website_public.service.ts` | 3868 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 11 | H.2 Search results: On the screen / Trips for the route with price from, Book in app. | 3869 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 12 | H.2 Search results: Book in app / Deep link to the customer app | 3873 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 13 | H.3 Popular routes: Feature / phase / Public website / Phase 10 | 3879 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 14 | H.3 Popular routes: Files / `website_public_page.tsx`, `website_public.ts`, `website_public.service.ts` | 3880 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 15 | H.3 Popular routes: On the screen / Route pages for search engines. | 3881 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 16 | H.3 Popular routes: Route page / Server-rendered page with structured data | 3885 | GET /public/routes/:slug | done and tested at GET /popular-routes/:slug (master plan difference: the route page data lives in the popular-routes module; website-public.e2e-spec.ts) |  |  |
| 17 | H.4 Offers: Feature / phase / Public website / Phase 10 | 3891 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 18 | H.4 Offers: Files / `website_public_page.tsx`, `website_public.ts`, `website_public.service.ts` | 3892 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 19 | H.4 Offers: On the screen / Offer cards with Copy code. | 3893 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 20 | H.4 Offers: List | 3897 | GET /offers | done and tested | backend/src/modules/coupons/coupons.ts | coupons.e2e-spec.ts |
| 21 | H.5 Track my bus: Feature / phase / Live tracking / Phase 5 | 3903 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 22 | H.5 Track my bus: Files / `tracking_public_page.tsx`, `tracking_public.ts`, `tracking_public.service.ts` | 3904 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 23 | H.5 Track my bus: On the screen / PNR and phone, Track. | 3905 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 24 | H.5 Track my bus: Track / Shows the bus position for a booking | 3909 | POST /public/track | done and tested | backend/src/modules/content/website_public.ts | website-public.e2e-spec.ts |
| 25 | H.6 Help and FAQs: Feature / phase / Information pages and FAQs / Phase 4 | 3915 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 26 | H.6 Help and FAQs: Files / `content_public_page.tsx`, `content_public.ts`, `content_public.service.ts` | 3916 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 27 | H.6 Help and FAQs: On the screen / FAQs, Contact us. | 3917 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 28 | H.6 Help and FAQs: FAQs | 3921 | GET /faqs | done and tested at GET /content/faqs (master plan difference: Phase 4 built the content API under /content; website-public.e2e-spec.ts, content-admin.e2e-spec.ts) |  |  |
| 29 | H.7 Contact us: Feature / phase / Information pages and FAQs / Phase 4 | 3927 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 30 | H.7 Contact us: Files / `content_public_page.tsx`, `content_public.ts`, `content_public.service.ts` | 3928 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 31 | H.7 Contact us: On the screen / Contact form. | 3929 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 32 | H.7 Contact us: Send / Creates an enquiry for admin | 3933 | POST /public/enquiries | done and tested | backend/src/modules/content/website_public.ts | website-enquiries.e2e-spec.ts |
| 33 | H.8 Partner with us: Feature / phase / Public website / Phase 10 | 3939 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 34 | H.8 Partner with us: Files / `website_public_page.tsx`, `website_public.ts`, `website_public.service.ts` | 3940 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 35 | H.8 Partner with us: On the screen / Form (company, city, phone, email). | 3941 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 36 | H.8 Partner with us: Send / Creates a partner enquiry for admin | 3945 | POST /public/enquiries | done and tested | backend/src/modules/content/website_public.ts | website-enquiries.e2e-spec.ts |
| 37 | H.9 About, Terms, Privacy: Feature / phase / Information pages and FAQs / Phase 4 | 3951 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 38 | H.9 About, Terms, Privacy: Files / `content_public_page.tsx`, `content_public.ts`, `content_public.service.ts` | 3952 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 39 | H.9 About, Terms, Privacy: On the screen / Static pages from the CMS. | 3953 | - | done and tested (website unit test + Playwright against the live smoke backend) |  | |
| 40 | H.9 About, Terms, Privacy: Open | 3957 | GET /pages/:slug | done and tested at GET /content/pages/:key (master plan difference, as above; unknown key 400, unpublished 404) |  |  |

Section 2 counts: 40 rows, all done and tested (9 endpoint rows called by an e2e spec, 3 at the paths noted as master plan differences, 28 screen rows proven by the website unit tests and Playwright).

## 3. Counts

**66 items: 61 done and tested, 1 built not tested, 3 partly, 1 not done.**
- Section 1 (26 by hand): 21 done and tested; 1 built not tested (R6); 3 partly (F2 indexing needs production, T4 demo comparison, O2 map provider); 1 not done (O1 guides admin screen, owner decides).
- Section 2 (40 generated rows of Appendix H): all done and tested; 3 of them at different paths than the plan names (master plan differences, written on the rows).

Owner actions: production deploy and Search Console (F2); compare with the demo page (T4); map provider and key (O2); set REVALIDATE_SECRET and PUBLIC_WEBSITE_URL in production (R6); decide on a guides admin screen (O1); before launch, publish Terms, Privacy, About, Refund and Grievance and save the contact details in admin (until then the website shows 404s for those pages and no contact numbers, by design).

## 4. What was built and tested (for Part 9 of the master plan)

Phase 10 website (branch `claude/phase10-public-website`): the Next.js site from `public-website` now shows only real data. Every invented fallback (trips, routes, FAQs, guides, legal text, operators, ratings, offers, banners, contact numbers, a GSTIN) was removed from the website and the backend; popular routes are counted live from routes and bookable trips; Track my bus asks for the PNR and the phone and shows the real last GPS point; the shared journey reads Phase 5 sharing; Contact and Partner enquiries land in a new admin tab with an admin notice; times show in India time. Tests: backend tsc clean, unit 103 suites / 1023 tests, content and neighbouring e2e 10 suites / 114 tests, website vitest 41, website Playwright 16 against a live backend, admin_app content_test 9.

Regenerate section 2:
`python3 documentation/_tools/coverage_tool.py 3844-3958 --ui-status "done and tested (website unit test + Playwright against the live smoke backend)" --ui-glob "apps/public_website/views/*.tsx,apps/public_website/components/*.tsx"`
