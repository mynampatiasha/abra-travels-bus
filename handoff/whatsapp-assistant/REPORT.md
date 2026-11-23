# REPORT: the assistant on WhatsApp, and the development assistant in 8 languages

Cloud session, 22 and 23 November 2026. Branch `claude/whatsapp-assistant`, cut from
`claude/assistant-voice-stream-inbox` (PR #13) with `origin/main` merged in twice: 1dbcbfc (PR #11)
at the start, dc6710d (PR #13 merged) at the end. One pull request into `main`; not merged (the
owner approves every merge). Design: `documentation/ai-assistant.md` sections 4 and 10 (owner steps
in section 9). Coverage: `documentation/coverage/ai-assistant.md` section 10. Contract: C40.

## What works now

### A. The assistant on WhatsApp (`backend/src/modules/whatsapp`)

1. **Webhook.**
   - `GET /webhooks/whatsapp/meta`: Meta's subscription check. It answers `hub.challenge` as plain
     text for the verify token saved in Settings; anything else is 403.
   - `POST /webhooks/whatsapp/meta`: the raw body is kept (the existing JSON body parser stores it).
     `X-Hub-Signature-256` must be HMAC-SHA256 of those exact bytes with the Meta app secret,
     compared in constant time. With no secret saved, no header, a wrong signature or a changed
     body, the answer is 401 and nothing is stored.
   - Each Meta message id is stored once (`whatsapp_inbound_ids`, unique, TTL 30 days). The id is
     claimed before anything else, so a repeated delivery, even during a slow first one, does
     nothing.
   - Messages to another phone number id of the same Meta app are ignored.
2. **Settings > Integrations > WhatsApp.**
   - New field: Meta app secret (encrypted). The verify token is now actually used.
   - Both are write-only: the view says only `configured`, plus `inboundReady` when both are set.
   - They are never logged, and the audit trail says only `appSecretChanged` /
     `webhookVerifyTokenChanged`.
   - Changing either is an owner action: only the Super Admin wildcard may change them, otherwise
     403.
   - Admin app: a "Meta app secret" field next to the verify token. Its help text no longer says
     "saving it does not enable incoming webhooks".
3. **Senders.**
   - The number is matched to an ACTIVE CUSTOMER account with a verified phone. That person gets
     the customer assistant: same tools, permissions, actions and memory (session `whatsapp`).
   - Anyone else (no account, phone not verified, suspended, a staff or driver number) gets only
     `search_trips` and `help_articles`: no actions and no account lookups. Their answer ends with
     the note "To see or change your bookings, sign in to the Abra Travels app with this mobile
     number and verify it."
4. **Confirm by number.**
   - A proposal ends with "Reply 1 to confirm, 2 to cancel. This expires in N minutes."
   - "1" and "2" call the same `confirm` / `decline` as the app's buttons. The permission is checked
     again, the action is claimed once, both audit entries are written, and the 15-minute expiry
     applies.
   - The waiting action is taken off the conversation first, so a second "1" does nothing.
   - "yes", "ok", "haan", "అవును", "हाँ" and similar words alone never confirm: the person is told to
     reply 1.
   - With several proposals, only the first is offered.
5. **24-hour window.** A free-text reply is sent only when the person's message (Meta's timestamp)
   is less than 24 hours old. A message delivered later is not answered and nothing is decided from
   it: a late "1" never confirms. Instead the general approved template ("We could not answer your
   WhatsApp message in time. Please send your question again.") is sent when one is set up;
   otherwise nothing is sent and the log row is SKIPPED.
6. **Same rules as the apps.**
   - Limits: 20 a minute per person, 600 a minute per app, the daily limit. A rate-limited number is
     told so once a minute, then nothing.
   - The system prompt, with WhatsApp lines added: plain text, only "1" confirms; for guests,
     public information only.
   - Control characters and line breaks are removed from the message, which is capped at 2,000
     characters.
   - Language: from the script, then the profile language.
7. **Voice notes** get "Voice notes are not supported yet. Please type your question." They are
   never downloaded or transcribed. Other media get "I can read text messages only."
8. **Log.**
   - Both directions go in `messages`: kind ASSISTANT; the person's message as `direction: INBOUND`
     with status RECEIVED and Meta's id; the reply as a `freeText` row.
   - The admin page never resends either.
   - `assistant_turns` records `channel: WHATSAPP` and `guest`, and still never any text.
9. **Provider.** `WhatsAppProvider.sendText` (Meta Cloud API `type: text`, no link preview; errors
   carry only the HTTP status and Meta's code). The development provider records the text and sends
   nothing; it is the test double in the tests.

### B. The development assistant in all 8 languages

- Its fixed sentences are now `assistant…` keys of the shared ARB
  (`packages/shared_localization/l10n/app_en.arb`, 28 keys), copied into the backend catalogue by
  `translation_pack.py backend-catalogue`. The same applies to the WhatsApp sentences.
- `chatbot/assistant_texts.ts` reads them in the answer's language, with the staff overrides of
  the admin Translations editor laid over them (cached one minute). A language without a text uses
  English.
- No translation was written: no reviewed or AI-draft text exists for these new keys (they are new;
  the `claude/ai-draft-translations` branch has none), so today all 8 languages answer in English
  until someone adds text. The routing is tested with marked tables for hi, te, kn, ta, ml, mr and
  bn, through the chat service, and in e2e with a staff override.
- The delay follow-up ("Tell me the reason ...") is recognised in any language's text.
- The English wording of every existing answer is kept, so existing tests still apply. One
  exception: "You can use: nothing yet." for an account without areas now reads "You cannot use
  any area yet." (a sentence of its own, so it can be translated).

## Bugs found and fixed

- `backend/src/modules/whatsapp/whatsapp.module.ts` was not valid UTF-8 (a placeholder with a
  legacy-encoded character); it was replaced by the real module.

## What I tested (real numbers, this container)

Environment: Node 24.22.3, Redis 7, Flutter 3.50.1 (Dart 3.12). **No MongoDB**: see below.

| Check | Result |
|---|---|
| backend `tsc --noEmit` | 0 errors |
| backend eslint on every touched folder | 0 problems |
| backend `npm test` (unit) | **121 suites, 1,215 tests passed** (main dc6710d here: 118 suites / 1,165) |
| new unit: whatsapp-webhook.spec, whatsapp-confirm.spec (signed fake webhook calls, test doubles) | 26 passed |
| new unit: assistant-texts.spec (language routing) | 22 passed |
| new unit: Meta provider sendText | 2 passed |
| packages/shared_localization `flutter test` | 62 passed, 0 failed; analyze 4 infos, all SDK 3.50 deprecations in test files this branch does not touch |
| apps/admin_app `flutter test` | 329 passed, 12 failed: exactly the 12 failing on main dc6710d measured here (payout_test 10, admin_app_test 1, phase5_admin_safety_test 1); main also 329 / 12. The new app secret field is in the existing WhatsApp settings test. analyze 115 issues (main here: 115) |
| backend e2e (whatsapp, chatbot, notifications, messages, system-settings and neighbours) | **Not run**: no MongoDB 7.0 here (see "Checks left for the parent session"). Not counted as passed |

## Not done, and why

- **MongoDB 7.0 and therefore every e2e suite.** `/opt/mm/bin/micromamba` did not exist, and its
  download (micro.mamba.pm) was refused by the network proxy (HTTP 403). I then downloaded the
  conda-forge packages of mongodb 7.0.34 and its libraries, but unpacking them into /opt was
  refused twice by this session's permission checks. I stopped there and did not look for another
  way. The new e2e suite `backend/src/modules/whatsapp/tests/whatsapp-assistant.e2e-spec.ts` (12
  tests) and the new case in `whatsapp-settings.e2e-spec.ts` are written and type-check, but have
  **never been run**.
- **A real WhatsApp message.** Nothing was sent to or received from Meta. Owner steps are in
  `documentation/ai-assistant.md` section 9.
- **Reviewed texts in the seven other languages** for the `assistant…` keys: none exist; English is
  used (no machine translation).
- **Admin messages page:** the ASSISTANT kind and the RECEIVED status show as their raw values (the
  page falls back to the value); no label was added.
- **Customer app:** "Messages sent to me" lists the assistant's WhatsApp replies (SENT rows), but not
  what the person wrote. That is intended, since it is a list of messages sent to the person.

## Decisions for the owner

- Only the message's own Meta timestamp decides the 24-hour window. A message older than 24 hours is
  never answered in free text, even if the person wrote again later, and a late "1" never confirms.
- The webhook answers inline (no queue). The id is stored first, so Meta's retries of a slow answer
  are ignored. If an answer fails after the id is stored, that one message stays unanswered (logged
  without its text).
- The verify token, which any `settings.update` holder could change before, is now Super Admin only,
  like the app secret.
- A number that belongs to a staff, driver or operator account is treated as unknown on WhatsApp.

## Checks left for the parent session

Run on a fresh MongoDB 7.0 single-node replica set, with `*_test` databases (as in
handoff/assistant-followup/REPORT.md):

```
cd backend && npx tsc --noEmit -p tsconfig.json && npm test
cd backend && npm run test:e2e -- --forceExit src/modules/whatsapp src/modules/chatbot src/modules/notifications src/modules/messages src/modules/system-settings src/modules/translations src/modules/authentication/tests/otp-delivery.e2e-spec.ts
cd backend && npm run test:e2e -- --forceExit          # whole suite in batches of 8, fresh mongod per batch
(cd packages/shared_localization && flutter test && flutter analyze)
(cd apps/admin_app && flutter test)                    # the 12 known failures of main only
```

To get MongoDB where micromamba works: `/opt/mm/bin/micromamba create -y -p /opt/mm/envs/mongo -c conda-forge mongodb=7.0`,
then `/opt/mm/envs/mongo/bin/mongod --replSet rs0 --dbpath <fresh dir> --port 27017 --bind_ip 127.0.0.1`
and `rs.initiate()` once.
