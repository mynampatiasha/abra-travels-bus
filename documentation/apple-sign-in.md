# Sign in with Apple (customer app and client portal)

## How it works

1. The app asks Apple for the account through Firebase Authentication:
   the native Apple sheet on iPhone, Apple's web page on Android and in a browser.
2. Firebase returns a signed ID token. The app sends only that token to
   `POST /auth/apple` (customer: audience `CUSTOMER`, client portal: `CLIENT`).
3. The backend verifies the token with Firebase Admin
   (`backend/src/modules/authentication/google_sign_in.ts`): it must be valid,
   issued for our project, come from `apple.com` and carry a verified email.
   The email the phone shows is never trusted on its own.
4. The account is found by its Apple link, or created; an existing account with
   the same email is linked only after its current password is confirmed.

Code: `packages/shared_authentication/lib/src/google_sign_in_button.dart`
(`SocialSignInProvider.apple`), customer `features/authentication/gate/sign_in_flow.dart`,
client portal `features/auth/sign_in_screen.dart`.

## Setup outside the code

### Apple Developer account
- App ID `com.abratravels.customer`: turn on **Sign in with Apple**.
- Create a **Services ID** (for web and Android), turn on Sign in with Apple, and set
  - domain: `abra-travels.firebaseapp.com` (plus your website domains)
  - return URL: `https://abra-travels.firebaseapp.com/__/auth/handler`
- Create a **key** with Sign in with Apple; download the `.p8` file once and note its **Key ID**.
- Note the **Team ID**.

### Firebase console (project `abra-travels`)
- Authentication → Sign-in method → **Apple**: enable, and enter the Services ID,
  Team ID, Key ID and the `.p8` key. The key goes only here, never in the project.
- Authentication → Settings → **Authorised domains**: `localhost` (default) and every
  domain the client portal and customer website run on.
- Project settings → add the **iOS app** `com.abratravels.customer` and the **Android app**
  `com.abratravels.customer` (with its SHA-1 and SHA-256).

### Customer app files
- iPhone: put `GoogleService-Info.plist` in `apps/customer_app/ios/Runner/` and add it to
  the Runner target in Xcode. The Sign in with Apple entitlement is already in
  `ios/Runner/Runner.entitlements` and linked for Debug, Profile and Release; in Xcode,
  Signing & Capabilities should show "Sign in with Apple" once the team is selected.
- Android: put `google-services.json` in `apps/customer_app/android/app/`; the build applies
  the Google services plugin automatically when the file is there.

The client portal runs in a browser only and needs no files: it uses the Firebase web
settings already in the project (`AbraFirebaseConfig`).

## What people see before it is set up
- Apple not enabled in Firebase: "Apple sign-in is not switched on yet. Use your mobile number for now."
- Website not in authorised domains: "Apple sign-in is not allowed on this website yet. Use your mobile number for now."
- Phone build without the Firebase file: "Apple sign-in is not configured. Contact support."
- Closing the Apple sheet or popup: "Apple sign-in was cancelled."

## Testing
- Browser: run the customer app or client portal (`flutter run -d chrome --profile`), open
  sign-in, tick the terms box, press the Apple button. A real Apple ID is needed.
- iPhone: build on a Mac with Xcode, on a real device signed in to an Apple ID.
- Android: the Apple button opens Apple's web page in a browser tab.
- The backend must be running for the sign-in to finish.

App Store rule: an iPhone app that offers Google sign-in must also offer Sign in with
Apple; the customer app shows both.
