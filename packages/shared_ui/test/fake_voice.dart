import 'package:shared_ui/shared_ui.dart';

/// Speech double: hears the queued phrases (or a problem), records what was read aloud.
class FakeVoice implements AssistantVoice {
  FakeVoice({this.canListen = true, this.canSpeak = true, List<VoiceHearing>? hearings})
    : hearings = hearings ?? <VoiceHearing>[];

  @override
  final bool canListen;
  @override
  final bool canSpeak;
  final List<VoiceHearing> hearings;
  final List<String> locales = <String>[];
  final List<String> spoken = <String>[];
  int stops = 0;

  @override
  Future<VoiceHearing> listen(String localeTag) async {
    locales.add(localeTag);
    return hearings.isEmpty ? const VoiceHearing.problem('Nothing was heard.') : hearings.removeAt(0);
  }

  @override
  Future<void> speak(String text, String localeTag) async {
    locales.add(localeTag);
    spoken.add(text);
  }

  @override
  Future<void> stop() async => stops += 1;
}
