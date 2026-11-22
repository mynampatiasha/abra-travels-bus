import 'package:admin_app/features/assistant/assistant_admin.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

import 'support/test_admin.dart';

/// The admin assistant panel, through the admin app's real API client against
/// a fake backend: the header button opens it, the chips ask the real
/// endpoints, only the new question and the chat's session id are sent, and a
/// proposed change waits for Confirm.
void main() {
  late List<RecordedRequest> asked;

  TestAdmin start(FakeBackend backend, {bool available = true}) {
    final app = TestAdmin.signedIn(backend);
    asked = <RecordedRequest>[];
    final real = app.adapter.handler;
    app.adapter.handler = (request) async {
      if (!request.path.startsWith('assistant/')) return real(request);
      asked.add(request);
      if (request.path == 'assistant/status') {
        return FakeResponse.ok(<String, Object?>{'available': available, 'provider': 'development'});
      }
      if (request.path == 'assistant/chat') {
        final body = request.body as Map;
        final question = ((body['messages'] as List).single as Map)['content'];
        if (question == 'Refunds waiting') {
          return FakeResponse.ok(<String, Object?>{
            'reply': '2 refunds wait for approval, 1 are being paid, 0 failed and 9 are completed.',
            'turnId': '66f0c0ffee0000000000aa01',
            'toolsUsed': <String>['refunds_waiting'],
            'proposals': <Object?>[],
            'language': 'en',
          });
        }
        return FakeResponse.ok(<String, Object?>{
          'reply': 'Today so far: 14 paid bookings, gross sales ₹42,300, commission ₹3,384.',
          'turnId': '66f0c0ffee0000000000aa02',
          'toolsUsed': <String>['sales_today'],
          'proposals': <Object?>[
            <String, Object?>{
              'id': '66f0c0ffee0000000000bb01',
              'description': 'Mark 3 unread notifications as read',
              'expiresAt': '2026-11-21T10:15:00Z',
            },
          ],
          'language': 'en',
        });
      }
      if (request.path.endsWith('/confirm')) {
        return FakeResponse.ok(<String, Object?>{
          'status': 'DONE',
          'message': 'All notifications are marked as read.',
        });
      }
      if (request.method == 'DELETE') return FakeResponse.ok(<String, Object?>{'forgotten': true});
      return const FakeResponse(404, <String, Object?>{'message': 'Not found'});
    };
    return app;
  }

  testWidgets('opens from the header, asks the real endpoint and shows the answer', (tester) async {
    final app = start(FakeBackend(Persona.superAdmin));
    await app.pump(tester, size: const Size(1600, 1000));
    await tester.tap(find.byTooltip('Abra assistant'));
    await settle(tester);
    expect(find.text('Abra assistant'), findsWidgets);
    expect(find.text("Today's sales"), findsOneWidget);
    expect(find.text('KYC waiting'), findsOneWidget);

    await tester.tap(find.text('Refunds waiting'));
    await settle(tester);
    expect(find.textContaining('2 refunds wait for approval'), findsOneWidget);

    await tester.tap(find.text("Today's sales"));
    await settle(tester);
    expect(find.textContaining('14 paid bookings'), findsOneWidget);

    final chats = asked.where((r) => r.path == 'assistant/chat').toList();
    expect(chats, hasLength(2));
    for (final chat in chats) {
      final body = chat.body as Map;
      expect(body['messages'], hasLength(1)); // only the new question
      expect(body['sessionId'], isA<String>());
    }
    expect((chats[0].body as Map)['sessionId'], (chats[1].body as Map)['sessionId']);
  });

  testWidgets('a proposed change is made only when Confirm is pressed', (tester) async {
    final app = start(FakeBackend(Persona.superAdmin));
    await app.pump(tester, size: const Size(1600, 1000));
    await tester.tap(find.byTooltip('Abra assistant'));
    await settle(tester);
    await tester.tap(find.text("Today's sales"));
    await settle(tester);
    expect(find.text('Mark 3 unread notifications as read'), findsOneWidget);
    expect(asked.where((r) => r.path.endsWith('/confirm')), isEmpty);
    await tester.tap(find.text('Confirm'));
    await settle(tester);
    expect(asked.where((r) => r.path == 'assistant/actions/66f0c0ffee0000000000bb01/confirm'), hasLength(1));
    expect(find.text('All notifications are marked as read.'), findsOneWidget);
  });

  testWidgets('says so when the assistant is not available', (tester) async {
    final app = start(FakeBackend(Persona.superAdmin), available: false);
    await app.pump(tester, size: const Size(1600, 1000));
    await tester.tap(find.byTooltip('Abra assistant'));
    await settle(tester);
    expect(find.text('The assistant is not available right now.'), findsOneWidget);
    await tester.tap(find.text('Refunds waiting'));
    await settle(tester);
    expect(asked.where((r) => r.path == 'assistant/chat'), isEmpty);
  });

  testWidgets('voice: the spoken question is shown to check, then goes through the same chat', (tester) async {
    final voice = _FakeVoice(<VoiceHearing>[const VoiceHearing.heard('Refunds waiting')]);
    final app = start(FakeBackend(Persona.superAdmin));
    await app.pump(
      tester,
      size: const Size(1600, 1000),
      overrides: [adminAssistantVoiceProvider.overrideWithValue(voice)],
    );
    await tester.tap(find.byTooltip('Abra assistant'));
    await settle(tester);
    await tester.tap(find.byKey(const Key('assistant-mic')));
    await settle(tester);
    expect(find.text('Heard: Refunds waiting'), findsOneWidget);
    expect(asked.where((r) => r.path == 'assistant/chat'), isEmpty);
    await tester.tap(find.byTooltip('Send'));
    await settle(tester);
    expect(find.textContaining('2 refunds wait for approval'), findsOneWidget);
    expect(voice.locales.single, 'en-IN');
    expect(voice.spoken, isEmpty); // replies are spoken only when the person switches it on
    await tester.tap(find.byKey(const Key('assistant-speak-replies')));
    await settle(tester);
    await tester.tap(find.text('KYC waiting'));
    await settle(tester);
    expect(voice.spoken, hasLength(1));
  });
}

class _FakeVoice implements AssistantVoice {
  _FakeVoice(this.hearings);
  final List<VoiceHearing> hearings;
  final List<String> locales = <String>[];
  final List<String> spoken = <String>[];
  @override
  bool get canListen => true;
  @override
  bool get canSpeak => true;
  @override
  Future<VoiceHearing> listen(String localeTag) async {
    locales.add(localeTag);
    return hearings.isEmpty ? const VoiceHearing.problem('Nothing was heard.') : hearings.removeAt(0);
  }

  @override
  Future<void> speak(String text, String localeTag) async => spoken.add(text);
  @override
  Future<void> stop() async {}
}
