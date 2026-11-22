import 'dart:async';
import 'dart:js_interop';
import 'dart:js_interop_unsafe';

import '../abra_assistant_voice.dart';

/// The browser's speech engine, or null when the browser has none at all.
AssistantVoice? createBrowserVoice() {
  final voice = BrowserSpeechVoice(globalContext);
  return voice.canListen || voice.canSpeak ? voice : null;
}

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

/// [AssistantVoice] over the Web Speech API of [window] (the page's global
/// object; a test passes an object with fake constructors). Only the
/// recognised text leaves this class; the browser may use its maker's online
/// recogniser (Chrome and Edge do), nothing is recorded here.
class BrowserSpeechVoice implements AssistantVoice {
  BrowserSpeechVoice(this.window, {this.voicesWait = const Duration(seconds: 1)});

  final JSObject window;

  /// How long to wait for the browser's voice list on the first answer (Chrome loads it late).
  final Duration voicesWait;

  JSFunction? get _recognitionClass {
    for (final name in <String>['SpeechRecognition', 'webkitSpeechRecognition']) {
      final value = window.getProperty<JSAny?>(name.toJS);
      if (value != null && value.typeofEquals('function')) return value as JSFunction;
    }
    return null;
  }

  JSObject? get _synthesis {
    final value = window.getProperty<JSAny?>('speechSynthesis'.toJS);
    return value != null && value.typeofEquals('object') ? value as JSObject : null;
  }

  JSFunction? get _utteranceClass {
    final value = window.getProperty<JSAny?>('SpeechSynthesisUtterance'.toJS);
    return value != null && value.typeofEquals('function') ? value as JSFunction : null;
  }

  @override
  bool get canListen => _recognitionClass != null;

  @override
  bool get canSpeak => _synthesis != null && _utteranceClass != null;

  static const String notAllowed =
      'The microphone is not allowed for this site. Allow it in the browser '
      '(the icon in the address bar), or type your question.';

  static String noRecogniser(String localeTag) =>
      'This browser cannot recognise ${_languageName(localeTag)} speech. Please type, '
      'or use Chrome or Edge.';

  static String noVoice(String localeTag) =>
      'This browser has no voice for ${_languageName(localeTag)}. The answer is on the screen.';

  JSObject? _recognition;
  Completer<VoiceHearing>? _hearing;

  void _finish(VoiceHearing hearing) {
    final pending = _hearing;
    if (pending != null && !pending.isCompleted) pending.complete(hearing);
  }

  @override
  Future<VoiceHearing> listen(String localeTag) async {
    final recognitionClass = _recognitionClass;
    if (recognitionClass == null) {
      return const VoiceHearing.problem('Speech is not available in this browser. Please type.');
    }
    final recognition = recognitionClass.callAsConstructor<JSObject>();
    _recognition = recognition;
    final hearing = Completer<VoiceHearing>();
    _hearing = hearing;
    recognition
      ..setProperty('lang'.toJS, localeTag.toJS)
      ..setProperty('interimResults'.toJS, false.toJS)
      ..setProperty('continuous'.toJS, false.toJS)
      ..setProperty('maxAlternatives'.toJS, 1.toJS)
      ..setProperty(
        'onresult'.toJS,
        ((JSObject event) {
          final results = event.getProperty<JSObject?>('results'.toJS);
          final first = results?.getProperty<JSObject?>('0'.toJS);
          final alternative = first?.getProperty<JSObject?>('0'.toJS);
          final transcript = alternative?.getProperty<JSString?>('transcript'.toJS)?.toDart ?? '';
          _finish(VoiceHearing.heard(transcript));
        }).toJS,
      )
      ..setProperty(
        'onerror'.toJS,
        ((JSObject event) {
          final error = event.getProperty<JSString?>('error'.toJS)?.toDart ?? '';
          switch (error) {
            case 'not-allowed':
            case 'service-not-allowed':
            case 'audio-capture':
              _finish(const VoiceHearing.problem(notAllowed));
            case 'language-not-supported':
              _finish(VoiceHearing.problem(noRecogniser(localeTag)));
            default:
              // no-speech, aborted, network: nothing was heard
              _finish(const VoiceHearing.heard(''));
          }
        }).toJS,
      )
      // Ended without a result: nothing was heard
      ..setProperty('onend'.toJS, (() => _finish(const VoiceHearing.heard(''))).toJS);
    try {
      // The browser asks for the microphone here, when the person tapped it
      recognition.callMethod<JSAny?>('start'.toJS);
    } catch (_) {
      _finish(const VoiceHearing.problem(notAllowed));
    }
    return hearing.future;
  }

  /// The browser's voices; Chrome fills the list a moment after the page loads.
  Future<List<JSObject>> _voices(JSObject synthesis) async {
    List<JSObject> read() {
      final list = synthesis.callMethod<JSArray<JSObject>?>('getVoices'.toJS);
      return list?.toDart ?? const <JSObject>[];
    }

    var voices = read();
    if (voices.isNotEmpty) return voices;
    final loaded = Completer<void>();
    synthesis.setProperty(
      'onvoiceschanged'.toJS,
      (() {
        if (!loaded.isCompleted) loaded.complete();
      }).toJS,
    );
    await loaded.future.timeout(voicesWait, onTimeout: () {});
    voices = read();
    return voices;
  }

  @override
  Future<void> speak(String text, String localeTag) async {
    final synthesis = _synthesis;
    final utteranceClass = _utteranceClass;
    if (synthesis == null || utteranceClass == null || text.trim().isEmpty) return;
    String langOf(JSObject voice) => (voice.getProperty<JSString?>('lang'.toJS)?.toDart ?? '')
        .replaceAll('_', '-')
        .toLowerCase();
    final voices = await _voices(synthesis);
    final wanted = localeTag.toLowerCase();
    final language = wanted.split('-').first;
    // The exact locale (te-IN), else any voice of the language (te)
    final voice =
        voices.where((v) => langOf(v) == wanted).firstOrNull ??
        voices.where((v) => langOf(v).split('-').first == language).firstOrNull;
    if (voice == null) throw AssistantVoiceProblem(noVoice(localeTag));

    final utterance = utteranceClass.callAsConstructor<JSObject>(text.toJS);
    final done = Completer<void>();
    utterance
      ..setProperty('lang'.toJS, localeTag.toJS)
      ..setProperty('voice'.toJS, voice)
      ..setProperty('onend'.toJS, (() => done.isCompleted ? null : done.complete()).toJS)
      ..setProperty('onerror'.toJS, ((JSAny? _) => done.isCompleted ? null : done.complete()).toJS);
    synthesis.callMethod<JSAny?>('speak'.toJS, utterance);
    await done.future;
  }

  @override
  Future<void> stop() async {
    _finish(const VoiceHearing.heard(''));
    try {
      _recognition?.callMethod<JSAny?>('abort'.toJS);
    } catch (_) {
      // Already stopped
    }
    _synthesis?.callMethod<JSAny?>('cancel'.toJS);
  }
}
