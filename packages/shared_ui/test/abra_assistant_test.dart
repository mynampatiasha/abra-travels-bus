import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_ui/shared_ui.dart';


/// A backend that answers from a script and records every call.
class ScriptedBackend implements AssistantBackend {
  ScriptedBackend({this.isAvailable = true});

  bool isAvailable;
  final List<String> calls = <String>[];
  final List<String> sessions = <String>[];
  AssistantReply Function(String question) answer = (q) => AssistantReply(text: 'Answer to $q', turnId: 't1');
  Object? confirmError;

  @override
  Future<bool> available() async => isAvailable;

  @override
  Future<AssistantReply> ask({required String question, required String sessionId, String? language}) async {
    calls.add('ask:$question:$language');
    sessions.add(sessionId);
    return answer(question);
  }

  @override
  Future<String> confirm(String proposalId) async {
    calls.add('confirm:$proposalId');
    if (confirmError != null) throw confirmError!;
    return 'Done: the delay is reported.';
  }

  @override
  Future<void> decline(String proposalId) async => calls.add('decline:$proposalId');

  @override
  Future<void> feedback(String turnId, String value) async => calls.add('feedback:$turnId:$value');

  @override
  Future<void> forget(String sessionId) async => calls.add('forget:$sessionId');
}

/// A backend that also says whether changes may be proposed.
class ActionsBackend extends ScriptedBackend implements AssistantActionsBackend {
  ActionsBackend(this.actionsAllowed);

  @override
  bool? actionsAllowed;
}

Future<void> pumpPanel(WidgetTester tester, ScriptedBackend backend, {List<String> suggestions = const <String>[]}) async {
  await tester.pumpWidget(
    MaterialApp(
      home: Scaffold(
        body: AbraAssistantPanel(
          backend: backend,
          suggestions: suggestions,
          greeting: 'Hello',
          language: 'te',
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('asks the backend in the app language and shows the answer', (tester) async {
    final backend = ScriptedBackend();
    await pumpPanel(tester, backend, suggestions: const <String>['Next stop']);
    expect(find.text('Hello'), findsOneWidget);
    await tester.tap(find.text('Next stop'));
    await tester.pumpAndSettle();
    expect(backend.calls, <String>['ask:Next stop:te']);
    expect(find.text('Answer to Next stop'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('assistant-input')), 'who has not checked in?');
    await tester.tap(find.byTooltip('Send'));
    await tester.pumpAndSettle();
    expect(find.text('Answer to who has not checked in?'), findsOneWidget);
    // One chat, one session id: the backend remembers the conversation
    expect(backend.sessions.toSet(), hasLength(1));
  });

  testWidgets('a proposed change waits for Confirm, and only Confirm makes it', (tester) async {
    final backend = ScriptedBackend()
      ..answer = (_) => const AssistantReply(
        text: 'I can report it. Please confirm.',
        turnId: 't2',
        proposals: <AssistantProposal>[AssistantProposal(id: 'p1', description: 'Report a 30-minute delay')],
      );
    await pumpPanel(tester, backend);
    await tester.enterText(find.byKey(const Key('assistant-input')), 'report 30 min delay, traffic');
    await tester.tap(find.byTooltip('Send'));
    await tester.pumpAndSettle();
    expect(find.text('Report a 30-minute delay'), findsOneWidget);
    expect(find.text('Nothing changes until you confirm.'), findsOneWidget);
    expect(backend.calls.where((c) => c.startsWith('confirm')), isEmpty);
    await tester.tap(find.text('Confirm'));
    await tester.pumpAndSettle();
    expect(backend.calls.last, 'confirm:p1');
    expect(find.text('Done: the delay is reported.'), findsOneWidget);
    expect(find.text('Confirm'), findsNothing);
  });

  testWidgets('declining changes nothing, and a failed confirm shows the sentence', (tester) async {
    var n = 0;
    final backend = ScriptedBackend()
      ..answer = (_) {
        n += 1;
        return AssistantReply(
          text: 'Please confirm.',
          proposals: <AssistantProposal>[AssistantProposal(id: 'p$n', description: 'Change $n')],
        );
      }
      ..confirmError = const AssistantFailure('That proposed change was not found or has expired.');
    await pumpPanel(tester, backend);
    for (final question in <String>['first', 'second']) {
      await tester.enterText(find.byKey(const Key('assistant-input')), question);
      await tester.tap(find.byTooltip('Send'));
      await tester.pumpAndSettle();
    }
    await tester.tap(find.text('Decline').first);
    await tester.pumpAndSettle();
    expect(backend.calls, contains('decline:p1'));
    expect(find.text('Declined. Nothing was changed.'), findsOneWidget);
    await tester.tap(find.text('Confirm'));
    await tester.pumpAndSettle();
    expect(find.text('That proposed change was not found or has expired.'), findsOneWidget);
  });

  testWidgets('says when the assistant is not available and does not take questions', (tester) async {
    final backend = ScriptedBackend(isAvailable: false);
    await pumpPanel(tester, backend, suggestions: const <String>['Daily summary']);
    expect(find.text('The assistant is not available right now.'), findsOneWidget);
    await tester.tap(find.text('Daily summary'));
    await tester.pumpAndSettle();
    expect(backend.calls, isEmpty);
  });

  testWidgets('a new chat forgets the old session and starts another', (tester) async {
    final backend = ScriptedBackend();
    await pumpPanel(tester, backend);
    await tester.enterText(find.byKey(const Key('assistant-input')), 'hi');
    await tester.tap(find.byTooltip('Send'));
    await tester.pumpAndSettle();
    final first = backend.sessions.single;
    await tester.tap(find.text('New chat'));
    await tester.pumpAndSettle();
    expect(backend.calls.last, 'forget:$first');
    expect(find.text('Answer to hi'), findsNothing);
    await tester.enterText(find.byKey(const Key('assistant-input')), 'hi again');
    await tester.tap(find.byTooltip('Send'));
    await tester.pumpAndSettle();
    expect(backend.sessions.last, isNot(first));
  });

  testWidgets('thumbs up is sent for the answer', (tester) async {
    final backend = ScriptedBackend();
    await pumpPanel(tester, backend);
    await tester.enterText(find.byKey(const Key('assistant-input')), 'hi');
    await tester.tap(find.byTooltip('Send'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Helpful'));
    await tester.pumpAndSettle();
    expect(backend.calls.last, 'feedback:t1:UP');
  });

  group('JsonAssistantBackend', () {
    test('sends only the new question with the session id, and reads proposals', () async {
      final posted = <String, Object?>{};
      final backend = JsonAssistantBackend(
        get: (_) async => <String, Object?>{'available': true},
        post: (path, body) async {
          posted[path] = body;
          return <String, Object?>{
            'reply': 'ok',
            'turnId': 'abc',
            'proposals': <Object?>[
              <String, Object?>{'id': 'p1', 'description': 'Cancel seat 1', 'expiresAt': '2026-11-21T10:15:00Z'},
            ],
          };
        },
        delete: (_) async => null,
        messageOf: (_) => null,
      );
      final reply = await backend.ask(question: 'cancel it', sessionId: 'session-1234', language: 'hi');
      expect(posted['assistant/chat'], <String, Object?>{
        'messages': <Map<String, String>>[
          <String, String>{'role': 'user', 'content': 'cancel it'},
        ],
        'sessionId': 'session-1234',
        'language': 'hi',
      });
      expect(reply.proposals.single.description, 'Cancel seat 1');
      expect(await backend.available(), isTrue);
    });

    test("turns errors into the backend's sentence, or a plain one", () async {
      final backend = JsonAssistantBackend(
        get: (_) async => throw StateError('offline'),
        post: (path, _) async => throw path.contains('confirm') ? 'expired' : StateError('x'),
        delete: (_) async => throw StateError('offline'),
        messageOf: (error) => error == 'expired' ? 'That proposed change has expired.' : null,
      );
      expect(await backend.available(), isFalse);
      await expectLater(
        backend.confirm('p1'),
        throwsA(isA<AssistantFailure>().having((f) => f.message, 'message', 'That proposed change has expired.')),
      );
      await expectLater(
        backend.ask(question: 'q', sessionId: 's'),
        throwsA(isA<AssistantFailure>().having((f) => f.message, 'message', contains('could not answer'))),
      );
      await backend.forget('s'); // never throws
    });
  });

  testWidgets('hides suggestions that ask for a change while changes are switched off', (tester) async {
    Future<void> pump(AssistantBackend backend) => tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: AbraAssistantPanel(
            key: UniqueKey(),
            backend: backend,
            suggestions: const <String>['Next stop'],
            actionSuggestions: const <String>['Report 30 min delay'],
          ),
        ),
      ),
    );
    await pump(ActionsBackend(false));
    await tester.pumpAndSettle();
    expect(find.text('Next stop'), findsOneWidget);
    expect(find.text('Report 30 min delay'), findsNothing);

    await pump(ActionsBackend(true));
    await tester.pumpAndSettle();
    expect(find.text('Report 30 min delay'), findsOneWidget);

    // A backend that cannot tell shows it (the server still refuses politely)
    await pump(ScriptedBackend());
    await tester.pumpAndSettle();
    expect(find.text('Report 30 min delay'), findsOneWidget);
  });
}
