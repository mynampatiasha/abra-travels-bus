# Driver app: Android and iOS builds

The driver app (`apps/driver_app`) builds for the web, Android and iOS. The phone projects were
made with `flutter create --platforms=android,ios --org com.abratravels --project-name driver_app .`
(Flutter 3.47.9) and the ids were then set by hand, because the tool would have given
`com.abratravels.driver_app` (Android) and `com.abratravels.driverApp` (iOS).

| | Driver app | Customer app (same pattern) |
|---|---|---|
| Android `applicationId` and `namespace` | `com.abratravels.driver` | `com.abratravels.customer` |
| iOS bundle id | `com.abratravels.driver` (tests `com.abratravels.driver.RunnerTests`) | `com.abratravels.customer` |
| Name on the phone | Abra Driver | Abra Travels |

`apps/driver_app/test/platform_ids_test.dart` fails if an id or a permission below changes.

## Permissions and why

| Permission | Platform | Why | When it is asked |
|---|---|---|---|
| `INTERNET` | Android | Every screen talks to the Abra API. | Never asked (install-time). |
| `RECORD_AUDIO` | Android | The assistant's microphone (`speech_to_text` in `packages/shared_device_voice`). Only the recognised text is used; nothing is recorded. | When the driver taps the microphone in the assistant. |
| `<queries>` for `android.speech.RecognitionService` and `android.intent.action.TTS_SERVICE` | Android 11+ | Lets the app find the phone's speech recogniser and text-to-speech voices ("Speak replies"). | Not a permission prompt. |
| `NSMicrophoneUsageDescription` | iOS | Same microphone use, with the text shown by iOS. | When the driver taps the microphone. |
| `NSSpeechRecognitionUsageDescription` | iOS | iOS turns the spoken question into text. | When the driver taps the microphone. |

Backups are off on Android (`allowBackup="false"`), as in the customer app, so session data never
leaves the phone through cloud backup.

## Location: not declared yet, on purpose

The driver app has no geolocation plugin today. `lib/features/tracking/tracking_driver_screen.dart`
(`_sendGpsPing`) and `lib/features/sos/sos_driver_screen.dart` send the fixed coordinates
17.3850, 78.4867 instead of the phone's position. Declaring location permissions would ask the
driver for access the app never uses, so they are added with the real GPS work, which needs an
owner decision on background tracking (Android `ACCESS_BACKGROUND_LOCATION` and the iOS "Always"
text need store justification). When it is built: Android `ACCESS_FINE_LOCATION`,
`ACCESS_COARSE_LOCATION` (and `FOREGROUND_SERVICE_LOCATION` for tracking with the screen off);
iOS `NSLocationWhenInUseUsageDescription` (and `NSLocationAlwaysAndWhenInUseUsageDescription` with
`UIBackgroundModes` `location` if tracking continues in the background).

## Not checked in this container

No Android SDK or Xcode here: `flutter build apk` and `flutter build ios` were not run. The web
build (`flutter build web`), `flutter analyze` and `flutter test` were.
