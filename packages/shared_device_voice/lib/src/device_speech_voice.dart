import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_tts/flutter_tts.dart';
import 'package:shared_ui/shared_ui.dart';
import 'package:speech_to_text/speech_recognition_error.dart';
import 'package:speech_to_text/speech_recognition_result.dart';
import 'package:speech_to_text/speech_to_text.dart';

import 'is_phone.dart';

/// The names of the 8 languages, for the sentences the person reads.
const Map<String, String> _languageNames = <String, String>{
  'en': 'English',
  'hi': 'Hindi',
  'te': 'Telugu',
  'kn': 'Kannada',
  'ta': 'Tamil',
  'ml': 'Malayalam',
  'mr': 'Marathi',
  'bn': 'Bengali',
};

String _languageName(String localeTag) =>
    _languageNames[localeTag.toLowerCase().split(RegExp('[-_]')).first] ?? localeTag;

/// `te-IN` and `te_IN` are the same locale.
String _normal(String localeTag) => localeTag.replaceAll('_', '-').toLowerCase();

/// The phone's own speech for the assistant: the phone's speech recogniser
/// (`speech_to_text`) for the question and its text-to-speech voice
/// (`flutter_tts`) for the answer.
///
/// - The microphone permission is asked only when the person taps the
///   microphone (the first [listen]), never at start-up.
/// - Only the recognised text leaves this class (shown in the question box
///   first, sent like typed text); no audio is kept or sent to the AI service.
///   The recogniser is the phone's own (Google on Android, Apple on iPhone),
///   which may use its maker's online service.
/// - When the phone has no recogniser or no voice for the language, a clear
///   sentence says so ([VoiceHearing.problem], [AssistantVoiceProblem]).
class DeviceSpeechVoice implements AssistantVoice {
  DeviceSpeechVoice({
    SpeechToText? recogniser,
    FlutterTts? tts,
    bool? supported,
    TargetPlatform? platform,
    this.listenFor = const Duration(seconds: 30),
    this.pauseFor = const Duration(seconds: 3),
  }) : _recogniser = recogniser ?? SpeechToText(),
       _tts = tts ?? FlutterTts(),
       _platform = platform ?? defaultTargetPlatform,
       supported = supported ?? runsOnPhone;

  final SpeechToText _recogniser;
  final FlutterTts _tts;
  final TargetPlatform _platform;

  /// Android or iPhone: the plugins have a recogniser and a voice there.
  final bool supported;

  /// The longest question, and the silence that ends it.
  final Duration listenFor;
  final Duration pauseFor;

  bool _ready = false;
  Completer<VoiceHearing>? _hearing;

  @override
  bool get canListen => supported;

  @override
  bool get canSpeak => supported;

  static const String notAllowed =
      'The microphone is not allowed, or this phone cannot recognise speech. '
      'Allow the microphone for this app in the phone settings, or type your question.';

  static String noRecogniser(String localeTag) =>
      'This phone has no speech recogniser for ${_languageName(localeTag)}. '
      'Please type, or add ${_languageName(localeTag)} to the phone\'s voice typing.';

  static String noVoice(String localeTag) =>
      'This phone cannot read answers aloud in ${_languageName(localeTag)}. '
      'The answer is on the screen.';

  void _finish(VoiceHearing hearing) {
    final pending = _hearing;
    if (pending != null && !pending.isCompleted) pending.complete(hearing);
  }

  void _onError(SpeechRecognitionError error, String localeTag) {
    final message = error.errorMsg;
    if (message.contains('language')) {
      _finish(VoiceHearing.problem(noRecogniser(localeTag)));
    } else if (message.contains('permission') || message.contains('insufficient')) {
      _finish(const VoiceHearing.problem(notAllowed));
    } else {
      // No match, timeout, busy: "nothing was heard" in the panel
      _finish(const VoiceHearing.heard(''));
    }
  }

  String _listeningLocale = 'en-IN';

  @override
  Future<VoiceHearing> listen(String localeTag) async {
    if (!supported) {
      return const VoiceHearing.problem('Voice is not available on this device. Please type.');
    }
    _listeningLocale = localeTag;
    // The permission prompt comes here, on the first tap of the microphone
    if (!_ready) {
      try {
        _ready = await _recogniser.initialize(
          onError: (error) => _onError(error, _listeningLocale),
          onStatus: (status) {
            // Stopped without a final result: nothing was heard
            if (status == SpeechToText.doneStatus) _finish(const VoiceHearing.heard(''));
          },
        );
      } catch (_) {
        _ready = false;
      }
      if (!_ready) return const VoiceHearing.problem(notAllowed);
    }

    // Is there a recogniser for this language? Android lists only the on-device ones (its online
    // recogniser may still know the language), so only an iPhone's list is final
    final locales = await _recogniser.locales();
    final wanted = _normal(localeTag);
    final match = locales.where((l) => _normal(l.localeId) == wanted).firstOrNull;
    if (match == null && locales.isNotEmpty && _platform == TargetPlatform.iOS) {
      return VoiceHearing.problem(noRecogniser(localeTag));
    }

    final hearing = Completer<VoiceHearing>();
    _hearing = hearing;
    await _recogniser.listen(
      listenOptions: SpeechListenOptions(
        localeId: match?.localeId ?? localeTag.replaceAll('-', '_'),
        listenFor: listenFor,
        pauseFor: pauseFor,
        partialResults: false,
        cancelOnError: true,
        listenMode: ListenMode.confirmation,
      ),
      onResult: (SpeechRecognitionResult result) {
        if (result.finalResult) _finish(VoiceHearing.heard(result.recognizedWords));
      },
    );
    return hearing.future;
  }

  @override
  Future<void> speak(String text, String localeTag) async {
    if (!supported || text.trim().isEmpty) return;
    final available = await _tts.isLanguageAvailable(localeTag);
    if (available != true) throw AssistantVoiceProblem(noVoice(localeTag));
    await _tts.setLanguage(localeTag);
    // speak() resolves when the answer has been read out
    await _tts.awaitSpeakCompletion(true);
    await _tts.speak(text);
  }

  @override
  Future<void> stop() async {
    _finish(const VoiceHearing.heard(''));
    if (_ready) await _recogniser.stop();
    if (supported) await _tts.stop();
  }
}

/// The speech of this device for the assistant: the phone's own on Android
/// and iPhone, the browser's on the web (Chrome, Edge; Firefox reads aloud
/// only), none elsewhere (then the voice buttons are hidden).
AssistantVoice? deviceAssistantVoice() {
  if (kIsWeb) return browserAssistantVoice();
  return runsOnPhone ? DeviceSpeechVoice() : null;
}
