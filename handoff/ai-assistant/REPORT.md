# REPORT: advanced AI assistant

Cloud session, 21 and 22 November 2026. Branch `claude/advanced-ai-assistant`, cut from `main`
(cba6aeb), `origin/main` merged in (8c21baf, then 4eab086). One pull request into `main`; not merged (the owner
approves every merge). Design: `documentation/ai-assistant.md`. Coverage: `documentation/coverage/ai-assistant.md`.

## What works now

- **One assistant on the server for every app.** 28 tools (was 4), each registered by the module
  that owns the data through `AssistantRegistryModule` and reading through that module's own
  service, so data scope and isolation are the REST ones.
  - Customer: search trips, my bookings, one booking by PNR, where is my bus, refund status,
    cancellation quote, propose cancel (confirm = the Cancel flow), women-safety help.
  - Driver: today's trips, next stop with time, who boards there, who has not checked in,
    propose a delay (confirm = the Report delay call), safety help.
  - Operator: bookings today, occupancy by trip, trips in 48 h without a driver, my drivers,
    propose assign driver (confirm = Assign crew), daily summary (dashboard numbers, C34/C35).
  - Admin: find booking by PNR or phone (phone masked, no e-mail), refunds waiting, KYC waiting,
    today's sales (dashboard numbers), all with the staff member's own permissions.
  - Everyone: help articles (published FAQs, policy pages, guides only, with link).
- **Changes only after Confirm**: proposals expire after 15 minutes, at most 3 per answer; confirm
  re-checks the permission, claims the action (two taps act once), calls the normal service (its
  own audit entry) and writes `assistant.action.confirmed`.
- **Panels**: new in the admin app (header button) and the client portal (it replaced a dialog of
  canned "not connected yet" answers); driver screen moved to the shared panel (now has the
  Confirm card a delay needs); customer sheet updated.
- **Language**: the script the message is written in, else the app, `Accept-Language`, profile.
- **Memory**: per chat, server memory only, 30 minutes, 12 messages; never in `assistant_turns`.
- **Streaming**: `POST /assistant/chat/stream` (server-sent events) with whole-reply fallback.
- **Providers**: `AssistantProvider` interface and registry, provider list in Settings; groq and
  development kept; keys only from Settings or the environment.
- **Safety and cost**: 20/min per person, 600/min per app, daily limit setting, 4 tool rounds,
  trimmed valid-JSON tool results with control characters removed, a system-prompt rule that tool
  output is data, other people's contact details never returned, names shortened.
- **Quality**: insights endpoint and admin page (questions per app, failures, time, tokens,
  thumbs, top tools); the turn log also records streaming and how much memory was used.
- **Proactive inbox** (in-app only, written by code from events, once per person per event):
  bus late, seats cancelled, refund moved, trips without a driver for operators (hourly).
- **Voice layer** in all four apps (mic with the text shown to check, Speak replies, read aloud,
  hands-free, a spoken "confirm" never confirms, SOS line on words of danger in 8 languages) and
  server speech endpoints behind a provider interface (off by default). No speech engine ships.

## What I tested (real numbers, this container)

| Check | Result |
|---|---|
| backend `tsc --noEmit` | 0 errors |
| backend `npm test` (unit) | 115 suites, 1,144 tests passed (main: 110 suites / 1,105 tests; 5 new assistant unit suites, +39 tests) |
| backend e2e of every touched module and its neighbours (39 suites, before the last trip-operations change, fresh MongoDB 7.0.34 replica set, `*_test` databases, Redis) | 39 suites, 526 tests passed, 0 failed |
| new assistant e2e: assistant-customer, assistant-staff, assistant-extras (+ the old assistant-chat) | 18 + 14 + 11 (+16) tests passed |
| re-run on the final code, fresh MongoDB: trip-operations, drivers, chatbot, notifications, realtime | 8 suites, 154 tests passed, 0 failed |
| after merging origin/main (4eab086): tsc, unit | 0 errors; 117 suites, 1,155 tests passed |
| after merging origin/main: trip-operations, drivers, chatbot (4), notifications, partner-webhooks, trips, refunds e2e | 10 suites, 158 tests passed, 0 failed |

Flutter (`flutter test`, Flutter 3.50.1, on the tree after merging origin/main 4eab086, then `git checkout pubspec.lock apps/driver_app/analysis_options.yaml`):

| App | Passed | Failed | Notes |
|---|---|---|---|
| packages/shared_ui | 52 | 0 | 16 new (panel 8, voice 8) |
| apps/customer_app | 289 | 0 | 2 new (session, voice) |
| apps/driver_app | 29 | 0 | 3 new (delay confirm, no engine, voice in Telugu) |
| apps/client_portal | 97 | 0 | 5 new (panel, assign driver, phone, voice, no engine) |
| apps/admin_app | 316 | 12 | 5 new (panel 4, insights 1). The 12 failures are exactly the 12 already failing on main (payout_test 10, admin_app_test 1, phase5_admin_safety_test 1); nothing new fails |

## Bugs found and fixed (with regression tests)

1. **Trip events from the driver app reached nobody.** `TripOperationsModule` did not import the
   event router, so its optional router was always missing, and trip events never carried
   `customerIds`, the router's passenger audience. Fixed both for the events that go to the router
   directly; e2e checks Ben gets "Boarding started". After merging main, trip.delayed, cancelled,
   departed and arrived go through the outbox (C37, another phase) and still carry no customerIds,
   so customers still get no "Bus running late" notice: request R-assistant-1 in REQUESTS.md. The
   assistant inbox does tell them (e2e), as it looks the customers up itself.
2. **Customer app sent the whole chat** (greeting and error lines included) on every question;
   the backend accepts at most 20 messages, so a chat broke after about 10 questions. Now only the
   new question plus the session id. Test: 12 questions, one message each.
3. **Client portal "AI Copilot" was canned text** ("not connected yet"), against rule R7. Replaced.
4. **Customer sheet header overflowed** on a 400 px phone once the voice switch was added. Fixed.
5. The shared panel kept its first language when the app language changed. Fixed, tested (driver).

## Not done, and why (owner actions)

- **Real AI model**: needs the owner's Groq key and model in Settings; behaviour with the real
  model, including attempts to break its rules, is untested here. Never faked.
- **WhatsApp assistant**: there is no inbound WhatsApp webhook and the provider can only send
  approved templates; it needs the Meta app secret and verify token in Settings, a public webhook
  with signature checks and free-text replies. Left for its own change with the owner's Meta setup.
- **Speech engines**: `speech_to_text` / `flutter_tts` (new plugins, microphone permission) on
  phones and a Web Speech binding on the web need real devices and browsers. Until wired, the voice
  buttons are hidden. Server speech has the interface only (no provider).
- **Apps reading the stream**: the endpoint streams; the apps still call the whole-answer endpoint.
- **Inbox screens** in the apps (the endpoint is there), **"Speak replies" remembered per person**,
  **development assistant in other languages** (deterministic English; the real model follows the rule).

## Files changed outside the assistant

Each module's `*_assistant_tools.ts` and its module file (bookings, refunds, trips, live-tracking,
women-safety, drivers, operator-staff, reports, onboarding, content); `notifications/event_router_core.service.ts`
(observers), `trip-operations` (router import, customerIds), `system-settings` (provider keys,
daily limit, speech fields), `workers` (assistant reminder), `shared_ui` (panel, voice), the admin,
portal, customer and driver assistant screens, admin route "Assistant insights", test harnesses
(admin, portal: optional extra provider overrides). One existing unit test mock (assistant rate
limiter) now counts per key like the real limiter, because there are two limits; its assertion
(20 a minute) is unchanged.

## Decisions for the owner

- Proposal expiry stays 15 minutes (the parent suggested "for example 10").
- The admin booking search through the assistant always masks the phone (the admin search shows
  it unmasked to staff with bookings.update), so no full phone number reaches the AI service.
- Driver app: replies are spoken by default when the phone can speak.

## Checks left for the parent session

Run on a machine with MongoDB 7 replica set, Redis and Flutter, from the repo root:

```
cd backend && npx tsc --noEmit -p tsconfig.json && npm test
cd backend && npm run test:e2e -- --forceExit          # whole e2e, in batches as in Phase 11
for a in packages/shared_ui apps/customer_app apps/driver_app apps/client_portal apps/admin_app; do (cd $a && flutter test); done
git checkout pubspec.lock apps/driver_app/analysis_options.yaml
```

The whole backend e2e (all 97 suites) was not run here; the 39 touched suites were.

## Coverage (R13)

57 items: 49 done and tested (5 with a fake only for a speech engine or service), 1 partly,
6 not done, 1 owner. See `documentation/coverage/ai-assistant.md`.

## Checks run by the parent session (22 Nov 2026, MongoDB 7.0 and Flutter available)
On 079e454 (fresh checkout): backend tsc 0; unit 117 suites / 1,155 passed; the WHOLE backend e2e, 98 suites /
1,159 tests passed, in 13 batches of at most 8 suites plus the transaction-layer suite, each on a fresh mongod.
Flutter: customer_app 289, driver_app 29, client_portal 97, shared_permissions 16, shared_localization 53 all
passed; admin_app 316 passed + the same 12 failures that are on main. Website vitest 41 passed, build ok.
admin analyze showed 17 issues (main 16): one directives_ordering in test/assistant_admin_test.dart, fixed in the
next commit; analyze back to 16.
