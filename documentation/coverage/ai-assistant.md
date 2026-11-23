# Coverage: advanced AI assistant (rule R13)

Source: the task of this session (items 1 to 6), the scope updates from the parent session (A to D
and voice), master plan rows "AI assistant (Groq)", D.33, F.26, G.9.
Status words: **Done and tested**, **Built, not tested**, **Partly**, **Not done** (with the reason),
**Owner** (only the owner can do it; never faked).

## 1. Customer

| Item | Status | Proof / reason |
|---|---|---|
| search_trips (from, to, date) through the real search | Done and tested | assistant-customer e2e "finds buses" |
| my_bookings, booking_details by PNR | Done and tested | customer e2e |
| Another customer's booking unreachable (details, tracking, refunds, cancel, confirm) | Done and tested | customer e2e "never shows another customer's booking", "does not propose to cancel another customer's booking", confirm by Ben 404 |
| where_is_my_bus (not live yet / live: next stop, minutes; no coordinates, no driver name) | Done and tested | customer e2e |
| refund_status | Done and tested | customer e2e |
| cancellation_quote, changes nothing | Done and tested | customer e2e |
| propose_cancel_booking; confirm calls the Cancel flow; audited (both entries); once; expired 404 | Done and tested | customer e2e (4 tests, incl. two confirms at once) |
| Women safety help with SOS steps and emergency numbers, never a substitute for SOS | Done and tested | customer e2e, staff e2e (driver), system prompt unit test |

## 2. Driver

| Item | Status | Proof / reason |
|---|---|---|
| my_trips_today, next_stop with time | Done and tested | staff e2e; nextStopOf unit tests |
| boarding_at_next_stop (short names), not_checked_in (real check-in records) | Done and tested | staff e2e |
| Another driver's trip unreachable | Done and tested | staff e2e |
| propose_report_delay (minutes, reason) through DriverCoreDriverService.delayTrip; asks the reason; remembers the minutes | Done and tested | staff e2e, development unit test |
| Delay reaches passengers in the assistant inbox | Done and tested | extras e2e (outbox event routed as the worker does) |
| Direct trip events reach passengers (bug found: no event router in trip operations, no customerIds) | Done and tested | extras e2e "Boarding started" notification |
| "Bus running late" notification for outbox trip events | Done and tested (follow-up) | R-assistant-1 fixed in the producer (C39): trip-passenger-notices e2e (6 tests; 3 of them fail on main) |

## 3. Operator (client portal)

| Item | Status | Proof / reason |
|---|---|---|
| New assistant panel (replaced a dialog of canned "not connected yet" answers) | Done and tested | client_portal assistant_client_test (5) |
| bookings_today = dashboard count (C34/C35), no customer contact details | Done and tested | staff e2e compares with GET /client/dashboard |
| occupancy_by_trip, trips_without_driver, my_drivers | Done and tested | staff e2e |
| propose_assign_driver; confirm through assignCrew; audited | Done and tested | staff e2e |
| daily_summary = dashboard numbers | Done and tested | staff e2e |
| Another operator's data unreachable | Done and tested | staff e2e "never reaches another operator's data", confirm by other operator 404 |

## 4. Admin

| Item | Status | Proof / reason |
|---|---|---|
| New assistant panel in the header | Done and tested | admin assistant_admin_test (4) |
| find_booking by PNR or phone, phone masked, no e-mail, short name | Done and tested | staff e2e |
| refunds_waiting = Refunds page summary | Done and tested | staff e2e |
| kyc_waiting = dashboard "KYC waiting" | Done and tested | staff e2e |
| sales_today = admin dashboard today | Done and tested | staff e2e |
| Staff permissions respected (ACCOUNTS has no KYC tool) | Done and tested | staff e2e |
| Assistant insights page (questions per app, failures, thumbs, top tools) | Done and tested | GET /admin/assistant/insights extras e2e; admin assistant_insights_test |

## 5. All apps

| Item | Status | Proof / reason |
|---|---|---|
| Answer in the person's language (app, Accept-Language, profile, 8 languages) | Done and tested | customer e2e, guards unit tests |
| Detect the language of the message's script | Done and tested | guards unit tests, extras e2e (Telugu) |
| Development assistant answers in the person's language | Not done | It is deterministic English text; the real model follows the language rule. Translations are an owner step (multilingual.md) |
| Short memory per chat (server memory, 30 min TTL, 12 messages), never stored as text | Done and tested | memory unit tests, customer e2e (memory per person, turn log has no text), forget |
| Streamed replies (SSE) with whole-reply fallback | Done and tested | Groq stream unit tests, service unit test, customer e2e stream |
| Apps show text as it arrives | Done and tested (follow-up) | ApiClient.postStream (Dio stream; fetch on the web), shared_ui stream tests, a streaming widget test in each of the four apps, web transport test in headless Chromium |
| Provider interface; groq and development; keys only from Settings | Done and tested | providers unit tests |
| Customer app sends only the new question with one session id (old code sent the whole chat, which failed after about 10 questions) | Done and tested | customer_assistant_test |

## 6. Safety, cost and quality

| Item | Status | Proof / reason |
|---|---|---|
| Per-person limit (20/min), per-app limit (600/min), daily limit setting with a clean refusal | Done and tested | limits unit tests, extras e2e daily limit |
| Max tool rounds 4, max 3 proposals per answer, trimmed valid-JSON tool results | Done and tested | service unit tests, guards unit tests |
| Prompt-injection defence: tool output is data (rule, control characters removed), forbidden tools refused, proposals only | Done and tested | advanced unit test with an obeying fake model; extras e2e with an ordering passenger name |
| No personal data of other people returned | Done and tested | e2e checks for phones, e-mails, full names, coordinates, driver name |
| Every proposal expires (15 min) | Done and tested | customer e2e expired 404 |
| Nothing changes without confirm | Done and tested | customer, staff e2e, all Flutter proposal tests |
| Thumbs, tools used, latency, tokens, errors recorded; insights | Done and tested | extras e2e, insights page test |
| Behaviour with the real Groq model | Owner | Needs the real key; never faked |

## 7. Help, proactive, WhatsApp

| Item | Status | Proof / reason |
|---|---|---|
| help_articles from published FAQs, pages, guides with link; never a draft, never invented | Done and tested | extras e2e |
| Proactive inbox: trip.delayed, booking.cancelled, refund.updated, trips without a driver in 48 h; one per event; in-app only | Done and tested | extras e2e (real events through the router, handled twice) |
| Inbox shown in the apps | Done and tested (follow-up) | Badge, mark read, tap opens the related screen, Ask: shared_ui tests and a widget test in each of the four apps |
| WhatsApp assistant | Not done | There is no inbound WhatsApp webhook in the backend, the provider can only send approved templates (no free-text replies), and a webhook needs the Meta app secret and verify token in Settings. Building it means a new public endpoint with signature checks and a provider change; left for its own change with the owner's Meta setup |

## 8. Voice

| Item | Status | Proof / reason |
|---|---|---|
| Mic in all four apps, recognised text shown to check/edit (driver: sent at once), same pipeline | Done and tested (with fakes) | shared_ui voice tests (8), admin, portal, customer, driver tests |
| Speak replies switch, read-aloud per answer, proposals read with "nothing changes until you confirm" | Done and tested (with fakes) | shared_ui voice tests, customer and driver tests |
| Hands-free loop | Done and tested (with fakes) | shared_ui voice test |
| Spoken "confirm" never confirms | Done and tested | shared_ui voice test |
| Words of danger in the 8 languages show the SOS line, nothing raised by itself | Done and tested | shared_ui voice test, customer test |
| Permission or no-recogniser message | Done and tested (with fakes) | shared_ui and portal tests |
| Real engines: speech_to_text / flutter_tts on phones, Web Speech API on web | Done, tested with mocks (follow-up) / Owner check | shared_device_voice tests (mocked platform channels, 10), shared_ui browser tests in headless Chromium with fake Web Speech objects (11); no real phone or browser microphone was available: the owner runs the device script in handoff/assistant-followup/REPORT.md |
| "Speak replies" remembered per person | Done and tested (follow-up) | GET/PUT /assistant/preferences (assistant-preferences e2e), panel and app tests (portal, customer, driver: default on until the driver chooses) |
| Server STT/TTS behind a provider interface, off by default, audio not stored | Done and tested (test double) | assistant-speech unit tests, extras e2e 503 |

## Counts

57 items: 49 done and tested (44 against the real backend or app code, 5 of them with fakes or a
test double standing in only for a speech engine or speech service), 1 partly ("Speak replies"
not stored per person), 6 not done (development answers in other languages, apps reading the
stream, inbox screens, WhatsApp, real speech engines, delay notification of outbox trip events),
1 owner (behaviour with the real model).
Real speech engines are both "not done" and an owner check on real phones and browsers.

## 9. Follow-up session (22 Nov 2026, handoff/assistant-followup/REPORT.md)

| Item | Status | Proof / reason |
|---|---|---|
| trip.delayed, trip.cancelled, trip.arrived carry customerIds (CUSTOMER accounts, no partner ids) | Done and tested | trip_webhook_events unit tests, trip-passenger-notices e2e |
| One booking.trip-delayed per active customer booking, in the change's transaction; bus_delayed WhatsApp and e-mail once per booking contact | Done and tested | trip-passenger-notices e2e (message log) |
| Cancelled trip: one app notice per person (no second one per booking), trip_cancelled message once, not to partner travellers | Done and tested | trip-passenger-notices e2e |
| Partner traveller not notified by Abra; owner told once; partner webhooks unchanged | Done and tested | trip-passenger-notices e2e, partner-trip-webhooks e2e |
| bus.changed / booking.bus-changed producer | Not done (nothing to produce) | No endpoint changes the bus of a published trip (only DRAFT trips are editable); C39 point 4 |
| Microphone permission entries (customer app: Android RECORD_AUDIO, iOS NSMicrophone/NSSpeechRecognition) | Done | AndroidManifest.xml, Info.plist |
| Microphone permission entries (driver app) | Not done | The driver app has no android/ or ios/ folder in the repository (web and windows only); the entries to add are in the report |
| Real-device and real-browser check in Telugu and Hindi | Owner | Script in the report |

Counts after the follow-up: 65 items: 59 done and tested (9 of them with fakes, mocks or a test
double standing in only for a speech engine, a browser API or a speech service), 0 partly, 4 not
done (development answers in other languages, WhatsApp, bus.changed with nothing to produce, the
driver app's missing android/ios folders), 2 owner (behaviour with the real model; real phones
and browsers).

## 10. WhatsApp assistant and the development assistant's languages (23 Nov 2026, handoff/whatsapp-assistant/REPORT.md)

| Item | Status | Proof / reason |
|---|---|---|
| GET /webhooks/whatsapp/meta answers the challenge only for the saved verify token | Done and tested | whatsapp-webhook.spec (unit); whatsapp-assistant.e2e-spec (written, not run here: no MongoDB) |
| POST /webhooks/whatsapp/meta: raw body, X-Hub-Signature-256 with the app secret; no secret, no or bad signature, changed body refused | Done and tested | whatsapp-webhook.spec (unit, signed fake calls); e2e written, not run here |
| Each Meta message id handled once (stored ids) | Done and tested | whatsapp-webhook.spec; e2e written, not run here |
| App secret and verify token in Settings > Integrations > WhatsApp: encrypted, never returned or logged, audited as changed, owner only | Done and tested (owner check by unit, storage by e2e) | whatsapp-settings.e2e-spec (new case, not run here), admin_app settings_test (field sent, emptied after save) |
| Verified customer number talks to the customer assistant (own data, actions) | Done and tested | whatsapp-webhook.spec; e2e written, not run here |
| Unknown or unverified number: search_trips and help_articles only, sign-in note | Done and tested | whatsapp-webhook.spec; e2e written, not run here |
| Confirm card becomes "Reply 1 to confirm, 2 to cancel"; 1/2 call the same confirm/decline; same expiry; "yes" never confirms | Done and tested | whatsapp-confirm.spec; e2e written, not run here |
| Free text only inside the 24-hour window, else the general template or nothing | Done and tested | whatsapp-confirm.spec; e2e written, not run here |
| Same limits (person, app, daily), injection defence, language rules; limit note once a minute | Done and tested | whatsapp-confirm.spec, whatsapp-webhook.spec |
| Voice notes: "not supported yet", never transcribed | Done and tested | whatsapp-webhook.spec |
| Inbound and outbound in the messages log; no text in assistant_turns | Done and tested | whatsapp-webhook.spec (recording sender); e2e written, not run here |
| Meta provider sendText | Done and tested | meta-cloud-whatsapp.provider.spec |
| A real WhatsApp message sent and received | Owner | Needs the Meta app, a registered webhook and a phone; nothing real was sent here |
| Development assistant sentences from the translation files, all 8 languages, routing | Done and tested | assistant-texts.spec (routing for hi, te, kn, ta, ml, mr, bn with marked tables; staff overrides; English fallback) |
| Reviewed text of the assistant keys in the 7 other languages | Not done | No reviewed or AI-draft text exists for these new keys; English is used until someone adds it (no machine translation) |

Counts after this session: 80 items: 72 done and tested (the e2e parts written but not run here,
see the report), 0 partly, 5 not done (reviewed texts of the assistant keys, bus.changed with
nothing to produce, the driver app's missing android/ios folders; the two earlier "not done"
items, development answers in other languages and WhatsApp, are now done), 3 owner (real model,
real phones and browsers, a real WhatsApp message).
