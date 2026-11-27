import 'package:dio/dio.dart';
import 'package:driver_app/app/providers.dart';
import 'package:driver_app/features/assistant/assistant_driver_screen.dart';
import 'package:driver_app/features/assistant/driver_speech.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/signed_in_driver.dart';
import 'package:go_router/go_router.dart';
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
        signedInDriverOverride,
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

  // ----- streamed answers, the inbox, "Speak replies" remembered -----

  /// The sheet in a real router (home -> sheet, /trip), against [assistant].
  Widget routed(Future<FakeResponse?> Function(RecordedRequest request) assistant, {AssistantVoice? speech}) {
    asked = <RecordedRequest>[];
    final adapter = FakeHttpAdapter((request) async {
      asked.add(request);
      if (request.path == 'assistant/status') {
        return FakeResponse.ok(<String, Object?>{'available': true, 'provider': 'development'});
      }
      return await assistant(request) ?? const FakeResponse(404, <String, Object?>{'message': 'Not found'});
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
    final router = GoRouter(
      initialLocation: '/home',
      routes: <RouteBase>[
        GoRoute(
          path: '/home',
          builder: (context, _) => Scaffold(
            body: Center(
              child: FilledButton(onPressed: () => AssistantDriverSheet.show(context), child: const Text('Open assistant')),
            ),
          ),
        ),
        GoRoute(path: '/trip', builder: (_, _) => const Scaffold(body: Text('Trip screen'))),
      ],
    );
    return ProviderScope(
      overrides: [
        driverApiClientProvider.overrideWithValue(client),
        signedInDriverOverride,
        if (speech != null) driverSpeechProvider.overrideWithValue(speech),
      ],
      child: MaterialApp.router(routerConfig: router),
    );
  }

  Future<void> openSheet(WidgetTester tester) async {
    await tester.tap(find.text('Open assistant'));
    await tester.pumpAndSettle();
  }

  testWidgets('the answer comes through the stream endpoint and is read aloud once, when complete', (tester) async {
    final speech = FakeSpeech();
    await tester.pumpWidget(routed((request) async {
      if (request.path != 'assistant/chat/stream') return null;
      return FakeResponse.events(<(String, Object?)>[
        ('delta', <String, Object?>{'text': 'Next stop: '}),
        ('delta', <String, Object?>{'text': 'Kurnool at 10:40 pm.'}),
        ('done', <String, Object?>{'reply': 'Next stop: Kurnool at 10:40 pm.', 'turnId': '66f0c0ffee0000000000ee09', 'proposals': <Object?>[]}),
      ], gap: const Duration(milliseconds: 300));
    }, speech: speech));
    await tester.pumpAndSettle();
    await openSheet(tester);
    await tester.tap(find.text('Next stop'));
    for (var i = 0; i < 50 && find.text('Next stop: ').evaluate().isEmpty; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }
    expect(find.text('Next stop: '), findsOneWidget);
    expect(speech.spoken, isEmpty); // never half an answer
    await tester.pump(const Duration(seconds: 1));
    await tester.pumpAndSettle();
    expect(find.text('Next stop: Kurnool at 10:40 pm.'), findsOneWidget);
    expect(speech.spoken, <String>['Next stop: Kurnool at 10:40 pm.']);
    expect(asked.where((r) => r.path == 'assistant/chat'), isEmpty);
  });

  testWidgets('inbox: unread badge; a message about a trip is marked read and opens the trip screen', (tester) async {
    await tester.pumpWidget(routed((request) async {
      if (request.path == 'assistant/inbox') {
        return FakeResponse.ok(<String, Object?>{
          'unread': 1,
          'items': <Object?>[
            <String, Object?>{
              'id': '66f0c0ffee0000000000ab03',
              'kind': 'TRIP_DELAYED',
              'text': 'Your bus Hyderabad to Bengaluru is running about 30 minutes late.',
              'tripId': '66f0c0ffee0000000000ac03',
              'read': false,
            },
          ],
        });
      }
      if (request.path.endsWith('/read')) return FakeResponse.ok(<String, Object?>{'read': true});
      return null;
    }));
    await tester.pumpAndSettle();
    await openSheet(tester);
    expect(find.byTooltip('Messages (1)'), findsOneWidget);
    await tester.tap(find.byKey(const Key('assistant-inbox')));
    await tester.pumpAndSettle();
    await tester.tap(find.textContaining('30 minutes late'));
    await tester.pumpAndSettle();
    expect(asked.where((r) => r.method == 'POST' && r.path == 'assistant/inbox/66f0c0ffee0000000000ab03/read'), hasLength(1));
    expect(find.byType(AssistantDriverSheet), findsNothing);
    expect(find.text('Trip screen'), findsOneWidget);
  });

  testWidgets('"Speak replies" is on by default, and the driver\'s saved "off" is kept on every phone', (tester) async {
    var saved = <String, Object?>{'speakReplies': null};
    Future<FakeResponse?> prefs(RecordedRequest request) async {
      if (request.path != 'assistant/preferences') return null;
      if (request.method == 'PUT') saved = Map<String, Object?>.from(request.body as Map);
      return FakeResponse.ok(saved);
    }

    await tester.pumpWidget(routed(prefs, speech: FakeSpeech()));
    await tester.pumpAndSettle();
    await openSheet(tester);
    Switch speakSwitch() => tester.widget<Switch>(find.byKey(const Key('assistant-speak-replies')));
    expect(speakSwitch().value, isTrue); // never chosen: the driver app's default
    await tester.tap(find.byKey(const Key('assistant-speak-replies')));
    await tester.pumpAndSettle();
    expect(saved, <String, Object?>{'speakReplies': false});

    // Another phone (a new app start): the saved choice wins over the default
    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pumpWidget(routed(prefs, speech: FakeSpeech()));
    await tester.pumpAndSettle();
    await openSheet(tester);
    expect(speakSwitch().value, isFalse);
  });
}
