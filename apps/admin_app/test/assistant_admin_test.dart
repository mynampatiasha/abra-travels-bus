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

  // ----- streamed answers and the inbox -----

  TestAdmin startWith(Future<FakeResponse?> Function(RecordedRequest request) assistant) {
    final app = TestAdmin.signedIn(FakeBackend(Persona.superAdmin));
    asked = <RecordedRequest>[];
    final real = app.adapter.handler;
    app.adapter.handler = (request) async {
      if (!request.path.startsWith('assistant/')) return real(request);
      asked.add(request);
      if (request.path == 'assistant/status') {
        return FakeResponse.ok(<String, Object?>{'available': true, 'provider': 'development'});
      }
      return await assistant(request) ?? const FakeResponse(404, <String, Object?>{'message': 'Not found'});
    };
    return app;
  }

  testWidgets('answers come through the stream endpoint, shown as they are written', (tester) async {
    final app = startWith((request) async {
      if (request.path != 'assistant/chat/stream') return null;
      return FakeResponse.events(<(String, Object?)>[
        ('delta', <String, Object?>{'text': '3 KYC files '}),
        ('delta', <String, Object?>{'text': 'wait for review.'}),
        ('done', <String, Object?>{'reply': '3 KYC files wait for review.', 'turnId': '66f0c0ffee0000000000aa09', 'proposals': <Object?>[]}),
      ], gap: const Duration(milliseconds: 300));
    });
    await app.pump(tester, size: const Size(1600, 1000));
    await tester.tap(find.byTooltip('Abra assistant'));
    await settle(tester);
    await tester.tap(find.text('KYC waiting'));
    for (var i = 0; i < 50 && find.text('3 KYC files ').evaluate().isEmpty; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }
    expect(find.text('3 KYC files '), findsOneWidget);
    await tester.pump(const Duration(seconds: 1));
    await settle(tester);
    expect(find.text('3 KYC files wait for review.'), findsOneWidget);
    expect(find.byTooltip('Helpful'), findsOneWidget);
    expect(asked.where((r) => r.path == 'assistant/chat/stream'), hasLength(1));
    expect(asked.where((r) => r.path == 'assistant/chat'), isEmpty);
  });

  testWidgets('inbox: a message about a booking is marked read and opens Bookings', (tester) async {
    final app = startWith((request) async {
      if (request.path == 'assistant/inbox') {
        return FakeResponse.ok(<String, Object?>{
          'unread': 1,
          'items': <Object?>[
            <String, Object?>{
              'id': '66f0c0ffee0000000000ab02',
              'kind': 'REFUND_UPDATED',
              'text': 'Refund RF-1 of Rs 900 for booking ABR123 is now Completed.',
              'bookingId': '66f0c0ffee0000000000ac02',
              'read': false,
            },
          ],
        });
      }
      if (request.path.endsWith('/read')) return FakeResponse.ok(<String, Object?>{'read': true});
      return null;
    });
    await app.pump(tester, size: const Size(1600, 1000));
    await tester.tap(find.byTooltip('Abra assistant'));
    await settle(tester);
    expect(find.byTooltip('Messages (1)'), findsOneWidget);
    await tester.tap(find.byKey(const Key('assistant-inbox')));
    await settle(tester);
    await tester.tap(find.textContaining('Refund RF-1'));
    await settle(tester);
    expect(asked.where((r) => r.method == 'POST' && r.path == 'assistant/inbox/66f0c0ffee0000000000ab02/read'), hasLength(1));
    expect(find.byType(AbraAssistantPanel), findsNothing);
    expect(locationOf(tester), '/bookings');
  });

  test('inbox targets: booking, trip, else the dashboard', () {
    AssistantInboxItem item({String? tripId, String? bookingId}) =>
        AssistantInboxItem(id: 'x', kind: 'K', text: 't', read: false, tripId: tripId, bookingId: bookingId);
    expect(adminInboxTarget(item(bookingId: 'b')), '/bookings');
    expect(adminInboxTarget(item(tripId: 't')), '/trips');
    expect(adminInboxTarget(item()), '/dashboard');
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
