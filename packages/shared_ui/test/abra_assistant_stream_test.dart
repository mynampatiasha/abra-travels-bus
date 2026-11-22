import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_ui/shared_ui.dart';

import 'fake_voice.dart';

String sse(String event, Object? data) => 'event: $event\ndata: ${jsonEncode(data)}\n\n';

/// A JSON backend whose calls are recorded and answered by the test.
class Calls {
  final List<String> posts = <String>[];
  final List<Object?> postBodies = <Object?>[];
  final List<Object?> puts = <Object?>[];
  final List<String> streams = <String>[];
  Object? preferences = <String, Object?>{'speakReplies': null};
  Object? inbox = <String, Object?>{'unread': 0, 'items': <Object?>[]};
  Object? whole = <String, Object?>{'reply': 'Whole answer.', 'turnId': 't-whole'};

  /// What the stream call does: give a body, or throw.
  Future<Stream<List<int>>> Function()? stream;

  JsonAssistantBackend backend({bool withStream = true, bool withPut = true}) => JsonAssistantBackend(
    get: (path) async {
      if (path == 'assistant/status') return <String, Object?>{'available': true};
      if (path == 'assistant/preferences') return preferences;
      if (path == 'assistant/inbox') return inbox;
      return null;
    },
    post: (path, body) async {
      posts.add(path);
      postBodies.add(body);
      if (path == 'assistant/chat') return whole;
      return <String, Object?>{'read': true};
    },
    delete: (path) async => null,
    put: withPut
        ? (path, body) async {
            puts.add(body);
            return body;
          }
        : null,
    postStream: withStream
        ? (path, body) {
            streams.add(path);
            return stream!();
          }
        : null,
    messageOf: (error) =>
        error is AppException && error.failure is ApiFailure ? (error.failure as ApiFailure).message : null,
  );
}

Stream<List<int>> bytes(List<String> pieces) => Stream<List<int>>.fromIterable(pieces.map(utf8.encode));

Widget host(Widget child) => MaterialApp(home: Scaffold(body: child));

void main() {
  group('server-sent events', () {
    test('events are read even when a piece ends in the middle of a line or of a Telugu letter', () async {
      final whole = utf8.encode(
        ': keep-alive\r\n${sse('delta', {'text': 'మీ బస్సు '})}event: delta\r\ndata: {"text":"ఆలస్యం"}\r\n\r\n${sse('done', {'reply': 'x'})}',
      );
      // Cut into pieces of 3 bytes: Telugu letters are 3 bytes each and lines break anywhere
      final pieces = <List<int>>[
        for (var i = 0; i < whole.length; i += 3) whole.sublist(i, i + 3 > whole.length ? whole.length : i + 3),
      ];
      final events = await parseServerSentEvents(Stream<List<int>>.fromIterable(pieces)).toList();
      expect(events.map((e) => e.event), <String>['delta', 'delta', 'done']);
      expect((events[0].json! as Map)['text'], 'మీ బస్సు ');
      expect((events[1].json! as Map)['text'], 'ఆలస్యం');
    });

    test('a body typed Stream<Uint8List> (what Dio hands over) is read too', () async {
      final typed = Stream<Uint8List>.fromIterable(<Uint8List>[
        Uint8List.fromList(utf8.encode(sse('done', {'reply': 'ok'}))),
      ]);
      final events = await parseServerSentEvents(typed).toList();
      expect(events.single.event, 'done');
    });

    test('a last event without its blank line still counts; data lines are joined', () async {
      final events = await parseServerSentEvents(bytes(<String>['data: one\ndata: two\n\nevent: done\ndata: {}'])).toList();
      expect(events.first.event, 'message');
      expect(events.first.data, 'one\ntwo');
      expect(events.last.event, 'done');
    });
  });

  group('JsonAssistantBackend.askStreaming', () {
    test('the answer grows piece by piece, then the whole result with its proposals', () async {
      final calls = Calls()
        ..stream = () async => bytes(<String>[
              sse('delta', {'text': 'Your bus '}),
              sse('delta', {'text': 'is 20 minutes late.'}),
              sse('done', {
                'reply': 'Your bus is 20 minutes late.',
                'turnId': 't1',
                'proposals': [
                  {'id': 'p1', 'description': 'Cancel seat 4'},
                ],
              }),
            ]);
      final seen = <String>[];
      final reply = await calls.backend().askStreaming(
        question: 'where is my bus',
        sessionId: 'session-1',
        language: 'en',
        onText: seen.add,
      );
      expect(seen, <String>['Your bus ', 'Your bus is 20 minutes late.']);
      expect(reply.text, 'Your bus is 20 minutes late.');
      expect(reply.turnId, 't1');
      expect(reply.proposals.single.id, 'p1');
      expect(calls.streams, <String>['assistant/chat/stream']);
      expect(calls.posts, isEmpty); // asked once
    });

    test('no stream endpoint (404) or no connection: the whole answer the usual way', () async {
      for (final failure in <AppFailure>[
        const ApiFailure(code: 'RESOURCE_NOT_FOUND', message: 'Not found', statusCode: 404),
        const ServerFailure(statusCode: 404),
        const NetworkFailure(),
      ]) {
        final calls = Calls()..stream = () async => throw AppException(failure);
        final reply = await calls.backend().askStreaming(
          question: 'q',
          sessionId: 'session-1',
          onText: (_) {},
        );
        expect(reply.text, 'Whole answer.', reason: '$failure');
        expect(calls.posts, <String>['assistant/chat']);
        // Only the new question, with the session id
        expect(((calls.postBodies.single! as Map)['messages'] as List).single, {'role': 'user', 'content': 'q'});
      }
    });

    test("a refusal with the server's sentence (rate limit) is shown, never asked again", () async {
      final calls = Calls()
        ..stream = () async => throw const AppException(
              ApiFailure(code: 'RATE_LIMITED', message: 'Too many questions. Wait a minute.', statusCode: 429),
            );
      await expectLater(
        calls.backend().askStreaming(question: 'q', sessionId: 'session-1', onText: (_) {}),
        throwsA(isA<AssistantFailure>().having((f) => f.message, 'message', 'Too many questions. Wait a minute.')),
      );
      expect(calls.posts, isEmpty);
    });

    test('an error event after the answer started is shown as it is', () async {
      final calls = Calls()
        ..stream = () async => bytes(<String>[
              sse('delta', {'text': 'Looking'}),
              sse('error', {'code': 'SERVICE_UNAVAILABLE', 'message': 'The AI service is busy.'}),
            ]);
      await expectLater(
        calls.backend().askStreaming(question: 'q', sessionId: 'session-1', onText: (_) {}),
        throwsA(isA<AssistantFailure>().having((f) => f.message, 'message', 'The AI service is busy.')),
      );
      expect(calls.posts, isEmpty);
    });

    test('cut off after the first piece: said so, not asked twice; cut off before any piece: whole answer', () async {
      final broken = Calls()
        ..stream = () async => bytes(<String>[sse('delta', {'text': 'Half'})]);
      await expectLater(
        broken.backend().askStreaming(question: 'q', sessionId: 'session-1', onText: (_) {}),
        throwsA(isA<AssistantFailure>().having((f) => f.message, 'message', contains('cut off'))),
      );
      expect(broken.posts, isEmpty);

      final empty = Calls()..stream = () async => bytes(const <String>[]);
      expect(
        (await empty.backend().askStreaming(question: 'q', sessionId: 'session-1', onText: (_) {})).text,
        'Whole answer.',
      );
    });

    test('without postStream it asks the whole-answer endpoint', () async {
      final calls = Calls();
      final reply = await calls.backend(withStream: false).askStreaming(
        question: 'q',
        sessionId: 'session-1',
        onText: (_) {},
      );
      expect(reply.text, 'Whole answer.');
      expect(calls.posts, <String>['assistant/chat']);
    });
  });

  group('panel', () {
    testWidgets('the answer is shown while it is written and read aloud once, when complete', (tester) async {
      final pieces = StreamController<List<int>>();
      final calls = Calls()..stream = () async => pieces.stream;
      final voice = FakeVoice();
      await tester.pumpWidget(host(AbraAssistantPanel(backend: calls.backend(), voice: voice, speakReplies: true)));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('assistant-input')), 'where is my bus');
      await tester.tap(find.byTooltip('Send'));
      await tester.pump();
      expect(find.text('Looking it up...'), findsOneWidget);

      pieces.add(utf8.encode(sse('delta', {'text': 'Your bus is '})));
      await tester.pump();
      await tester.pump();
      expect(find.text('Your bus is '), findsOneWidget);
      expect(find.text('Looking it up...'), findsNothing);
      expect(voice.spoken, isEmpty); // never half an answer

      pieces.add(utf8.encode(sse('delta', {'text': 'near Kurnool.'})));
      await tester.pump();
      await tester.pump();
      expect(find.text('Your bus is near Kurnool.'), findsOneWidget);

      pieces.add(utf8.encode(sse('done', {'reply': 'Your bus is near Kurnool.', 'turnId': 't9'})));
      await pieces.close();
      await tester.pumpAndSettle();
      expect(find.text('Your bus is near Kurnool.'), findsOneWidget);
      expect(voice.spoken, <String>['Your bus is near Kurnool.']);
      expect(find.byTooltip('Helpful'), findsOneWidget);
      expect(calls.posts, isEmpty);
    });

    testWidgets('the whole-answer fallback is shown when there is no stream', (tester) async {
      final calls = Calls()..stream = () async => throw const AppException(ServerFailure(statusCode: 404));
      await tester.pumpWidget(host(AbraAssistantPanel(backend: calls.backend())));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('assistant-input')), 'q');
      await tester.tap(find.byTooltip('Send'));
      await tester.pumpAndSettle();
      expect(find.text('Whole answer.'), findsOneWidget);
      expect(calls.streams, hasLength(1));
      expect(calls.posts, <String>['assistant/chat']);
    });

    testWidgets('"Speak replies" comes from the person\'s saved setting and a change is saved', (tester) async {
      final calls = Calls()..preferences = <String, Object?>{'speakReplies': true};
      await tester.pumpWidget(host(AbraAssistantPanel(backend: calls.backend(), voice: FakeVoice())));
      await tester.pumpAndSettle();
      expect(tester.widget<Switch>(find.byKey(const Key('assistant-speak-replies'))).value, isTrue);
      await tester.tap(find.byKey(const Key('assistant-speak-replies')));
      await tester.pumpAndSettle();
      expect(tester.widget<Switch>(find.byKey(const Key('assistant-speak-replies'))).value, isFalse);
      expect(calls.puts, <Object?>[
        {'speakReplies': false},
      ]);
    });

    testWidgets('never chosen: the app default stays (on in the driver app)', (tester) async {
      final calls = Calls();
      await tester.pumpWidget(
        host(AbraAssistantPanel(backend: calls.backend(), voice: FakeVoice(), speakReplies: true)),
      );
      await tester.pumpAndSettle();
      expect(tester.widget<Switch>(find.byKey(const Key('assistant-speak-replies'))).value, isTrue);
      expect(calls.puts, isEmpty);
    });

    testWidgets('no voice for the language: the sentence is shown and the answer stays on screen', (tester) async {
      final calls = Calls()..stream = () async => bytes(<String>[sse('done', {'reply': 'ఉత్తరం'})]);
      await tester.pumpWidget(
        host(
          AbraAssistantPanel(
            backend: calls.backend(),
            voice: _NoTeluguVoice(),
            speakReplies: true,
            language: 'te',
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('assistant-input')), 'బస్సు');
      await tester.tap(find.byTooltip('Send'));
      await tester.pumpAndSettle();
      expect(find.text('ఉత్తరం'), findsOneWidget);
      expect(find.text('This device has no Telugu voice.'), findsOneWidget);
    });

    testWidgets('inbox: unread badge, a tap marks it read and opens its screen, Ask puts the question', (tester) async {
      final calls = Calls()
        ..stream = (() async => bytes(<String>[sse('done', {'reply': 'Near Kurnool.'})]))
        ..inbox = <String, Object?>{
          'unread': 2,
          'items': [
            {
              'id': 'm1',
              'kind': 'TRIP_DELAYED',
              'text': 'Your bus Hyderabad to Bengaluru is running about 40 minutes late.',
              'suggestion': 'Where is my bus?',
              'tripId': 'trip-1',
              'bookingId': null,
              'read': false,
              'createdAt': '2026-11-22T10:00:00.000Z',
            },
            {
              'id': 'm2',
              'kind': 'REFUND_UPDATED',
              'text': 'Refund R-1 of Rs 900 is now Completed.',
              'suggestion': 'Refund status',
              'bookingId': 'booking-2',
              'read': false,
            },
          ],
        };
      final opened = <AssistantInboxItem>[];
      await tester.pumpWidget(host(AbraAssistantPanel(backend: calls.backend(), onOpenInboxItem: opened.add)));
      await tester.pumpAndSettle();
      expect(find.byTooltip('Messages (2)'), findsOneWidget);
      expect(find.text('2'), findsOneWidget);

      await tester.tap(find.byKey(const Key('assistant-inbox')));
      await tester.pumpAndSettle();
      expect(find.textContaining('40 minutes late'), findsOneWidget);
      await tester.tap(find.textContaining('40 minutes late'));
      await tester.pumpAndSettle();
      expect(calls.posts, <String>['assistant/inbox/m1/read']);
      expect(opened.single.tripId, 'trip-1');
      expect(find.byTooltip('Messages (1)'), findsOneWidget);

      // Opening it again does not mark it again
      await tester.tap(find.textContaining('40 minutes late'));
      await tester.pumpAndSettle();
      expect(calls.posts, <String>['assistant/inbox/m1/read']);
      expect(opened, hasLength(2));

      await tester.tap(find.byKey(const Key('assistant-inbox-ask-m1')));
      await tester.pumpAndSettle();
      expect(calls.streams, <String>['assistant/chat/stream']);
      expect(find.text('Near Kurnool.'), findsOneWidget);
    });

    testWidgets('an empty inbox says so; a backend without an inbox shows no button', (tester) async {
      await tester.pumpWidget(host(AbraAssistantPanel(backend: Calls().backend())));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('assistant-inbox')));
      await tester.pumpAndSettle();
      expect(find.text('No messages from the assistant yet.'), findsOneWidget);
      await tester.tap(find.byKey(const Key('assistant-back-to-chat')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('assistant-input')), findsOneWidget);

      await tester.pumpWidget(host(AbraAssistantPanel(backend: _PlainBackend())));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('assistant-inbox')), findsNothing);
    });
  });
}

class _NoTeluguVoice extends FakeVoice {
  @override
  Future<void> speak(String text, String localeTag) async {
    if (localeTag == 'te-IN') throw const AssistantVoiceProblem('This device has no Telugu voice.');
    await super.speak(text, localeTag);
  }
}

class _PlainBackend implements AssistantBackend {
  @override
  Future<bool> available() async => true;
  @override
  Future<AssistantReply> ask({required String question, required String sessionId, String? language}) async =>
      const AssistantReply(text: 'ok');
  @override
  Future<String> confirm(String proposalId) async => 'Done.';
  @override
  Future<void> decline(String proposalId) async {}
  @override
  Future<void> feedback(String turnId, String value) async {}
  @override
  Future<void> forget(String sessionId) async {}
}
