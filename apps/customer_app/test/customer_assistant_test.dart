import 'package:customer_app/features/ai_assistant/ai_assistant_sheet.dart';
import 'package:customer_app/features/ai_assistant/controllers/ai_assistant_controller.dart';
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
          return FakeResponse.ok(<String, Object?>{'available': true, 'provider': 'development'});
        }
        if (req.path.contains('assistant/chat')) {
          chats.add(req.body as Map<Object?, Object?>);
          return FakeResponse.ok(<String, Object?>{
            'reply': 'Your bus is moving near Outer Ring Road.',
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
    expect(voice.spoken, <String>['Your bus is moving near Outer Ring Road.']);
    expect(find.byKey(const Key('assistant-emergency')), findsNothing);
    await tester.enterText(find.byKey(const Key('assistant-input')), 'someone is harassing me, help me');
    await tester.pump();
    expect(find.byKey(const Key('assistant-emergency')), findsOneWidget);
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
