# Localization Status & Owner Note

## 1. Overview
The Abra Travels public website supports 8 languages:
* English (`en`) - Default root locale
* Kannada (`kn`)
* Telugu (`te`)
* Hindi (`hi`)
* Tamil (`ta`)
* Malayalam (`ml`)
* Marathi (`mr`)
* Bengali (`bn`)

---

## 2. What Is Translated in the 7 Non-English Locales
The message catalogs in `messages/*.json` provide translated strings for the global UI frame and interactive controls on every page:
* **Header & Navigation (`nav`)**: Bus tickets, Routes, Offers, Track bus, Partner with us, Help, Get app.
* **Hero Search Banner (`hero` & `search`)**: Main headline, subheadline, origin/destination inputs, date selector, swap action, and "Search buses" CTA.
* **Why Abra Features (`why`)**: Verified operators, Live GPS tracking, Women safety, and Instant refund policy snippets.
* **Popular Routes Row (`popularRoutes`)**: Header and subheader.
* **Promotional Offers (`offers`)**: Header, description, and "Copy code" / "Copied" interactions.
* **App Download Section (`app`)**: App store headline and feature highlights.
* **Cookie Banner (`cookie`)**: Mandatory consent disclosure and action buttons.
* **Footer (`footer`)**: Company address, customer helpline, and navigation section titles.

---

## 3. What Remains English Only Across All Locales
The following pages and dynamic content modules currently render in **English only** across all 7 non-English locales:
1. **Legal & Compliance Pages**:
   * Terms & Conditions (`/terms`)
   * Privacy Policy (`/privacy`)
   * Cancellation & Refund Policy (`/refund`)
   * Grievance Redressal Policy (`/grievance`)
   * About Us (`/about`)
2. **Help Centre & FAQs**:
   * Full FAQ questions and answers fetched dynamically from the CMS/API (`/help/[[...slug]]`).
3. **Operator Profiles**:
   * Bus operator bios, company descriptions, and terms (`/operators/[operatorSlug]`).
4. **Travel Guides**:
   * Editorial long-form guide articles (`/guides/[slug]`).

---

## 4. Action Required for Phase 11
* **Native-Speaker Review**: All machine/draft translations currently present in `messages/*.json` (`kn`, `te`, `hi`, `ta`, `ml`, `mr`, `bn`) must undergo a comprehensive linguistic and cultural review by native speakers during **Phase 11 (Launch Readiness & Multi-language Polish)**.
* **Legal Translations**: Authoritative translations of legal contracts and cancellation policies should be approved by Abra compliance before replacing English originals.
