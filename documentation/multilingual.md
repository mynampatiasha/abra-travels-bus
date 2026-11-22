# Multilingual Architecture

Languages at launch: English (`en`, default), Kannada (`kn`), Telugu (`te`), Hindi (`hi`), Tamil (`ta`), Malayalam (`ml`), Marathi (`mr`), Bengali (`bn`). Adding a language = a row in `languages` + translation files; no code change.

## Flutter

- Each app adds its own messages in `apps/<app>/l10n/<app>_<locale>.arb`; they are merged with the shared ones at start-up (`MergedTranslationSource`).
- `packages/shared_localization` holds ARB files (`l10n/app_en.arb`, `app_kn.arb`, ...). They are loaded at runtime (not `gen-l10n`), so a language is added as data: an ARB file plus an entry in `AbraLocaleConfig`. Any BCP-47 locale is accepted (script and region included); layout direction (RTL/LTR) follows the locale.
- Lookup order per key: region (`es-MX`) → language (`es`) → English. English is complete; the seven other launch languages currently ship without translations and show English until reviewed translations are supplied (no machine-made text is bundled).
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
