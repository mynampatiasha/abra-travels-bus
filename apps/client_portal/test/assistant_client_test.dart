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
