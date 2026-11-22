/// Voice for the assistant panel: speech to text for the question and text to
/// speech for the answer. The panel only talks to [AssistantVoice]; each app
/// passes an engine (on-device speech on phones, the browser's speech on the
/// web) or none, and then the voice buttons are hidden. Audio never reaches
/// the assistant or the AI service: only the recognised text is sent, through
/// the same pipeline as typed text. Nothing is recorded or kept.
library;

/// What listening once gave: the recognised text, or a sentence why not
/// (microphone not allowed, no recogniser for the language, nothing heard).
class VoiceHearing {
  const VoiceHearing.heard(String this.text) : problem = null;
  const VoiceHearing.problem(String this.problem) : text = null;

  final String? text;
  final String? problem;
}

/// Thrown by [AssistantVoice.speak] (or [AssistantVoice.listen]) with a
/// sentence for the person, for example when the device has no voice for the
/// language: the panel shows it and the answer stays on the screen.
class AssistantVoiceProblem implements Exception {
  const AssistantVoiceProblem(this.message);
  final String message;
  @override
  String toString() => message;
}

/// A speech engine. Implementations ask for the microphone only when
/// [listen] is called (when the person taps the microphone).
abstract interface class AssistantVoice {
  /// Whether this device or browser can listen at all.
  bool get canListen;

  /// Whether it can read text aloud.
  bool get canSpeak;

  /// Listens once in [localeTag] (for example `te-IN`).
  Future<VoiceHearing> listen(String localeTag);

  /// Reads [text] aloud in [localeTag]; resolves when done.
  Future<void> speak(String text, String localeTag);

  /// Stops listening or speaking.
  Future<void> stop();
}

/// The speech locale of each of the 8 languages of Appendix K.
const Map<String, String> assistantSpeechLocales = <String, String>{
  'en': 'en-IN',
  'hi': 'hi-IN',
  'te': 'te-IN',
  'kn': 'kn-IN',
  'ta': 'ta-IN',
  'ml': 'ml-IN',
  'mr': 'mr-IN',
  'bn': 'bn-IN',
};

String speechLocaleOf(String? language) =>
    assistantSpeechLocales[(language ?? 'en').toLowerCase().split(RegExp('[-_]')).first] ?? 'en-IN';

/// Words that mean "I am in danger" in the 8 languages. When a question
/// (typed or spoken) contains one, the panel shows the SOS line at once. It
/// never raises an SOS by itself.
const List<String> _emergencyWords = <String>[
  // English
  'sos', 'emergency', 'help me', 'unsafe', 'danger', 'harass', 'attack', 'accident', 'assault', 'police',
  // Hindi
  'बचाओ', 'मदद', 'आपातकाल', 'खतरा', 'पुलिस',
  // Telugu
  'సహాయం', 'కాపాడండి', 'ప్రమాదం', 'అత్యవసర',
  // Kannada
  'ಸಹಾಯ', 'ಕಾಪಾಡಿ', 'ಅಪಾಯ', 'ತುರ್ತು',
  // Tamil
  'உதவி', 'காப்பாற்று', 'ஆபத்து', 'அவசர',
  // Malayalam
  'സഹായം', 'രക്ഷിക്കൂ', 'അപകടം', 'അടിയന്തര',
  // Marathi
  'मदत', 'वाचवा', 'धोका',
  // Bengali
  'সাহায্য', 'বাঁচাও', 'বিপদ', 'জরুরি',
];

bool looksLikeEmergency(String text) {
  final lower = text.toLowerCase();
  return _emergencyWords.any((word) {
    if (!RegExp(r'^[a-z ]+$').hasMatch(word)) return lower.contains(word);
    return RegExp('\\b${RegExp.escape(word)}').hasMatch(lower);
  });
}

/// A spoken "confirm" (in the 8 languages) never makes a change: the panel
/// asks for the on-screen Confirm instead.
bool soundsLikeConfirm(String text) => RegExp(
  r'^\s*(confirm|yes|ok|okay|हाँ|हां|पुष्टि|అవును|ಹೌದು|ஆம்|അതെ|होय|হ্যাঁ)\s*[.!]?\s*$',
  caseSensitive: false,
).hasMatch(text);
