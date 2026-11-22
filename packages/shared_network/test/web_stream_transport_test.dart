@TestOn('browser')
library;

import 'dart:convert';
import 'dart:js_interop';
import 'dart:js_interop_unsafe';

import 'package:dio/dio.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_network/src/streaming/event_stream_transport.dart';
import 'package:shared_network/src/streaming/event_stream_transport_web.dart';
import 'package:test/test.dart';

/// The browser transport of the assistant stream: `fetch` with the body read piece by piece.
/// window.fetch is replaced by a fake that answers with a real Response whose body is a
/// ReadableStream of several pieces.
void main() {
  late JSAny? realFetch;
  setUp(() => realFetch = globalContext.getProperty<JSAny?>('fetch'.toJS));
  tearDown(() => globalContext.setProperty('fetch'.toJS, realFetch));

  void fakeFetch(String script) {
    globalContext.setProperty('fetch'.toJS, globalContext.callMethod<JSAny>('eval'.toJS, script.toJS));
  }

  test('POSTs with the headers, the body and the cookie flag, and hands each piece on as it arrives', () async {
    fakeFetch('''
(url, init) => {
  window.__seen = { url: url, method: init.method, body: init.body, credentials: init.credentials,
                    accept: init.headers.get('Accept'), auth: init.headers.get('Authorization') };
  const enc = new TextEncoder();
  const pieces = ['event: delta\\ndata: {"text":"a"}\\n\\n', 'event: done\\ndata: {"reply":"a"}\\n\\n'];
  const body = new ReadableStream({
    start(controller) { pieces.forEach((p) => controller.enqueue(enc.encode(p))); controller.close(); }
  });
  return Promise.resolve(new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream', 'x-request-id': 'r1' } }));
}''');
    final transport = platformEventStreamTransport(Dio());
    final response = await transport(
      StreamedHttpRequest(
        url: Uri.parse('https://api.example.test/api/v1/assistant/chat/stream'),
        path: 'assistant/chat/stream',
        headers: const <String, String>{'Accept': 'text/event-stream', 'Authorization': 'Bearer t'},
        body: '{"q":1}',
        withCredentials: true,
      ),
    );
    expect(response.statusCode, 200);
    expect(response.contentType, 'text/event-stream');
    expect(response.requestId, 'r1');
    final pieces = await response.body.toList();
    expect(pieces, hasLength(2));
    expect(utf8.decode(pieces.expand((p) => p).toList()), contains('event: done'));
    final seen = globalContext.getProperty<JSObject>('__seen'.toJS);
    String field(String name) => seen.getProperty<JSString>(name.toJS).toDart;
    expect(field('url'), 'https://api.example.test/api/v1/assistant/chat/stream');
    expect(field('method'), 'POST');
    expect(field('body'), '{"q":1}');
    expect(field('credentials'), 'include');
    expect(field('accept'), 'text/event-stream');
    expect(field('auth'), 'Bearer t');
  });

  test('an error status is handed on with its body (the client maps it like any refusal)', () async {
    fakeFetch('''
() => Promise.resolve(new Response('{"success":false}', { status: 429, headers: { 'content-type': 'application/json' } }))''');
    final response = await platformEventStreamTransport(Dio())(
      StreamedHttpRequest(
        url: Uri.parse('https://api.example.test/x'),
        path: 'x',
        headers: const <String, String>{},
        body: '{}',
        withCredentials: false,
      ),
    );
    expect(response.statusCode, 429);
    expect(utf8.decode((await response.body.toList()).expand((p) => p).toList()), '{"success":false}');
  });

  test('no answer at all (offline): a network failure', () async {
    fakeFetch('() => Promise.reject(new TypeError("Failed to fetch"))');
    await expectLater(
      platformEventStreamTransport(Dio())(
        StreamedHttpRequest(
          url: Uri.parse('https://api.example.test/x'),
          path: 'x',
          headers: const <String, String>{},
          body: '{}',
          withCredentials: false,
        ),
      ),
      throwsA(isA<AppException>().having((e) => e.failure, 'failure', isA<NetworkFailure>())),
    );
  });
}
