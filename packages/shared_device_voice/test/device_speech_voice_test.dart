import 'dart:async';
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_tts/flutter_tts.dart';
import 'package:shared_device_voice/shared_device_voice.dart';
import 'package:shared_ui/shared_ui.dart';
import 'package:speech_to_text/speech_to_text.dart';

/// The two plugins' platform channels, answered as the phone would (no device here: the channel
/// calls and the phone's callbacks are played by the test).
class FakePhone {
  FakePhone({
    this.allowMicrophone = true,
    this.recognisers = const <String>['en_IN:English (India)', 'te_IN:Telugu (India)', 'hi_IN:Hindi (India)'],
    this.voices = const <String>{'en-IN', 'te-IN', 'hi-IN'},
  }) {
    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(speech, (call) async {
      speechCalls.add(call);
      switch (call.method) {
        case 'has_permission':
          return allowMicrophone;
        case 'initialize':
          return allowMicrophone;
        case 'locales':
          return recognisers;
        case 'listen':
          final reply = onListen;
          if (reply != null) scheduleMicrotask(reply);
          return true;
        default:
          return null;
      }
    });
    messenger.setMockMethodCallHandler(tts, (call) async {
      ttsCalls.add(call);
      switch (call.method) {
        case 'isLanguageAvailable':
          return voices.contains(call.arguments);
        case 'speak':
        case 'setLanguage':
        case 'awaitSpeakCompletion':
        case 'stop':
          return 1;
        default:
          return null;
      }
    });
  }

  static const MethodChannel speech = MethodChannel('plugin.csdcorp.com/speech_to_text');
  static const MethodChannel tts = MethodChannel('flutter_tts');

  final bool allowMicrophone;
  final List<String> recognisers;
  final Set<String> voices;
  final List<MethodCall> speechCalls = <MethodCall>[];
  final List<MethodCall> ttsCalls = <MethodCall>[];

  /// What the phone does once listening has started.
  void Function()? onListen;

  /// The phone calls back on the speech channel (result, status, error).
  Future<void> callBack(String method, Object? arguments) async {
    await TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.handlePlatformMessage(
      speech.name,
      const StandardMethodCodec().encodeMethodCall(MethodCall(method, arguments)),
      (_) {},
    );
  }

  void hears(String words) => onListen = () async {
    await callBack('notifyStatus', 'listening');
    await callBack(
      'textRecognition',
      jsonEncode(<String, Object?>{
        'alternates': <Object?>[
          <String, Object?>{'recognizedWords': words, 'confidence': 0.92},
        ],
        'resultType': 2,
      }),
    );
    await callBack('notifyStatus', 'done');
  };

  void fails(String errorMsg) => onListen = () async {
    await callBack('notifyError', jsonEncode(<String, Object?>{'errorMsg': errorMsg, 'permanent': true}));
  };

  void dispose() {
    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(speech, null);
    messenger.setMockMethodCallHandler(tts, null);
  }
}

DeviceSpeechVoice voiceOn(TargetPlatform platform) => DeviceSpeechVoice(
  recogniser: SpeechToText.withMethodChannel(),
  tts: FlutterTts(),
  supported: true,
  platform: platform,
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late FakePhone phone;
  tearDown(() => phone.dispose());

  test('the microphone is asked for only when listening starts, not when the engine is made', () async {
    phone = FakePhone()..hears('where is my bus');
    final voice = voiceOn(TargetPlatform.android);
    expect(voice.canListen, isTrue);
    expect(voice.canSpeak, isTrue);
    expect(phone.speechCalls, isEmpty);

    final hearing = await voice.listen('en-IN');
    expect(hearing.text, 'where is my bus');
    expect(phone.speechCalls.map((c) => c.method), containsAllInOrder(<String>['initialize', 'locales', 'listen']));
    final listen = phone.speechCalls.firstWhere((c) => c.method == 'listen').arguments as Map;
    expect(listen['localeId'], 'en_IN');
    expect(listen['partialResults'], isFalse);
  });

  test('a question in Telugu is recognised with the Telugu recogniser', () async {
    phone = FakePhone()..hears('నా బస్సు ఎక్కడ ఉంది');
    final hearing = await voiceOn(TargetPlatform.iOS).listen('te-IN');
    expect(hearing.text, 'నా బస్సు ఎక్కడ ఉంది');
    final listen = phone.speechCalls.firstWhere((c) => c.method == 'listen').arguments as Map;
    expect(listen['localeId'], 'te_IN');
  });

  test('microphone refused: a clear sentence, nothing heard', () async {
    phone = FakePhone(allowMicrophone: false);
    final hearing = await voiceOn(TargetPlatform.android).listen('hi-IN');
    expect(hearing.text, isNull);
    expect(hearing.problem, DeviceSpeechVoice.notAllowed);
    expect(phone.speechCalls.where((c) => c.method == 'listen'), isEmpty);
  });

  test('an iPhone without a Kannada recogniser says so and does not listen', () async {
    phone = FakePhone();
    final hearing = await voiceOn(TargetPlatform.iOS).listen('kn-IN');
    expect(hearing.problem, contains('no speech recogniser for Kannada'));
    expect(phone.speechCalls.where((c) => c.method == 'listen'), isEmpty);
  });

  test('Android lists only on-device recognisers: it still tries, and a "language not supported" error is explained', () async {
    phone = FakePhone()..fails('error_language_not_supported');
    final hearing = await voiceOn(TargetPlatform.android).listen('ml-IN');
    expect(phone.speechCalls.where((c) => c.method == 'listen'), hasLength(1));
    expect(hearing.problem, contains('no speech recogniser for Malayalam'));
  });

  test('silence or no match: nothing heard (the panel says "Nothing was heard")', () async {
    phone = FakePhone()..fails('error_no_match');
    final hearing = await voiceOn(TargetPlatform.android).listen('en-IN');
    expect(hearing.text, '');
  });

  test('the answer is read in the language of the app, and speak waits until it is done', () async {
    phone = FakePhone();
    await voiceOn(TargetPlatform.android).speak('మీ బస్సు 20 నిమిషాలు ఆలస్యం', 'te-IN');
    expect(phone.ttsCalls.map((c) => c.method), <String>['isLanguageAvailable', 'setLanguage', 'awaitSpeakCompletion', 'speak']);
    expect(phone.ttsCalls[1].arguments, 'te-IN');
    expect(phone.ttsCalls[2].arguments, isTrue);
    expect(phone.ttsCalls[3].arguments, 'మీ బస్సు 20 నిమిషాలు ఆలస్యం');
  });

  test('no voice for Bengali on this phone: a clear sentence, nothing is spoken', () async {
    phone = FakePhone();
    await expectLater(
      voiceOn(TargetPlatform.android).speak('আপনার বাস দেরিতে', 'bn-IN'),
      throwsA(isA<AssistantVoiceProblem>().having((p) => p.message, 'message', contains('Bengali'))),
    );
    expect(phone.ttsCalls.where((c) => c.method == 'speak'), isEmpty);
  });

  test('stop ends listening and speaking', () async {
    phone = FakePhone();
    final voice = voiceOn(TargetPlatform.android);
    // Listening that never hears anything until stopped
    final pending = voice.listen('en-IN');
    await pumpEventQueue();
    await voice.stop();
    expect((await pending).text, '');
    expect(phone.speechCalls.map((c) => c.method), contains('stop'));
    expect(phone.ttsCalls.map((c) => c.method), contains('stop'));
  });

  test('not a phone (desktop, tests, web build of this engine): no voice, and the plugins are never called', () async {
    phone = FakePhone();
    final voice = DeviceSpeechVoice(recogniser: SpeechToText.withMethodChannel(), tts: FlutterTts(), supported: false);
    expect(voice.canListen, isFalse);
    expect(voice.canSpeak, isFalse);
    expect((await voice.listen('en-IN')).problem, isNotNull);
    await voice.speak('x', 'en-IN');
    await voice.stop();
    expect(phone.speechCalls, isEmpty);
    expect(phone.ttsCalls, isEmpty);
  });
}
