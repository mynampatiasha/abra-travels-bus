import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_ui/shared_ui.dart';

/// Voice for the driver's assistant (speech to text and text to speech), so
/// the driver needs no typing on the road.
///
/// The app ships [NoDeviceSpeech] until an on-device speech plugin is added
/// (speech_to_text and flutter_tts in pubspec, plus the microphone permission
/// on Android and iOS: an owner step, see handoff/ai-assistant/REPORT.md).
/// With it the voice buttons are hidden and typing works as before.
class NoDeviceSpeech implements AssistantVoice {
  const NoDeviceSpeech();

  @override
  bool get canListen => false;

  @override
  bool get canSpeak => false;

  @override
  Future<VoiceHearing> listen(String localeTag) async =>
      const VoiceHearing.problem('Voice is not available on this phone yet. Please type.');

  @override
  Future<void> speak(String text, String localeTag) async {}

  @override
  Future<void> stop() async {}
}

final driverSpeechProvider = Provider<AssistantVoice>((ref) => const NoDeviceSpeech());
