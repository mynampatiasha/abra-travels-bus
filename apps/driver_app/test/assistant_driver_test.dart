import 'package:dio/dio.dart';
import 'package:driver_app/app/providers.dart';
import 'package:driver_app/features/assistant/assistant_driver_screen.dart';
import 'package:driver_app/features/assistant/driver_speech.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

class _SignedIn implements AuthTokenSource {
  @override
  Future<String?> accessToken() async => 'test-driver-token';
  @override
  Future<bool> refreshAccessToken() async => false;
  @override
  Future<void> onSessionRejected() async {}
}

/// Speech double: "hears" the next phrase, records what was read aloud.
class FakeSpeech implements AssistantVoice {
  final List<String> heard = <String>['Report 30 min delay, traffic jam near the toll gate'];
  final List<String> spoken = <String>[];
  final List<String> languages = <String>[];

  @override
  bool get canListen => true;

  @override
  bool get canSpeak => true;

  @override
  Future<VoiceHearing> listen(String localeTag) async {
    languages.add(localeTag);
    return heard.isEmpty ? const VoiceHearing.problem('Nothing was heard.') : VoiceHearing.heard(heard.removeAt(0));
  }

  @override
  Future<void> speak(String text, String localeTag) async => spoken.add(text);

  @override
  Future<void> stop() async {}
}

void main() {
  late List<RecordedRequest> asked;

  Widget app({AssistantVoice? speech, String language = 'en'}) {
    asked = <RecordedRequest>[];
    final adapter = FakeHttpAdapter((request) async {
      asked.add(request);
      final path = request.path.replaceFirst(RegExp(r'^/'), '');
      if (path == 'assistant/status') return FakeResponse.ok(<String, Object?>{'available': true, 'provider': 'development'});
      if (path == 'assistant/chat') {
        return FakeResponse.ok(<String, Object?>{
          'reply': 'I can do this: Report a 30-minute delay on trip TRP-1042. Please confirm on screen.',
          'turnId': '66f0c0ffee0000000000ee01',
          'proposals': <Object?>[
            <String, Object?>{'id': '66f0c0ffee0000000000ff01', 'description': 'Report a 30-minute delay on trip TRP-1042 (Hyderabad to Bengaluru): traffic jam near the toll gate'},
          ],
        });
      }
      if (path.endsWith('/confirm')) {
        return FakeResponse.ok(<String, Object?>{'status': 'DONE', 'message': 'The 30-minute delay on TRP-1042 is reported.'});
      }
      return const FakeResponse(404, <String, Object?>{'message': 'Not found'});
    });
    final client = ApiClient(
      config: AppConfig(
        environment: AppEnvironment.test,
        appKind: AppKind.driver,
        apiBaseUrl: Uri.parse('http://localhost:4000'),
        clientType: ClientType.mobile,
      ),
      dio: Dio()..httpClientAdapter = adapter,
      logger: DeveloperLogger(),
    )..attachTokenSource(_SignedIn());
    return ProviderScope(
      overrides: [
        driverApiClientProvider.overrideWithValue(client),
        if (speech != null) driverSpeechProvider.overrideWithValue(speech),
      ],
      child: Consumer(
        builder: (context, ref, _) {
          if (language != 'en') Future.microtask(() => ref.read(driverLanguageProvider.notifier).set(language));
          return const MaterialApp(home: Scaffold(body: AssistantDriverSheet()));
        },
      ),
    );
  }

  testWidgets('a delay is proposed and reported only after Confirm', (tester) async {
    await tester.pumpWidget(app());
    await tester.pumpAndSettle();
    await tester.tap(find.text('Report 30 min delay'));
    await tester.pumpAndSettle();
    final chat = asked.firstWhere((r) => r.path.endsWith('assistant/chat'));
    expect(((chat.body as Map)['messages'] as List), hasLength(1));
    expect((chat.body as Map)['language'], 'en');
    expect(find.textContaining('traffic jam near the toll gate'), findsOneWidget);
    expect(asked.where((r) => r.path.endsWith('/confirm')), isEmpty);
    await tester.tap(find.text('Confirm'));
    await tester.pumpAndSettle();
    expect(asked.where((r) => r.path.endsWith('assistant/actions/66f0c0ffee0000000000ff01/confirm')), hasLength(1));
    expect(find.text('The 30-minute delay on TRP-1042 is reported.'), findsOneWidget);
  });

  testWidgets('without a speech engine there is no microphone, typing works', (tester) async {
    await tester.pumpWidget(app());
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('assistant-mic')), findsNothing);
    expect(find.byKey(const Key('assistant-input')), findsOneWidget);
  });

  testWidgets('voice: the driver speaks the question and hears the answer, in the app language', (tester) async {
    final speech = FakeSpeech();
    await tester.pumpWidget(app(speech: speech, language: 'te'));
    await tester.pumpAndSettle();
    expect(find.text('తదుపరి స్టాప్'), findsOneWidget); // Telugu suggestions
    await tester.tap(find.byKey(const Key('assistant-mic')));
    await tester.pumpAndSettle();
    expect(speech.languages.first, 'te-IN');
    final chat = asked.firstWhere((r) => r.path.endsWith('assistant/chat'));
    expect((((chat.body as Map)['messages'] as List).single as Map)['content'], 'Report 30 min delay, traffic jam near the toll gate');
    expect((chat.body as Map)['language'], 'te');
    expect(speech.spoken.single, startsWith('I can do this: Report a 30-minute delay'));
    // The proposal is read out with the reminder; it still waits for the on-screen Confirm
    expect(speech.spoken.single, endsWith('Nothing changes until you confirm.'));
    expect(asked.where((r) => r.path.endsWith('/confirm')), isEmpty);
  });
}
