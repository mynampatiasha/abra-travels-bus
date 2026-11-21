import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Voice for the driver's assistant: speech to text for the question and
/// text to speech for the answer, so the driver needs no typing on the road.
///
/// The app ships [NoDeviceSpeech] until an on-device speech plugin is added
/// (it needs the plugin in pubspec and the microphone permission on Android
/// and iOS; see handoff/ai-assistant/REPORT.md). With it the microphone
/// button is hidden and typing works as before. Tests use a fake.
abstract interface class DriverSpeech {
  /// Whether this device can listen and speak.
  bool get isAvailable;

  /// Listens once in [language] (en, te, hi, ...) and returns what was said.
  Future<String?> listen(String language);

  /// Reads [text] aloud in [language].
  Future<void> speak(String text, String language);
}

/// No speech engine on this build: voice is switched off.
class NoDeviceSpeech implements DriverSpeech {
  const NoDeviceSpeech();

  @override
  bool get isAvailable => false;

  @override
  Future<String?> listen(String language) async => null;

  @override
  Future<void> speak(String text, String language) async {}
}

final driverSpeechProvider = Provider<DriverSpeech>((ref) => const NoDeviceSpeech());
