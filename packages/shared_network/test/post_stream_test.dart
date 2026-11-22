import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_network/shared_network.dart';
import 'package:test/test.dart';

import 'api_client_test.dart' show FakeTokenSource, harness;

Future<String> textOf(Stream<List<int>> stream) => utf8.decodeStream(stream);

void main() {
  test('sends the question with the token, the language and Accept text/event-stream, and hands the events on', () async {
    final h = harness(
      (request) async => FakeResponse.events(<(String, Object?)>[
        ('delta', <String, Object?>{'text': 'Your bus '}),
        ('done', <String, Object?>{'reply': 'Your bus is late.'}),
      ]),
      tokens: FakeTokenSource(),
      languageTag: () => 'te',
    );
    final body = await textOf(await h.client.postStream('assistant/chat/stream', body: <String, Object?>{'q': 1}));
    expect(body, contains('event: delta'));
    expect(body, contains('event: done'));
    final sent = h.adapter.requests.single;
    expect(sent.method, 'POST');
    expect(sent.path, 'assistant/chat/stream');
    expect(sent.header('Authorization'), 'Bearer access-1');
    expect(sent.header('Accept'), 'text/event-stream');
    expect(sent.header('Accept-Language'), 'te');
    expect(sent.body, <String, Object?>{'q': 1});
  });

  test('pieces arrive one by one, as the server writes them', () async {
    final h = harness(
      (request) async => FakeResponse.events(<(String, Object?)>[
        ('delta', <String, Object?>{'text': 'a'}),
        ('delta', <String, Object?>{'text': 'b'}),
        ('done', <String, Object?>{'reply': 'ab'}),
      ], gap: const Duration(milliseconds: 5)),
      tokens: FakeTokenSource(),
    );
    final pieces = await (await h.client.postStream('assistant/chat/stream')).toList();
    expect(pieces.length, 3);
  });

  test('an error answer throws the API failure (rate limit) without sending again', () async {
    final h = harness(
      (request) async => FakeResponse.error(429, 'RATE_LIMITED', message: 'Too many questions. Try again in a minute.'),
      tokens: FakeTokenSource(),
    );
    final failure = await () async {
      try {
        await h.client.postStream('assistant/chat/stream');
      } on AppException catch (e) {
        return e.failure;
      }
      return null;
    }();
    expect(failure, isA<ApiFailure>());
    expect((failure! as ApiFailure).message, 'Too many questions. Try again in a minute.');
    expect(h.adapter.requests, hasLength(1));
  });

  test('an expired token is refreshed once and the stream is asked again', () async {
    var calls = 0;
    final tokens = FakeTokenSource();
    final h = harness((request) async {
      calls++;
      if (calls == 1) return FakeResponse.error(401, 'TOKEN_EXPIRED');
      return FakeResponse.events(<(String, Object?)>[('done', <String, Object?>{'reply': 'ok'})]);
    }, tokens: tokens);
    final body = await textOf(await h.client.postStream('assistant/chat/stream'));
    expect(body, contains('event: done'));
    expect(tokens.refreshCalls, 1);
    expect(h.adapter.requests.last.header('Authorization'), 'Bearer access-2');
  });

  test('a plain JSON success (a server that does not stream) becomes one done event with its data', () async {
    final h = harness(
      (request) async => FakeResponse.ok(<String, Object?>{'reply': 'Whole answer', 'turnId': 't1'}),
      tokens: FakeTokenSource(),
    );
    final body = await textOf(await h.client.postStream('assistant/chat/stream'));
    expect(body, startsWith('event: done\ndata: '));
    final data = jsonDecode(body.split('data: ')[1].trim()) as Map;
    expect(data['reply'], 'Whole answer');
    expect(h.adapter.requests, hasLength(1));
  });

  test('signed out: no request at all', () async {
    final h = harness((request) async => FakeResponse.ok(null));
    await expectLater(h.client.postStream('assistant/chat/stream'), throwsA(isA<AppException>()));
    expect(h.adapter.requests, isEmpty);
  });

  test('no answer at all (offline) is a network failure', () async {
    final h = harness(
      (request) async => throw DioException.connectionError(
        requestOptions: request.options,
        reason: 'offline',
      ),
      tokens: FakeTokenSource(),
    );
    try {
      await h.client.postStream('assistant/chat/stream');
      fail('expected a failure');
    } on AppException catch (e) {
      expect(e.failure, isA<NetworkFailure>());
    }
  });

  test('a transport can be given (the web uses fetch); it gets the full address and the web cookie flag', () async {
    StreamedHttpRequest? seen;
    final client = ApiClient(
      config: AppConfig(
        environment: AppEnvironment.test,
        appKind: AppKind.admin,
        apiBaseUrl: Uri.parse('http://localhost:4000'),
        clientType: ClientType.web,
      ),
      eventStreamTransport: (request) async {
        seen = request;
        return StreamedHttpResponse(
          statusCode: 200,
          contentType: 'text/event-stream',
          body: Stream<List<int>>.value(utf8.encode('event: done\ndata: {}\n\n')),
        );
      },
    )..attachTokenSource(FakeTokenSource());
    await (await client.postStream('assistant/chat/stream', body: <String, Object?>{'a': 1})).drain<void>();
    expect(seen!.url.toString(), 'http://localhost:4000/api/v1/assistant/chat/stream');
    expect(seen!.withCredentials, isTrue);
    expect(seen!.headers['X-Abra-Client'], 'web');
    expect(seen!.body, '{"a":1}');
  });
}
