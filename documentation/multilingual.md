# Multilingual Architecture

Languages at launch: English (`en`, default), Kannada (`kn`), Telugu (`te`), Hindi (`hi`), Tamil (`ta`), Malayalam (`ml`), Marathi (`mr`), Bengali (`bn`). Adding a language = a row in `languages` + translation files; no code change.

## Flutter

- Each app adds its own messages in `apps/<app>/l10n/<app>_<locale>.arb`; they are merged with the shared ones at start-up (`MergedTranslationSource`).
- `packages/shared_localization` holds ARB files (`l10n/app_en.arb`, `app_kn.arb`, ...). They are loaded at runtime (not `gen-l10n`), so a language is added as data: an ARB file plus an entry in `AbraLocaleConfig`. Any BCP-47 locale is accepted (script and region included); layout direction (RTL/LTR) follows the locale.
- Lookup order per key: region (`es-MX`) → language (`es`) → English. English is the source and is complete.
- Translations are AI drafts pending native-speaker review (owner decision, November 2026; this replaces the earlier rule that no machine-made text ships). All seven other launch languages are filled for shared, customer_app, admin_app, client_portal and driver_app from `documentation/translations/abra-translation-pack.csv`; every ARB file written from the AI draft carries `"@@comment": "AI draft translation, pending native-speaker review"` (the driver app's earlier Telugu and Hindi were kept and only clear mistakes fixed). After an import, run `translation_pack.py backend-catalogue` so the backend's bundled catalogue matches the ARB files. Terms follow `documentation/translations/glossary_<lang>.md`; `documentation/translations/review_priority.md` lists the money, refund, cancellation, payment, safety/SOS, legal and permission messages to check first.
- Marking a language reviewed: the native reviewer corrects that language's column in the CSV (review_priority.md first, then the rest), keeps every `{placeholder}` and plural form exactly, then runs `python3 documentation/_tools/translation_pack.py import <pack.csv> --dry-run` until nothing is refused, and imports a copy of the pack that holds text only in their language column with `--comment="Native review: <lang>, <reviewer>, <date>"`. That comment replaces the AI-draft comment in that language's ARB files, and the table below is updated in the same pull request. A language stays marked "AI draft" until all of its messages have been reviewed.

| Language | Status |
|---|---|
| Hindi (hi) | AI draft, pending native-speaker review |
| Telugu (te) | AI draft, pending native-speaker review |
| Kannada (kn) | AI draft, pending native-speaker review |
| Tamil (ta) | AI draft, pending native-speaker review |
| Malayalam (ml) | AI draft, pending native-speaker review |
| Marathi (mr) | AI draft, pending native-speaker review |
| Bengali (bn) | AI draft, pending native-speaker review |
- Keys are constants in `AbraStrings`; tests keep them identical to `app_en.arb` and reject unknown keys or changed placeholders in other languages.
- Translations are display text only. Permissions, roles, prices, booking and payment state always come from the backend as language-independent keys and values.
- Runtime overrides: on start, and whenever the language changes, the app fetches `GET /translations?namespace=<app>&language=<tag>&since=<version>` for its own namespace and `shared` (namespaces: `shared`, `customer`, `admin`, `portal`, `driver`), for the chosen language and English. `ServerTranslationOverrides` (shared_localization) keeps the texts and the version on the device, so the cached texts show at once and without a connection, and layers them over the bundled ARB values (the app's namespace wins over `shared`). A change with `text: null` means staff removed it and the bundled text applies again. Missing key → English → missing key logged once.
- Placeholders are the ICU argument names (`{name}`, `{count, plural, ...}`); words inside plural branches are text. `MessagePlaceholders` (Flutter), `translation-placeholders.ts` (backend) and `translation_pack.py` use the same rule, and a translation must have exactly the placeholders of the English message.
- The driver app uses the same files: `apps/driver_app/l10n/driver_<locale>.arb` (`AssetTranslationSource(filePrefix: 'driver_')` over the shared files), and its picker offers the 8 languages of `AbraLocaleConfig.priorityLanguages`.
- No user-facing string literals in widgets; a `custom_lint` rule flags literals inside `Text()`.
- Selected language is saved on the user (`preferredLanguage`) and locally for guests. Changing it rebuilds the app immediately.
- Fonts: Noto Sans subsets for each script.

## Backend

- `Accept-Language` or user preference → `RequestContext.language`.
- API error messages, notification templates, ticket PDF, WhatsApp replies and CMS content are language-keyed.
- City names, content pages and banner titles store `translations: { kn: ..., te: ... }`.

## Next.js public website

Locale routes such as `/kn/bus-tickets/bengaluru-to-tirupati`, with `hreflang` alternates and localized metadata.

## Admin

System › **Translations** (admin app): search every app text in one language (key, English or text; missing-only filter), change or undo one text, missing-translation report per language and app, CSV export (the translation pack format, with what the apps show today) and CSV import (checked first, then saved). Backend: `GET/PUT /admin/translations`, `GET /admin/translations/missing`, `GET /admin/translations/export`, `POST /admin/translations/import?dryRun=`; staff only, `content.read` to look and `content.manage` to change (no separate languages permission key); every change audited (`translation.saved`, `translation.removed`, `translation.imported`, `translation.exported`). A text whose placeholders differ from English is refused. Nothing is machine translated by this feature. The backend knows the bundled texts from `bundled-catalogue.generated.ts`, written by `translation_pack.py backend-catalogue` (a unit test fails when it differs from the ARB files).

Not built yet: the Languages screen (activate a language, set the default).


## Assistant

The assistant answers in the language of the message's script when it is one of the 8 languages
(Telugu, Kannada, Tamil, Malayalam, Bengali, Devanagari as Hindi, or Marathi when the app or
profile is Marathi), else the app's language, `Accept-Language`, the profile language, English.
The model is told the language; the development assistant (no AI key) answers in English. Voice
uses the speech locales en-IN, hi-IN, te-IN, kn-IN, ta-IN, ml-IN, mr-IN, bn-IN. Words of danger in
the 8 languages show the SOS line. See ai-assistant.md.
