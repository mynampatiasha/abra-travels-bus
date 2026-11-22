import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_device_voice/shared_device_voice.dart';
import 'package:shared_ui/shared_ui.dart';

/// Voice for the driver's assistant (speech to text and text to speech), so
/// the driver needs no typing on the road: the phone's own recogniser and
/// voice (speech_to_text, flutter_tts). The microphone is asked for the first
/// time the driver taps the microphone. Where there is no engine (a desktop,
/// tests), [NoDeviceSpeech]: the voice buttons are hidden and typing works.
class NoDeviceSpeech implements AssistantVoice {
  const NoDeviceSpeech();

  @override
  bool get canListen => false;

  @override
  bool get canSpeak => false;

  @override
  Future<VoiceHearing> listen(String localeTag) async =>
      const VoiceHearing.problem('Voice is not available on this phone. Please type.');

  @override
  Future<void> speak(String text, String localeTag) async {}

  @override
  Future<void> stop() async {}
}

final driverSpeechProvider = Provider<AssistantVoice>(
  (ref) => deviceAssistantVoice() ?? const NoDeviceSpeech(),
);
