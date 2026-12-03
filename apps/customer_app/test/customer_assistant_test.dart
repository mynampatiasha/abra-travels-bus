import 'dart:async';

import 'package:customer_app/features/ai_assistant/ai_assistant_sheet.dart';
import 'package:customer_app/features/ai_assistant/controllers/ai_assistant_controller.dart';
import 'package:customer_app/routing/customer_router.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

import 'support/test_app.dart';

void main() {
  testWidgets('aiAssistantStatusProvider returns availability from backend', (tester) async {
    final app = TestApp(
      stored: storedSession,
      handler: (req) async {
        if (req.path == 'me') return currentUserResponse;
        if (req.path.contains('assistant/status')) {
          return FakeResponse.ok(<String, Object?>{
            'available': true,
            'provider': 'groq',
          });
        }
        return const FakeResponse(404, <String, Object?>{'message': 'Not found'});
      },
    );
    await app.pump(tester);
    final container = ProviderScope.containerOf(
      tester.element(find.byType(MaterialApp)),
    );
    final sub = container.listen(aiAssistantStatusProvider, (_, _) {});
    addTearDown(sub.close);
    await app.run(tester, container.read(aiAssistantStatusProvider.future));
    expect(container.read(aiAssistantStatusProvider).value, isTrue);
  });

  testWidgets('AI Assistant controller sends message and accepts reply with proposals', (
    tester,
  ) async {
    final app = TestApp(
      stored: storedSession,
      handler: (req) async {
        if (req.path == 'me') return currentUserResponse;
        if (req.path.contains('assistant/status')) {
          return FakeResponse.ok(<String, Object?>{
            'available': true,
            'provider': 'groq',
          });
        }
        if (req.path.contains('assistant/chat')) {
          return FakeResponse.ok(<String, Object?>{
            'reply': 'I can help you cancel seats 2A, 2B.',
            'turnId': 'turn-999',
            'toolsUsed': ['propose_cancel_booking'],
            'proposals': [
              {
                'id': 'act-1',
                'description': 'Cancel seats 2A, 2B with ₹1,200 refund',
              },
            ],
          });
        }
        if (req.path.contains('assistant/actions/act-1/confirm')) {
          return FakeResponse.ok(<String, Object?>{
            'status': 'DONE',
            'message': 'Booking cancelled successfully.',
          });
        }
        return const FakeResponse(404, <String, Object?>{'message': 'Not found'});
      },
    );
    await app.pump(tester);
    final container = ProviderScope.containerOf(
      tester.element(find.byType(MaterialApp)),
    );

    final sub = container.listen(aiAssistantStatusProvider, (_, _) {});
    addTearDown(sub.close);
    await app.run(tester, container.read(aiAssistantStatusProvider.future));
    expect(container.read(aiAssistantStatusProvider).value, isTrue);

    final notifier = container.read(aiAssistantMessagesProvider.notifier);
    await app.run(tester, notifier.sendMessage('Cancel my booking'));

    final messages = container.read(aiAssistantMessagesProvider);
    expect(messages.length, 3); // initial greeting + user + ai
    expect(messages.last.text, 'I can help you cancel seats 2A, 2B.');
    expect(messages.last.turnId, 'turn-999');
    expect(messages.last.proposals.length, 1);
    expect(messages.last.proposals.first.description, 'Cancel seats 2A, 2B with ₹1,200 refund');

    // Confirm action
    await app.run(tester, notifier.confirmAction('act-1'));
    final afterConfirm = container.read(aiAssistantMessagesProvider);
    expect(afterConfirm.last.proposals.first.status, 'DONE');
    expect(afterConfirm.last.proposals.first.resultMessage, 'Booking cancelled successfully.');
  });

  testWidgets('sends only the new question with one session id; a new chat forgets it', (tester) async {
    final chats = <Map<Object?, Object?>>[];
    final deletes = <String>[];
    final app = TestApp(
      stored: storedSession,
      handler: (req) async {
        if (req.path == 'me') return currentUserResponse;
        if (req.path.contains('assistant/status')) {
          return FakeResponse.ok(<String, Object?>{'available': true, 'provider': 'development'});
        }
        if (req.path.contains('assistant/chat')) {
          chats.add(req.body as Map<Object?, Object?>);
          return FakeResponse.ok(<String, Object?>{
            'reply': 'Answer ${chats.length}',
            'turnId': 'turn-${chats.length}',
            'toolsUsed': <String>[],
            'proposals': <Object?>[],
          });
        }
        if (req.path.contains('assistant/sessions/')) {
          deletes.add(req.path);
          return FakeResponse.ok(<String, Object?>{'forgotten': true});
        }
        return const FakeResponse(404, <String, Object?>{'message': 'Not found'});
      },
    );
    await app.pump(tester);
    final container = ProviderScope.containerOf(tester.element(find.byType(MaterialApp)));
    final notifier = container.read(aiAssistantMessagesProvider.notifier);
    for (var i = 0; i < 12; i += 1) {
      await app.run(tester, notifier.sendMessage('Question $i'));
    }
    // Twelve questions: every request still holds one message (the backend remembers the rest)
    expect(chats, hasLength(12));
    expect(chats.every((c) => (c['messages'] as List).length == 1), isTrue);
    expect(chats.map((c) => c['sessionId']).toSet(), hasLength(1));
    expect(chats.first.containsKey('language'), isFalse); // the backend uses Accept-Language
    final first = notifier.sessionId;
    notifier.clearHistory();
    await app.run(tester, Future<void>.delayed(Duration.zero));
    expect(deletes.single, endsWith('assistant/sessions/$first'));
    await app.run(tester, notifier.sendMessage('Again'));
    expect(chats.last['sessionId'], isNot(first));
  });

  testWidgets('voice: the spoken question is shown in the box, replies are read aloud when switched on, danger shows SOS', (tester) async {
    final voice = _FakeVoice(<VoiceHearing>[const VoiceHearing.heard('where is my bus')]);
    final chats = <Map<Object?, Object?>>[];
    final app = TestApp(
      stored: storedSession,
      extraOverrides: [customerAssistantVoiceProvider.overrideWithValue(voice)],
      handler: (req) async {
        if (req.path == 'me') return currentUserResponse;
        if (req.path.contains('assistant/status')) {
          return FakeResponse.ok(<String, Object?>{'available': true, 'provider': 'development', 'actionsAllowed': false});
        }
        if (req.path.contains('assistant/chat')) {
          chats.add(req.body as Map<Object?, Object?>);
          return FakeResponse.ok(<String, Object?>{
            'reply': 'Your bus is **moving** near Outer Ring Road.',
            'turnId': 'turn-v',
            'toolsUsed': <String>['where_is_my_bus'],
            'proposals': <Object?>[],
          });
        }
        return const FakeResponse(404, <String, Object?>{'message': 'Not found'});
      },
    );
    await app.pump(tester);
    AiAssistantSheet.show(tester.element(find.byType(Scaffold).first));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('assistant-mic')));
    await tester.pumpAndSettle();
    expect(find.text('Heard: where is my bus'), findsOneWidget);
    expect(chats, isEmpty); // the customer checks it first
    expect(voice.locales.single, 'en-IN');
    await tester.tap(find.byKey(const Key('assistant-speak-replies')));
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.arrow_upward));
    await app.run(tester, Future<void>.delayed(const Duration(milliseconds: 300)));
    await tester.pumpAndSettle();
    expect(((chats.single['messages'] as List).single as Map)['content'], 'where is my bus');
    // Shown in bold and read aloud without the ** of the answer
    expect(find.text('Your bus is moving near Outer Ring Road.'), findsOneWidget);
    expect(find.textContaining('**'), findsNothing);
    expect(voice.spoken, <String>['Your bus is moving near Outer Ring Road.']);
    // Changes are switched off: no "Cancel my booking" button that could only refuse
    expect(find.text('Cancel my booking'), findsNothing);
    expect(find.text('My bookings'), findsOneWidget);
    expect(find.byKey(const Key('assistant-emergency')), findsNothing);
    await tester.enterText(find.byKey(const Key('assistant-input')), 'someone is harassing me, help me');
    await tester.pump();
    expect(find.byKey(const Key('assistant-emergency')), findsOneWidget);
  });

  // ----- streamed answers, the inbox, "Speak replies" remembered -----

  testWidgets('the answer is shown while it is written (stream endpoint) and read aloud once, when complete', (tester) async {
    final voice = _FakeVoice(<VoiceHearing>[]);
    final app = TestApp(
      stored: storedSession,
      extraOverrides: [customerAssistantVoiceProvider.overrideWithValue(voice)],
      handler: (req) async {
        if (req.path == 'me') return currentUserResponse;
        if (req.path.contains('assistant/status')) {
          return FakeResponse.ok(<String, Object?>{'available': true, 'provider': 'groq'});
        }
        if (req.path == 'assistant/preferences') return FakeResponse.ok(<String, Object?>{'speakReplies': true});
        if (req.path == 'assistant/chat/stream') {
          return FakeResponse.events(<(String, Object?)>[
            ('delta', <String, Object?>{'text': 'Your bus is '}),
            ('delta', <String, Object?>{'text': '20 minutes away.'}),
            ('done', <String, Object?>{'reply': 'Your bus is 20 minutes away.', 'turnId': 'turn-s', 'proposals': <Object?>[]}),
          ], gap: const Duration(milliseconds: 300));
        }
        return const FakeResponse(404, <String, Object?>{'message': 'Not found'});
      },
    );
    await app.pump(tester);
    unawaited(AiAssistantSheet.show(tester.element(find.byType(Scaffold).first)));
    await tester.pumpAndSettle();
    // The saved "Speak replies" of this customer is on
    expect(tester.widget<Switch>(find.byKey(const Key('assistant-speak-replies'))).value, isTrue);
    await tester.enterText(find.byKey(const Key('assistant-input')), 'where is my bus');
    await tester.tap(find.byIcon(Icons.arrow_upward));
    for (var i = 0; i < 50 && find.text('Your bus is ').evaluate().isEmpty; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }
    expect(find.text('Your bus is '), findsOneWidget);
    expect(voice.spoken, isEmpty);
    await tester.pump(const Duration(seconds: 1));
    await tester.pumpAndSettle();
    expect(find.text('Your bus is 20 minutes away.'), findsOneWidget);
    expect(voice.spoken, <String>['Your bus is 20 minutes away.']);
  });

  testWidgets('inbox: unread badge; a message about a booking is marked read and opens that booking', (tester) async {
    final asked = <RecordedRequest>[];
    final app = TestApp(
      stored: storedSession,
      handler: (req) async {
        asked.add(req);
        if (req.path == 'me') return currentUserResponse;
        if (req.path.contains('assistant/status')) {
          return FakeResponse.ok(<String, Object?>{'available': true, 'provider': 'groq'});
        }
        if (req.path == 'assistant/inbox') {
          return FakeResponse.ok(<String, Object?>{
            'unread': 2,
            'items': <Object?>[
              <String, Object?>{
                'id': '66f0c0ffee0000000000ab04',
                'kind': 'BOOKING_CANCELLED',
                'text': 'Seat 4 of booking ABR123 (Hyderabad to Bengaluru) is cancelled. Refund: Rs 900.',
                'suggestion': 'Refund status',
                'bookingId': '66f0c0ffee0000000000ac04',
                'read': false,
              },
              <String, Object?>{
                'id': '66f0c0ffee0000000000ab05',
                'kind': 'TRIP_DELAYED',
                'text': 'Your bus Hyderabad to Bengaluru is running about 40 minutes late.',
                'tripId': '66f0c0ffee0000000000ac05',
                'read': false,
              },
            ],
          });
        }
        if (req.path.endsWith('/read')) return FakeResponse.ok(<String, Object?>{'read': true});
        return const FakeResponse(404, <String, Object?>{'message': 'Not found'});
      },
    );
    await app.pump(tester);
    unawaited(AiAssistantSheet.show(tester.element(find.byType(Scaffold).first)));
    await tester.pumpAndSettle();
    expect(find.byTooltip('Messages (2)'), findsOneWidget);
    await tester.tap(find.byKey(const Key('assistant-inbox')));
    await tester.pumpAndSettle();
    await tester.tap(find.textContaining('Seat 4 of booking ABR123'));
    await app.run(tester, Future<void>.delayed(const Duration(milliseconds: 50)));
    expect(asked.where((r) => r.method == 'POST' && r.path == 'assistant/inbox/66f0c0ffee0000000000ab04/read'), hasLength(1));
    final container = ProviderScope.containerOf(tester.element(find.byType(MaterialApp)));
    expect(
      container.read(customerRouterProvider).routerDelegate.currentConfiguration.uri.path,
      '/my-trips/66f0c0ffee0000000000ac04',
    );
    expect(find.byType(AiAssistantSheet), findsNothing);
  });

  testWidgets('flipping "Speak replies" saves it for this customer', (tester) async {
    final puts = <Object?>[];
    final app = TestApp(
      stored: storedSession,
      extraOverrides: [customerAssistantVoiceProvider.overrideWithValue(_FakeVoice(<VoiceHearing>[]))],
      handler: (req) async {
        if (req.path == 'me') return currentUserResponse;
        if (req.path.contains('assistant/status')) {
          return FakeResponse.ok(<String, Object?>{'available': true, 'provider': 'groq'});
        }
        if (req.path == 'assistant/preferences' && req.method == 'PUT') {
          puts.add(req.body);
          return FakeResponse.ok(req.body);
        }
        if (req.path == 'assistant/preferences') return FakeResponse.ok(<String, Object?>{'speakReplies': null});
        return const FakeResponse(404, <String, Object?>{'message': 'Not found'});
      },
    );
    await app.pump(tester);
    unawaited(AiAssistantSheet.show(tester.element(find.byType(Scaffold).first)));
    await tester.pumpAndSettle();
    expect(tester.widget<Switch>(find.byKey(const Key('assistant-speak-replies'))).value, isFalse);
    await tester.tap(find.byKey(const Key('assistant-speak-replies')));
    await app.run(tester, Future<void>.delayed(const Duration(milliseconds: 50)));
    expect(puts, <Object?>[
      <String, Object?>{'speakReplies': true},
    ]);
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
