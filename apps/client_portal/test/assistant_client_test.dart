import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:client_portal/features/assistant/assistant_client.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

import 'support/test_portal.dart';

/// The operator assistant panel of the client portal (it replaced a dialog of
/// canned answers): through the portal's real API client against a fake
/// backend, it asks the real endpoints and a driver assignment waits for
/// Confirm.
void main() {
  late List<RecordedRequest> asked;
  var proposals = 0;
  Finder inPanel(Finder finder) => find.descendant(of: find.byType(AbraAssistantPanel), matching: finder);

  TestPortal start() {
    final app = TestPortal.signedIn(FakeBackend(Persona.operatorManager));
    asked = <RecordedRequest>[];
    final real = app.adapter.handler;
    app.adapter.handler = (request) async {
      if (!request.path.startsWith('assistant/')) return real(request);
      asked.add(request);
      if (request.path == 'assistant/status') {
        return FakeResponse.ok(<String, Object?>{'available': true, 'provider': 'development'});
      }
      // This fake server has no stream endpoint: the panel falls back to the whole answer
      // (streaming has its own test below)
      if (request.path == 'assistant/chat/stream') {
        return const FakeResponse(404, <String, Object?>{'message': 'Not found'});
      }
      if (request.path == 'assistant/chat') {
        final question = (((request.body as Map)['messages'] as List).single as Map)['content'];
        if (question == 'Trips without a driver') {
          return FakeResponse.ok(<String, Object?>{
            'reply': '1 trip in the next 48 hours has no driver: TRP-1042 Hyderabad to Bengaluru.',
            'turnId': '66f0c0ffee0000000000cc01',
            'proposals': <Object?>[],
          });
        }
        proposals += 1;
        return FakeResponse.ok(<String, Object?>{
          'reply': 'I can do this: Assign driver Ravi Kumar to trip TRP-1042. Please confirm on screen.',
          'turnId': '66f0c0ffee0000000000cc02',
          'proposals': <Object?>[
            <String, Object?>{'id': '66f0c0ffee0000000000dd0$proposals', 'description': 'Assign driver Ravi Kumar to trip TRP-1042'},
          ],
        });
      }
      if (request.path.endsWith('/confirm')) {
        return FakeResponse.ok(<String, Object?>{'status': 'DONE', 'message': 'Ravi Kumar is now the driver of trip TRP-1042.'});
      }
      if (request.path.endsWith('/decline')) return FakeResponse.ok(<String, Object?>{'status': 'DECLINED'});
      return FakeResponse.ok(<String, Object?>{'forgotten': true});
    };
    return app;
  }

  Future<void> openPanel(WidgetTester tester, TestPortal app, {Size size = const Size(1600, 1000)}) async {
    await app.pump(tester, size: size);
    await tester.tap(find.byTooltip('Abra assistant'));
    await settle(tester);
  }

  testWidgets('answers the operator questions from the real endpoint', (tester) async {
    final app = start();
    await openPanel(tester, app);
    for (final chip in <String>['Daily summary', 'Bookings today', 'Occupancy today', 'Trips without a driver', 'My drivers']) {
      expect(inPanel(find.text(chip)), findsOneWidget);
    }
    await tester.tap(inPanel(find.text('Trips without a driver')));
    await settle(tester);
    expect(find.textContaining('TRP-1042 Hyderabad to Bengaluru'), findsOneWidget);
    expect(((asked.last.body as Map)['messages'] as List), hasLength(1));
  });

  testWidgets('assigning a driver waits for Confirm; Decline changes nothing', (tester) async {
    final app = start();
    await openPanel(tester, app);
    await tester.enterText(find.byKey(const Key('assistant-input')), 'assign Ravi Kumar to TRP-1042');
    await tester.tap(find.byTooltip('Send'));
    await settle(tester);
    expect(find.text('Assign driver Ravi Kumar to trip TRP-1042'), findsOneWidget);
    expect(asked.where((r) => r.path.endsWith('/confirm')), isEmpty);
    await tester.tap(find.text('Decline'));
    await settle(tester);
    expect(find.text('Declined. Nothing was changed.'), findsOneWidget);
    expect(asked.where((r) => r.path.endsWith('/confirm')), isEmpty);

    await tester.enterText(find.byKey(const Key('assistant-input')), 'assign Ravi Kumar to TRP-1042');
    await tester.tap(find.byTooltip('Send'));
    await settle(tester);
    await tester.tap(find.text('Confirm'));
    await settle(tester);
    expect(asked.where((r) => r.path == 'assistant/actions/66f0c0ffee0000000000dd02/confirm'), hasLength(1));
    expect(find.text('Ravi Kumar is now the driver of trip TRP-1042.'), findsOneWidget);
  });

  testWidgets('the assistant button is there on a phone too', (tester) async {
    final app = start();
    await openPanel(tester, app, size: const Size(740, 900));
    expect(inPanel(find.text('Daily summary')), findsOneWidget);
  });

  testWidgets('voice: microphone and "Speak replies" when the browser has speech; none without', (tester) async {
    final app = start();
    final voice = _FakeVoice(<VoiceHearing>[const VoiceHearing.problem('Speech is not available in this browser. Please type.')]);
    await app.pump(tester, size: const Size(1600, 1000), overrides: [clientAssistantVoiceProvider.overrideWithValue(voice)]);
    await tester.tap(find.byTooltip('Abra assistant'));
    await settle(tester);
    await tester.tap(inPanel(find.byKey(const Key('assistant-mic'))));
    await settle(tester);
    expect(find.text('Speech is not available in this browser. Please type.'), findsOneWidget);
    expect(asked.where((r) => r.path == 'assistant/chat'), isEmpty);
  });

  testWidgets('no speech engine: no voice buttons', (tester) async {
    final app = start();
    await openPanel(tester, app);
    expect(inPanel(find.byKey(const Key('assistant-mic'))), findsNothing);
  });

  // ----- streamed answers, the inbox, "Speak replies" remembered -----

  TestPortal startWith(Future<FakeResponse?> Function(RecordedRequest request) assistant) {
    final app = TestPortal.signedIn(FakeBackend(Persona.operatorManager));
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

  testWidgets('the answer comes through the stream endpoint and is shown as it is written', (tester) async {
    final app = startWith((request) async {
      if (request.path != 'assistant/chat/stream') return null;
      return FakeResponse.events(<(String, Object?)>[
        ('delta', <String, Object?>{'text': 'Today: 12 bookings, '}),
        ('delta', <String, Object?>{'text': '84% full.'}),
        ('done', <String, Object?>{'reply': 'Today: 12 bookings, 84% full.', 'turnId': '66f0c0ffee0000000000cc09', 'proposals': <Object?>[]}),
      ], gap: const Duration(milliseconds: 300));
    });
    await openPanel(tester, app);
    await tester.tap(inPanel(find.text('Daily summary')));
    // The first piece is on screen while the rest is still being written
    for (var i = 0; i < 50 && inPanel(find.text('Today: 12 bookings, ')).evaluate().isEmpty; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }
    expect(inPanel(find.text('Today: 12 bookings, ')), findsOneWidget);
    expect(inPanel(find.text('Today: 12 bookings, 84% full.')), findsNothing);
    await tester.pump(const Duration(seconds: 1));
    await settle(tester);
    expect(inPanel(find.text('Today: 12 bookings, 84% full.')), findsOneWidget);
    // The whole result (done) arrived: the answer has its thumbs
    expect(inPanel(find.byTooltip('Helpful')), findsOneWidget);
    final stream = asked.singleWhere((r) => r.path == 'assistant/chat/stream');
    expect(stream.header('Accept'), 'text/event-stream');
    expect((((stream.body as Map)['messages'] as List).single as Map)['content'], 'Daily summary');
    expect(asked.where((r) => r.path == 'assistant/chat'), isEmpty);
  });

  testWidgets('inbox: unread badge; a tap marks the message read and opens Trips', (tester) async {
    final app = startWith((request) async {
      if (request.path == 'assistant/inbox') {
        return FakeResponse.ok(<String, Object?>{
          'unread': 1,
          'items': <Object?>[
            <String, Object?>{
              'id': '66f0c0ffee0000000000ab01',
              'kind': 'TRIP_WITHOUT_DRIVER',
              'text': 'Trip TRP-1042 (Hyderabad to Bengaluru, 23 Nov 9:30 pm) has no driver yet.',
              'suggestion': 'Trips without a driver',
              'tripId': '66f0c0ffee0000000000ac01',
              'bookingId': null,
              'read': false,
              'createdAt': '2026-11-22T08:00:00.000Z',
            },
          ],
        });
      }
      if (request.path.endsWith('/read')) return FakeResponse.ok(<String, Object?>{'read': true});
      return null;
    });
    await openPanel(tester, app);
    expect(inPanel(find.byTooltip('Messages (1)')), findsOneWidget);
    await tester.tap(inPanel(find.byKey(const Key('assistant-inbox'))));
    await settle(tester);
    await tester.tap(inPanel(find.textContaining('has no driver yet')));
    await settle(tester);
    expect(asked.where((r) => r.path == 'assistant/inbox/66f0c0ffee0000000000ab01/read' && r.method == 'POST'), hasLength(1));
    expect(find.byType(AbraAssistantPanel), findsNothing); // closed
    expect(locationOf(tester), '/trips');
  });

  testWidgets('"Speak replies" is loaded from the server and a change is saved there', (tester) async {
    final app = startWith((request) async {
      if (request.path == 'assistant/preferences' && request.method == 'GET') {
        return FakeResponse.ok(<String, Object?>{'speakReplies': true});
      }
      if (request.path == 'assistant/preferences' && request.method == 'PUT') {
        return FakeResponse.ok(request.body);
      }
      return null;
    });
    await app.pump(tester, size: const Size(1600, 1000), overrides: [clientAssistantVoiceProvider.overrideWithValue(_FakeVoice(<VoiceHearing>[]))]);
    await tester.tap(find.byTooltip('Abra assistant'));
    await settle(tester);
    final speakSwitch = inPanel(find.byKey(const Key('assistant-speak-replies')));
    expect(tester.widget<Switch>(speakSwitch).value, isTrue);
    await tester.tap(speakSwitch);
    await settle(tester);
    final saved = asked.singleWhere((r) => r.method == 'PUT');
    expect(saved.path, 'assistant/preferences');
    expect(saved.body, <String, Object?>{'speakReplies': false});
  });
}

class _FakeVoice implements AssistantVoice {
  _FakeVoice(this.hearings);
  final List<VoiceHearing> hearings;
  @override
  bool get canListen => true;
  @override
  bool get canSpeak => true;
  @override
  Future<VoiceHearing> listen(String localeTag) async =>
      hearings.isEmpty ? const VoiceHearing.problem('Nothing was heard.') : hearings.removeAt(0);
  @override
  Future<void> speak(String text, String localeTag) async {}
  @override
  Future<void> stop() async {}
}
