# REPORT: assistant follow-up (voice, streaming, inbox, R-assistant-1)

Cloud session, 22 November 2026. Branch `claude/assistant-voice-stream-inbox`, cut from `main` cf076ec (PR #12
merged). One pull request into `main`; not merged (the owner approves every merge). Design:
`documentation/ai-assistant.md` (sections 4, 6, 8, 9) and `documentation/notification-architecture.md`.
Coverage: `documentation/coverage/ai-assistant.md` (rows updated, section 9). Contract: C39 (appended).

## What works now

1. **Real voice in all four apps.**
   - Phones (customer and driver apps on Android and iPhone): `DeviceSpeechVoice` in the new
     package `packages/shared_device_voice` (`speech_to_text` 7.5.0, `flutter_tts` 4.2.5). The
     microphone permission is asked the first time the person taps the microphone, never at
     start-up. Only the final result is used.
   - Browsers (admin app, client portal, customer app on the web): `BrowserSpeechVoice` in
     shared_ui, Web Speech API through `dart:js_interop` (`SpeechRecognition` /
     `webkitSpeechRecognition`, `speechSynthesis` with a voice of the language). A conditional import
     keeps phones and VM tests free of web code. Chrome and Edge listen and speak; Firefox only
     speaks (no microphone shown).
   - Locales en-IN, hi-IN, te-IN, kn-IN, ta-IN, ml-IN, mr-IN, bn-IN. No recogniser or no voice for the
     language: a clear sentence, the answer stays on screen.
   - The voice buttons show when the device has an engine (hidden before this change).
   - Every safety rule kept: recognised text shown first (driver: sent at once, as before), a spoken
     "confirm" never confirms, the SOS line on words of danger, nothing recorded.
   - Customer app permissions: Android `RECORD_AUDIO` plus the recogniser and TTS `<queries>`; iOS
     `NSMicrophoneUsageDescription` and `NSSpeechRecognitionUsageDescription` (texts say when and why,
     and that nothing is recorded).
2. **Streaming in the apps.** `ApiClient.postStream` (shared_network): Dio's streamed response on
   phones, the browser's `fetch` with a readable body on the web (Dio's browser adapter hands over
   the body only when it is complete). All four apps ask `POST /assistant/chat/stream` and show the
   answer as it is written; a finished answer is read aloud once, never half an answer.
   - Fallback to `POST /assistant/chat`: when the stream got no answer at all, or the server has no
     stream endpoint (404/405/501, a non-envelope error page).
   - No second ask after a refusal with the server's sentence (rate limit, switched off), nor once
     the answer has started ("The answer was cut off. Please ask again.").
3. **Assistant inbox screens** (customer sheet, driver sheet, client portal panel, admin panel):
   unread badge on an envelope button, the list, a tap marks the message read and opens what it is
   about (customer: that booking or My trips; driver: the trip screen; portal: Trips or Bookings;
   admin: Bookings or Trips), "Ask" puts its question. Inbox items now carry `tripId` / `bookingId`.
4. **"Speak replies" remembered per person** on the server: `GET/PUT /assistant/preferences`
   (`assistant_preferences`, one row per person, `speakReplies` null until chosen), so it follows
   the person to every device and app. Until they choose, the app default (on in the driver app).
5. **R-assistant-1 fixed in the producer** (contract C39). `recordTripEvent` adds `customerIds`, read
   in the change's transaction, to trip.delayed, trip.cancelled (CONFIRMED / PARTIALLY_CANCELLED)
   and trip.arrived. These are CUSTOMER accounts only, never partner bookings or partner ids.
   - A delay also records one `booking.trip-delayed` per active customer booking, so the existing
     `bus_delayed` rule (BOOKING_CONTACT) sends WhatsApp and e-mail once to each booking's contact.
   - Cancellation: `booking.trip-cancelled` is deliberately not produced. The refund worker's
     `booking.cancelled` (cancelledBy TRIP_CANCELLED, C22) already sends `trip_cancelled` to every
     booking contact, so adding it would message everyone twice.
   - So that nobody is told twice, that booking event no longer adds a second app notice (customer
     and owner were told by trip.cancelled). It also no longer messages a partner booking's
     traveller (new payload flag `partnerBooking`; the partner tells them via its webhook).
   - bus.changed / booking.bus-changed: there is nothing to produce. No endpoint changes the bus of
     a published trip; only DRAFT trips can be edited.
   - Partner webhooks are unchanged (customerIds is never sent to partners). The assistant inbox
     uses the event's customerIds (once per person per event).

## Bugs found and fixed (each with a test)

- R-assistant-1 (above). The new e2e fails 3 of its 6 tests on `main` and passes here.
- A cancelled trip gave every customer two app notices ("Trip cancelled" from trip.cancelled once it
  carries customerIds, plus "Booking cancelled" per booking). The owner also got one more per
  booking. Fixed with `when` on the booking.cancelled notices (TRIP_CANCELLED only).
- Abra messaged a partner booking's traveller (`trip_cancelled`) when a trip was cancelled, although
  the partner tells them through the webhook. Fixed.
- The web stream transport did not compile with dart2js (an interop method torn off); caught by the
  headless-Chromium test, fixed. Both web builds below compile.
- A coloured box under the customer inbox list hid tap splashes (ListTile assertion); now a Material.
- Unused import (an analyzer error already on `main`) in `shared_ui/test/abra_assistant_test.dart`.

## What I tested (real numbers, this container)

Environment:
- Node 24.22.3 (the backend requires 24.9+).
- MongoDB 7.0.34 from conda-forge, unpacked from the channel's packages because the micromamba
  download was refused. Single-node replica set, a fresh data directory for every batch, `*_test`
  databases.
- Redis 7.
- Flutter 3.50.1 (Dart 3.12).
- Headless Chromium 1243 for the browser tests.

| Check | Result |
|---|---|
| backend `tsc --noEmit` | 0 errors |
| backend `npm test` (unit) | 117 suites, 1,157 tests passed (main here: 117 / 1,155; +2 in trip_webhook_events.spec, 1 changed to expect customerIds) |
| backend e2e, **all 101 suites**, in 13 batches of at most 8, each on a fresh MongoDB 7.0 replica set | 99 suites, 1,166 tests passed. 1 suite skipped itself: backup-restore needs the MongoDB dump tools. 1 suite could not run here: redis-outage stops Redis through Docker and has no Docker daemon; it fails the same way on untouched main (5 failed, 1 passed). See notes below |
| new e2e: trip-passenger-notices (R-assistant-1) | 6 passed; on untouched main 3 of the 6 fail (the bug) |
| new e2e: assistant-preferences | 3 passed |
| touched modules and neighbours inside that run | trip-operations (2 suites), trips (6), notifications, refunds, partner-webhooks, partners, bookings (2), chatbot (5), drivers, messages, realtime, events outbox, worker-process: all passed |

Notes on the e2e run:
- Batch 4 first failed with "connection refused": my helper started the fresh mongod before the
  previous one had stopped. I fixed the helper; the batch then passed 127 of 127.
- payout-cfg-admin refuses to start unless MONGODB_URI names a `*_test` database. My batch runner
  had not set it; with it set, 11 of 11 passed.

Flutter (`flutter test`, `flutter analyze`). Analyze counts on main were measured here with the same
SDK and lockfile, so they are comparable:

| Package / app | Tests passed | Failed | Analyze (main here) |
|---|---|---|---|
| packages/shared_ui | 68 (main 52) | 0 | 17 (17). One info is new (a new test file's `material.dart` import, deprecated in this SDK); one error already on main is fixed (an unused import) |
| packages/shared_network (`dart test`) | 28 (main 20) | 0 | 0 (0) |
| packages/shared_device_voice (new) | 10 | 0 | 0 |
| apps/customer_app | 292 (main 289) | 0 | 111 (111) |
| apps/driver_app | 32 (main 29) | 0 | 20 (20) |
| apps/client_portal | 100 (main 97) | 0 | 57 (57) |
| apps/admin_app | 319 (main 316) | 12 | 113 (113). The 12 are exactly the 12 failing on main (payout_test 10, admin_app_test 1, phase5_admin_safety_test 1) |
| shared_ui Web Speech tests in headless Chromium (`flutter test --platform chrome`) | 11 | 0 | |
| shared_network fetch transport in headless Chromium (`dart test -p chrome`) | 3 | 0 | |
| `flutter build web --release`: admin_app, customer_app (dart2js, with the plugins) | built | | |

These analyze counts are higher than the "16" in the first report because this SDK (3.50.1) and its
lockfile flag every `package:flutter/material.dart` import as deprecated. The comparison is with
main measured the same way. The new tests sit in the existing assistant test files, so no new
imports were added.

## Not done, and why

- **Real phones and browsers.** No phone, iPhone, microphone or speaker exists here. The engines are
  tested against mocked platform channels and against fake Web Speech objects in a real
  (headless) Chromium, and both web builds compile. Nothing was heard or spoken by a real device.
  Owner script below.
- **Driver app microphone permission entries.** The driver app has no `android/` or `ios/` folder in
  the repository (only web and windows). I did not generate them, because that chooses the
  application id / bundle id, an owner decision. When they are created
  (`flutter create --platforms=android,ios .` in apps/driver_app), add the same entries as the
  customer app:
  - `android/app/src/main/AndroidManifest.xml`: `<uses-permission android:name="android.permission.RECORD_AUDIO"/>`,
    plus `<queries>` with `<intent><action android:name="android.speech.RecognitionService"/></intent>`
    and `<intent><action android:name="android.intent.action.TTS_SERVICE"/></intent>`.
  - `ios/Runner/Info.plist`: `NSMicrophoneUsageDescription` and
    `NSSpeechRecognitionUsageDescription` (texts as in `apps/customer_app/ios/Runner/Info.plist`).

  Until then the driver app on the web uses the browser engine; on Windows it has no voice.
- **bus.changed**: nothing to produce (see above). The router rule stays for when a bus change of a
  published trip is built.
- Still open from the first report: real AI model review (Groq key), WhatsApp assistant,
  development assistant in other languages.

## Real-device test script for the owner

Use a staging backend with the assistant on. On each device, test with the app language set to
Telugu and again with Hindi.

1. **Android phone** (customer app, then driver app once it has android/):
   - Open the assistant, tap the microphone. Android asks for the microphone now, not at start-up.
     Allow it.
   - Say "నా బస్సు ఎక్కడ ఉంది" (Hindi: "मेरी बस कहाँ है"). The words appear in the box (customer)
     or are sent at once (driver).
   - Send. The answer appears piece by piece.
   - Switch "Speak replies" on and ask again: the answer is read in Telugu (Hindi).
   - Ask to cancel a booking (customer) or report a delay (driver). When the card shows, say
     "అవును" / "हाँ": the app says to tap Confirm, and nothing changes.
   - Deny the microphone once (phone settings): a clear sentence appears.
   - Set a language the phone has no voice for (for example Bengali without a Bengali voice): a
     clear sentence, the answer stays on screen.
   - Close and reopen the app, or sign in on a second phone: "Speak replies" is as you left it.
2. **iPhone**: the same steps. iOS asks for the microphone and then for speech recognition, both
   with the texts from Info.plist.
3. **Chrome** (admin app, client portal, customer app on the web):
   - The browser asks for the microphone on the first tap (the address-bar icon).
   - Repeat the questions in Telugu and Hindi. Check that the answer streams and is read aloud (a
     Telugu voice must be installed; otherwise the clear sentence appears).
   - Block the microphone for the site: a clear sentence.
4. **Microsoft Edge**: the same as Chrome.
5. **Firefox**, optional: there is no microphone button; "Speak replies" still reads answers.
6. **Inbox**: delay a trip on which a test customer holds a booking (driver app or client portal).
   - The customer gets one "Bus running late" notice, one WhatsApp/e-mail per booking contact, and
     an inbox message with a badge. Tapping it opens My trips.
   - A partner booking's traveller gets nothing from Abra, and the owner gets one notice.

## Decisions for the owner

- `booking.trip-cancelled` is not produced. The refund worker's per-booking `booking.cancelled`
  already sends `trip_cancelled`, and both would message each passenger twice.
- trip.arrived also carries customerIds, so passengers now get the existing "You have arrived"
  notice (it was in the rules but reached nobody). trip.departed has no customer rule and carries
  none.
- On a cancelled trip, owners no longer get one "Booking cancelled" notice per booking: the single
  "Trip cancelled" notice covers it.
- A stream that breaks after the answer started is not asked again (the question could run twice).
- The phone recogniser is the phone's own (Google / Apple) and may use their online service.
  Nothing is recorded by Abra.
- `pubspec.lock` is committed as resolved by Flutter 3.50.1 with the two new plugins. It also moves
  a few packages pinned by that SDK (for example analyzer); `flutter pub get` on another SDK
  re-resolves.

## Checks left for the parent session

Everything in the brief ran here except the Docker-based redis-outage suite (no Docker daemon:
run it where `docker` can stop and start `abra-redis`). The micromamba download was refused, so
MongoDB 7.0.34 was unpacked from the conda-forge packages directly. To repeat on a fresh checkout:

```
cd backend && npx tsc --noEmit -p tsconfig.json && npm test
cd backend && npm run test:e2e -- --forceExit      # in batches of 8 on a fresh MongoDB 7.0 replica set
for a in packages/shared_ui packages/shared_device_voice apps/customer_app apps/driver_app apps/client_portal apps/admin_app; do (cd $a && flutter test && flutter analyze); done
(cd packages/shared_network && dart test)
CHROME_EXECUTABLE=<chrome> flutter test --platform chrome packages/shared_ui/test/browser_voice_web_test.dart   # run inside packages/shared_ui
CHROME_EXECUTABLE=<chrome> dart test -p chrome test/web_stream_transport_test.dart                             # inside packages/shared_network
(cd apps/admin_app && flutter build web) ; (cd apps/customer_app && flutter build web)
```
