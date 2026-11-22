@TestOn('browser')
library;

import 'dart:js_interop';
import 'dart:js_interop_unsafe';

import 'package:flutter_test/flutter_test.dart';
import 'package:shared_ui/shared_ui.dart';
import 'package:shared_ui/src/voice/browser_voice_web.dart';

/// A page with the Web Speech API played by the test: `next` says what the recogniser does when
/// started, `voices` are the browser's voices, `log` records what was asked of it.
JSObject fakeWindow({
  String next = 'result',
  String transcript = '',
  List<String> voices = const <String>['en-IN', 'hi-IN', 'te-IN'],
  bool recognition = true,
  bool synthesis = true,
}) {
  final source = '''
(() => {
  const w = { log: [], next: ${_js(next)}, transcript: ${_js(transcript)} };
  const voiceList = ${_jsList(voices)}.map((lang) => ({ lang: lang, name: 'Voice ' + lang }));
  ${recognition ? '''
  w.webkitSpeechRecognition = function () {
    const r = this;
    r.start = () => {
      w.log.push('start:' + r.lang + ':' + r.interimResults + ':' + r.continuous);
      setTimeout(() => {
        if (w.next === 'result') {
          r.onresult && r.onresult({ results: [[{ transcript: w.transcript, confidence: 0.9 }]] });
          r.onend && r.onend({});
        } else if (w.next.startsWith('error:')) {
          r.onerror && r.onerror({ error: w.next.substring(6) });
          r.onend && r.onend({});
        } else if (w.next === 'end') {
          r.onend && r.onend({});
        }
      }, 0);
    };
    r.abort = () => { w.log.push('abort'); r.onend && r.onend({}); };
    r.stop = () => w.log.push('stop');
  };''' : ''}
  ${synthesis ? '''
  w.SpeechSynthesisUtterance = function (text) { this.text = text; };
  w.speechSynthesis = {
    getVoices: () => voiceList,
    speak: (u) => {
      w.log.push('speak:' + u.lang + ':' + (u.voice ? u.voice.lang : '-') + ':' + u.text);
      setTimeout(() => u.onend && u.onend({}), 0);
    },
    cancel: () => w.log.push('cancel'),
  };''' : ''}
  return w;
})()''';
  return globalContext.callMethod<JSObject>('eval'.toJS, source.toJS);
}

String _js(String value) => '"${value.replaceAll(r'\', r'\\').replaceAll('"', r'\"')}"';
String _jsList(List<String> values) => '[${values.map(_js).join(',')}]';

List<String> logOf(JSObject window) =>
    window.getProperty<JSArray<JSString>>('log'.toJS).toDart.map((s) => s.toDart).toList();

void main() {
  test('Chrome and Edge (webkitSpeechRecognition): a Hindi question is heard in hi-IN, final result only', () async {
    final window = fakeWindow(transcript: 'मेरी बस कहाँ है');
    final voice = BrowserSpeechVoice(window);
    expect(voice.canListen, isTrue);
    expect(voice.canSpeak, isTrue);
    expect(logOf(window), isEmpty); // nothing (no microphone) before the tap

    final hearing = await voice.listen('hi-IN');
    expect(hearing.text, 'मेरी बस कहाँ है');
    expect(logOf(window), <String>['start:hi-IN:false:false']);
  });

  test('microphone blocked for the site: a clear sentence', () async {
    final hearing = await BrowserSpeechVoice(fakeWindow(next: 'error:not-allowed')).listen('te-IN');
    expect(hearing.problem, BrowserSpeechVoice.notAllowed);
  });

  test('no recogniser for Telugu in this browser: a clear sentence', () async {
    final hearing = await BrowserSpeechVoice(fakeWindow(next: 'error:language-not-supported')).listen('te-IN');
    expect(hearing.problem, contains('cannot recognise Telugu'));
  });

  test('silence: nothing heard', () async {
    expect((await BrowserSpeechVoice(fakeWindow(next: 'error:no-speech')).listen('en-IN')).text, '');
    expect((await BrowserSpeechVoice(fakeWindow(next: 'end')).listen('en-IN')).text, '');
  });

  test('the answer is read with a Telugu voice; speak waits until it is done', () async {
    final window = fakeWindow();
    await BrowserSpeechVoice(window).speak('మీ బస్సు ఆలస్యం', 'te-IN');
    expect(logOf(window), <String>['speak:te-IN:te-IN:మీ బస్సు ఆలస్యం']);
  });

  test('a voice of the language is used when the exact locale is missing (ta-LK for ta-IN)', () async {
    final window = fakeWindow(voices: <String>['en-US', 'ta-LK']);
    await BrowserSpeechVoice(window).speak('உங்கள் பேருந்து', 'ta-IN');
    expect(logOf(window), <String>['speak:ta-IN:ta-LK:உங்கள் பேருந்து']);
  });

  test('no Kannada voice: a clear sentence and nothing is spoken', () async {
    final window = fakeWindow();
    await expectLater(
      BrowserSpeechVoice(window, voicesWait: const Duration(milliseconds: 10)).speak('ನಿಮ್ಮ ಬಸ್', 'kn-IN'),
      throwsA(isA<AssistantVoiceProblem>().having((p) => p.message, 'message', contains('Kannada'))),
    );
    expect(logOf(window), isEmpty);
  });

  test('stop aborts listening and cancels speaking', () async {
    final window = fakeWindow(next: 'wait');
    final voice = BrowserSpeechVoice(window);
    final pending = voice.listen('en-IN');
    await Future<void>.delayed(Duration.zero);
    await voice.stop();
    expect((await pending).text, '');
    expect(logOf(window), containsAll(<String>['abort', 'cancel']));
  });

  test('Firefox (synthesis only): no microphone, answers can still be read aloud', () {
    final voice = BrowserSpeechVoice(fakeWindow(recognition: false));
    expect(voice.canListen, isFalse);
    expect(voice.canSpeak, isTrue);
  });

  test('a browser without either has no engine (the voice buttons stay hidden)', () {
    final voice = BrowserSpeechVoice(fakeWindow(recognition: false, synthesis: false));
    expect(voice.canListen, isFalse);
    expect(voice.canSpeak, isFalse);
  });

  test('browserAssistantVoice() reads the real page', () {
    // Whatever this headless browser has, the result matches what it offers
    final voice = browserAssistantVoice();
    final hasRecognition = globalContext.has('webkitSpeechRecognition') || globalContext.has('SpeechRecognition');
    final hasSynthesis = globalContext.has('speechSynthesis');
    expect(voice == null, !hasRecognition && !hasSynthesis);
  });
}
