# AI draft translations: hi, te, kn, ta, ml, mr, bn

Branch `claude/ai-draft-translations` (from `claude/phase11-launch-readiness`, PR #6; origin/main merged in up to `43e90a8`, PR #11, #12, #13 and #16, plus PR #14 (`e34cd16`) via the merge pushed to this branch).

**Every translation in this branch is an AI draft. A native speaker must review each language before launch.** Each ARB file written here starts with `"@@comment": "AI draft translation, pending native-speaker review"`.

## What was done

- **Pack exported.** `documentation/translations/abra-translation-pack.csv` was exported with `translation_pack.py export` (main's version of the tool). It holds 1865 English messages: shared 44, customer_app 613, admin_app 1030, client_portal 111, driver_app 67.
- **All 7 languages filled** for every app, following the style rules:
  - neutral, everyday standard language; polite form; gender-neutral where the language allows;
  - English loanwords and brand names kept (bus, ticket, PNR, OTP, SOS, UPI, GST, KYC, Razorpay, WhatsApp…);
  - the same meaning as the English; buttons no longer than about 1.5x the English;
  - `{placeholders}`, ICU plural syntax, ₹, numbers and line breaks unchanged.
- **Driver rows.** The driver app's earlier Telugu and Hindi were kept. Only clear mistakes were fixed (16 changes, listed below). kn, ta, ml, mr and bn are new AI drafts. Since PR #11 the driver texts are in `apps/driver_app/l10n/driver_<lang>.arb` and were imported there.
- **Glossaries.** `documentation/translations/glossary_<lang>.md` for all 7 languages: 119 terms each (booking, seat, fare, refund, cancel, payout, commission, operator, SOS, sign in…), with notes on politeness and loanwords. Every translation uses the glossary word for each concept.
- **Review list.** `documentation/translations/review_priority.md` lists 526 messages for reviewers to check first (table: app | key | why | English). The selection rule is described below.
- **Documentation.** `documentation/multilingual.md` now says that translations are AI drafts pending native review. It explains how to mark a language reviewed and has a status table for the 7 languages.
- **Imported.** The pack was imported with `--dry-run` first (0 refused), then with `--comment="AI draft translation, pending native-speaker review"`. `translation_pack.py backend-catalogue` was run afterwards; the backend catalogue holds 1865 English messages in 5 namespaces.
- **Unchanged:** English text, keys, and Dart/TS app code. The only code changes are to the pack tool and two tests (see below).

### `status` after the import

```
app               en    hi    te    kn    ta    ml    mr    bn
shared            44    44    44    44    44    44    44    44
customer_app     613   613   613   613   613   613   613   613
admin_app       1030  1030  1030  1030  1030  1030  1030  1030
client_portal    111   111   111   111   111   111   111   111
driver_app        67    67    67    67    67    67    67    67
```

### Pack tool changes (`documentation/_tools/translation_pack.py`, on top of main's version)

- `import ... --comment=TEXT` writes `"@@comment": TEXT` into every ARB file it writes. The comment stays at the top of the file, after `@@locale`, on every later import.
- Leading and trailing spaces of the English message are kept. Before this, `authAgreeAnd` (" and ") lost its spaces and the words ran together.
- My earlier fix for ICU branch words being read as placeholders was dropped. Main's ICU-aware `placeholders()` parser covers that case.

### Test changes, and why

The two tests below asserted that the other languages had no translations or fell back to English. That is no longer true by design.

- `packages/shared_localization/test/abra_localizations_test.dart`: the "priority language" test now expects Kannada to show its bundled text. English fallback is still covered by the partial-translations test.
- `apps/driver_app/test/driver_languages_test.dart`:
  - Telugu and Hindi keep the app's earlier text, and all 7 languages have all 67 driver keys with the AI-draft comment;
  - Kannada shows its bundled text;
  - fallback is still covered by the "a key missing in Telugu falls back to English" test.

## Review priority: how the 526 messages were chosen

Every CSV row was matched, in this order (first match wins), by key prefix or by English wording (case-insensitive):

| Category | Messages | Matched by |
|---|---|---|
| SOS / safety | 71 | `sos*`, `helpline*`, `contact*`, `share*`, `routeWomenSafety`, `trackSos`, `msgKindSosAlert`, `amenityEmergencyExit`; or the words safety, emergency, SOS, 112, police |
| refund | 40 | `refund*`, `statusRefund*`, `tdRefund*`, `msgKindRefund*`; or "refund" |
| cancellation | 37 | `cancel*`, `tdCancel*`, `routeCancel*`, `tripCancel*`, `msgKind…Cancelled`; or "cancell" |
| payment / fare / fee / GST | 167 | `pay*`, `fare*`, `coupon*`, `hold*`, `seatTotal`, `tripFare`, `comm(Amt\|Fare)*`…; or pay, fare, fee, GST, ₹, amount, price, money, debited |
| commission / payout / settlement / bank | 128 | `comm*`, `opd(Payout\|Bank\|Mode\|Verify\|Commission)*`, `opPayout*`…; or payout, settle, commission, bank account, IFSC |
| legal / terms / privacy | 7 | `termsAgree`, `authAgree*`, `authTerms`, `infoTerms`, `infoPrivacy`, `offersTerms`; or terms, privacy, policy |
| permission / access / account security | 70 | `access*`, `stateForbidden`, `stateUnauthorized`, `settings(ReadOnly\|Security\|Mfa\|Session\|Password)*`, `mfa*`, `signInError*`, `authError*`, `validationPassword*`, `invite(Help\|Password\|Mismatch)`; or permission, two-step, disabled, suspend |
| booking rules (money impact) | 6 | `settings(HoldSeconds\|MaxSeats\|CutoffMinutes\|AdvanceDays\|BookingNotice)` |

## Spot check

For each language, 30 random messages (seed 20261122) and every message in `review_priority.md` were back-translated to English and compared with the source.

| Language | Result |
|---|---|
| hi | All checked; no corrections. Notes: "Before {hours} hours" can read two ways; "Back to review" is rendered as "back to the check page"; the `{seconds}` SOS label is longer; "(Rs)" became ₹. |
| te | All checked; no corrections. Note: "Choose which one" (commission rule target) is borderline. |
| kn | 2 corrections (below). |
| ta | No corrections. |
| ml | No corrections. |
| mr | No corrections. Note: "माझे प्रवास कडे परत जा" and "साइन इन कडे परत जा" keep the screen name before कडे; a reviewer may restyle them. |
| bn | 1 correction (two keys, below). |

### Corrections made

- **All 7 languages, admin_app `msgColTo` and `msgDetailTo`.** "To" here means the message recipient, but the text had been copied from the search screen's "To" (destination). Now "to whom": hi किसे, te ఎవరికి, kn ಯಾರಿಗೆ, ta பெறுநர், ml സ്വീകർത്താവ്, mr कोणाला, bn প্রাপক.
- **ta, admin_app `settingsCompanyPhone`.** Had been copied from the device-preview label போன். Now தொலைபேசி.
- **kn, customer_app `sosIntro`.** "Alert your contacts" used the wrong case (ಸಂಪರ್ಕಗಳಿಗೆ ಎಚ್ಚರಿಸಲು). Now ಸಂಪರ್ಕಗಳನ್ನು ಎಚ್ಚರಿಸಲು.
- **kn, admin_app `bnColRuns`.** The banner schedule column "Runs" had been translated as "when does it run (move)". Now ಅವಧಿ ("period").
- **bn, customer_app `sortDepartureEarliest` and `sortDepartureLatest`.** These read "the ones that leave earlier, earlier". Now ছাড়ার সময়: আগেরটি আগে / পরেরটি আগে.
- **Fixed while translating:**
  - hi: two slips (भेजने से पहले; Abra Travels बस मालिक पोर्टल); language names made consistent; a gendered driver greeting made neutral;
  - ml and mr: one message each made gender-neutral.

### Driver app: clear mistakes fixed in the existing te/hi (16)

Most of these are imperatives changed to the polite form in Telugu, or the earlier text was shorter than the English.

```
hi no_trip_today     'आज कोई ट्रिप नहीं' -> 'आज कोई सक्रिय ट्रिप नहीं'
hi trips_appear_here 'ऑपरेटर की नई ट्रिप यहाँ दिखेंगी।' -> 'आपके ऑपरेटर की नई ट्रिप यहाँ दिखेंगी।'
hi open_trip         'ट्रिप विवरण खोलें' -> 'ट्रिप विवरण और यात्री खोलें'
hi save_draft        'ड्राफ्ट सहेजें' -> 'ड्राफ़्ट सेव करें'
hi ai_greeting       greeting completed with the rest of the English (next stop, boarding count, not checked in, report a delay)
te open_trip         'ట్రిప్ వివరాలు తెరవండి' -> 'ట్రిప్ వివరాలు, ప్రయాణికులను తెరవండి'
te start_trip        'ట్రిప్ ప్రారంభించు (చెక్‌లిస్ట్)' -> 'ట్రిప్ ప్రారంభించండి (చెక్‌లిస్ట్)'
te report_delay      'ఆలస్యం నివేదించు' -> 'ఆలస్యాన్ని నివేదించండి'
te end_trip          'ట్రిప్ ముగించు' -> 'ట్రిప్ ముగించండి'
te resume_trip       'ట్రిప్ కొనసాగించు' -> 'ట్రిప్ కొనసాగించండి'
te report_delay_title 'ట్రిప్ ఆలస్యం నివేదించు' -> 'ట్రిప్ ఆలస్యాన్ని నివేదించండి'
te report_now        'ఇప్పుడు నివేదించు' -> 'ఇప్పుడే నివేదించండి'
te save_draft        'డ్రాఫ్ట్ సేవ్ చేయి' -> 'డ్రాఫ్ట్ సేవ్ చేయండి'
te mark_all_read     'అన్నీ చదివినట్లు గుర్తించు' -> 'అన్నీ చదివినట్లు గుర్తించండి'
te ai_greeting       greeting completed with the rest of the English
te ai_report_delay   '30 నిమిషాల ఆలస్యం నివేదించు' -> '30 నిమిషాల ఆలస్యాన్ని నివేదించండి'
```

(These are the older driver key names. In the CSV they appear under main's renamed keys, such as `driverTabHome`.)

## Checks (run here, after merging main `dc6710d`)

| Check | Command | Result |
|---|---|---|
| Pack status | `python3 documentation/_tools/translation_pack.py status` | every app full in all 7 languages (table above) |
| Import dry run | `translation_pack.py import <pack> --dry-run` | 0 refused |
| Backend | `cd backend && npm test` (Node 24.22.3) | 118 suites, 1165 tests passed, including "is identical to the ARB files" |
| shared_localization | `flutter test` | 62 passed |
| customer_app | `flutter test` | 292 passed |
| client_portal | `flutter test` | 100 passed |
| driver_app | `flutter test` | 42 passed |
| admin_app | `flutter test` | 329 passed, 12 failed: exactly the known payout_test 10, admin_app_test 1 (operators detail/suspend) and phase5_admin_safety_test 1. Nothing new. |

`git checkout pubspec.lock apps/driver_app/analysis_options.yaml` was run after the Flutter runs.

Environment notes:
- Flutter 3.50.1 was installed into `/opt/flutter` for these runs.
- The default Node 22 cannot run the backend Jest tests (ESM `require`), so Node 24.22.3 was installed into `/opt/node24`.
- The proxy here blocks the CanvasKit CDN (www.gstatic.com), so the web builds for screenshots used `--no-web-resources-cdn`.

## Screenshots (`handoff/ai-translations/screenshots/`)

Flutter web profile builds against a stubbed API, captured with Playwright.

- **Customer app, te and hi** (`customer_1-welcome`, `2-language`, `2b-home`, `3-results`, `4-trip`, `5-seats`): translated. All texts fit; no overflow seen, so none needed fixing.
- **Admin sign-in, te and hi, desktop and phone:** translated and fits.
- **Admin dashboard and trips after sign-in** (`admin_dashboard_desktop_te_hardcoded_english.png`, `admin_trips_desktop_hi_hardcoded_english.png`): **mostly English, even with Telugu or Hindi selected.** The text is hard-coded in Dart, not read from the ARB files, so translating cannot fix it.

### Finding: hard-coded English in the apps (not fixed here; app code was out of scope)

Approximate count of UI string literals in `lib/` (heuristic regex):

| App | Literals | Files | Notes |
|---|---|---|---|
| admin_app | ~1230 | 38 | biggest file `admin_shell.dart` (109); only 835 of the 1030 admin ARB keys are used in `lib/` |
| client_portal | ~900 | 24 | |
| driver_app | ~120 | 11 | |
| customer_app | ~80 | 18 | e.g. `popular_routes_section.dart` shows "Not connected yet - built in Phase 7" |

Other findings:
- The dashboard card labels come from the server in English.
- The apps bundle no Indic fonts. On the web, Noto fonts are fetched from Google Fonts at run time.

A follow-up task should move these literals onto ARB keys, export the pack again and translate the new rows.

## What native reviewers must do

For each language:

1. Open `documentation/translations/abra-translation-pack.csv` and read `glossary_<lang>.md`. Correct the glossary first if a term is wrong; one word per concept.
2. Check every row in `review_priority.md` first (money, refund, cancellation, payment, SOS, legal, permissions), then the rest of the language's column.
3. Keep every `{placeholder}`, every plural form (`{count, plural, one{…} other{…}}`), ₹, numbers and line breaks exactly as they are. Keep buttons short (about 1.5x the English at most).
4. Look at the screens in the app (the language picker switches at once) for anything cut off or wrong in context.

## How to load reviewer corrections

```
python3 documentation/_tools/translation_pack.py import <corrected.csv> --dry-run     # repeat until nothing is refused
python3 documentation/_tools/translation_pack.py import <corrected.csv> "--comment=Native review: <lang>, <reviewer>, <date>"
python3 documentation/_tools/translation_pack.py backend-catalogue
python3 documentation/_tools/translation_pack.py status
```

- To mark one language reviewed, import a copy of the pack that holds text only in that language's column. That way only its ARB files get the "Native review" comment.
- Update the status table in `documentation/multilingual.md` in the same pull request.
- A text changed by staff in the admin Translations editor is a runtime override and does not touch the ARB files. Export from the editor to include those changes in the pack.

**Run `translation_pack.py backend-catalogue` after every import and after every merge that changes ARB files.** The backend test "is identical to the ARB files" fails until it is run.

## Update after merging main `43e90a8` (PR #16)

- **New English-only messages.** PR #16 added 30 English messages: 28 shared assistant texts and 2 admin WhatsApp texts. They are left untranslated in all 7 languages, so the apps show English until they are translated and reviewed. `status` now shows shared 72 en / 44 per language and admin_app 1032 / 1030.
- **`settingsWebhookHelp` re-drafted.** PR #16 changed this admin message's English. The old translations said the opposite ("saving it does not enable incoming webhooks"), so it was re-drafted in all 7 languages (AI draft, URL kept exactly).
- **Translations e2e (`backend/src/modules/translations/tests/translations.e2e-spec.ts`).** The tests assumed the 7 languages were empty and that the driver Hindi was the old text. Every assertion keeps its intent, but the expected rows and counts now come from `BUNDLED_CATALOGUE` at test time:
  - the missing report and the missing-only filter: counts are derived from the bundled files, and the gap that an edit closes is a shared key still missing in every language (`assistantDevFullAccess`);
  - the import: its "good" row is that same key in Hindi and Tamil;
  - the export: expects the bundled texts plus the earlier Telugu override, and a second export of `shared` checks the imported and edited texts and round-trips unchanged.

  When `assistantDevFullAccess` gets translated, pick another key from `gapsOf('shared', …)`.
- **Checks here:**

  | Check | Result |
  |---|---|
  | backend `npm test` | 121 suites, 1215 tests passed |
  | `tsc` | 0 errors |
  | shared_localization | 62 passed |
  | customer_app | 292 passed |
  | admin_app | 329 passed, 12 failed (the same 12 known) |

  The Translations e2e suite was **not run here**: this container has no MongoDB and no Docker daemon, so it is left for a run with MongoDB.
