# Play Store release: customer app and driver app

Release builds use the live server without any `--dart-define`:

| App | Folder |
|---|---|
| Customer | `apps/customer_app` |
| Driver | `apps/driver_app` |

Both use `https://api.abra-travels.com` (the Abra backend at `/api/v1/`; the live updates connect
to the same address over `wss://`). Both apps therefore use the same live database.
The driver app signs the same way as the customer app: do the steps below in
`apps/driver_app/android` too, and build with `flutter build appbundle --release`.

## One-time: upload key

1. From `apps/customer_app/android`, create the upload keystore (you choose the passwords):

   ```
   keytool -genkeypair -v -keystore upload-keystore.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
   ```

2. Copy `key.properties.example` to `key.properties` and fill in the passwords.
3. **Back up `upload-keystore.jks` and the passwords** somewhere safe (password manager, offline drive).
   Both files are git-ignored. With Play App Signing, a lost upload key can be reset through
   Play Console support, but it takes days.

Without `key.properties` a release build is signed with the debug key (Gradle prints a warning)
and the Play Store rejects it.

## Each release

1. Raise `version:` in `apps/customer_app/pubspec.yaml` (the number after `+` must go up every upload).
2. From `apps/customer_app`:

   ```
   flutter build appbundle --release --dart-define=ABRA_ENV=production --dart-define=ABRA_API_BASE_URL=https://<your-api-host>
   ```

   Add the `ABRA_FIREBASE_*` defines too if Google sign-in is used.
3. Upload `build/app/outputs/bundle/release/app-release.aab` in Play Console.

## Before the first submission

- `android/app/google-services.json` from Firebase, if push notifications should work.
- Privacy policy URL, Data Safety form (microphone for the assistant, notifications, account data).
- Store listing: 512x512 icon, 1024x500 feature graphic, at least 2 phone screenshots.
