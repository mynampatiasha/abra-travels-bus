import 'dart:js_interop';

import 'package:dio/dio.dart';
import 'package:shared_core/shared_core.dart';
import 'package:web/web.dart' as web;

import 'event_stream_transport.dart';

/// [EventStreamTransport] over the browser's `fetch`: the body is read with its stream reader, so
/// each piece of the answer is handed on when it arrives.
EventStreamTransport platformEventStreamTransport(Dio dio) => (request) async {
  final headers = web.Headers();
  request.headers.forEach((name, value) => headers.set(name, value));
  final web.Response response;
  try {
    response = await web.window
        .fetch(
          request.url.toString().toJS,
          web.RequestInit(
            method: 'POST',
            headers: headers,
            body: request.body.toJS,
            credentials: request.withCredentials ? 'include' : 'same-origin',
          ),
        )
        .toDart;
  } catch (_) {
    // fetch rejects only when no answer came (offline, CORS, aborted)
    throw const AppException(NetworkFailure());
  }
  return StreamedHttpResponse(
    statusCode: response.status,
    contentType: response.headers.get('content-type'),
    requestId: response.headers.get('x-request-id'),
    body: readBody(response.body),
  );
};

/// The pieces of a fetch body as they arrive.
Stream<List<int>> readBody(web.ReadableStream? stream) async* {
  if (stream == null) return;
  final reader = stream.getReader() as web.ReadableStreamDefaultReader;
  try {
    while (true) {
      final chunk = await reader.read().toDart;
      if (chunk.done) break;
      final value = chunk.value;
      if (value != null && value.isA<JSUint8Array>()) yield (value as JSUint8Array).toDart;
    }
  } finally {
    reader.releaseLock();
  }
}
