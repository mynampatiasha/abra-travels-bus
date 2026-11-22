import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';

/// The pieces one by one, each after [gap] (a generator: it also ends under a test's fake clock,
/// where `asyncMap` with delayed futures never does).
Stream<String> _spaced(List<String> pieces, Duration gap) async* {
  for (final piece in pieces) {
    await Future<void>.delayed(gap);
    yield piece;
  }
}

/// A request as seen by [FakeHttpAdapter].
final class RecordedRequest {
  RecordedRequest(this.options, this.body);

  final RequestOptions options;

  /// Decoded JSON body, or null.
  final Object? body;

  String get method => options.method;

  /// Path below `/api/v1/`, for example `auth/login`.
  String get path => options.path;

  String? header(String name) => options.headers[name]?.toString();
}

/// What [FakeHttpAdapter] answers with.
final class FakeResponse {
  const FakeResponse(this.statusCode, this.body, {this.headers = const {}, this.chunks});

  /// Server-sent events (`text/event-stream`), each `(event, data)` pair one
  /// event; with [gap] every event arrives as its own piece after that pause,
  /// so a test can see an answer appear while it is written.
  factory FakeResponse.events(
    List<(String, Object?)> events, {
    int statusCode = 200,
    Duration? gap,
  }) {
    final pieces = <String>[
      for (final (event, data) in events) 'event: $event\ndata: ${jsonEncode(data)}\n\n',
    ];
    return FakeResponse(
      statusCode,
      pieces.join(),
      headers: const <String, String>{'content-type': 'text/event-stream; charset=utf-8'},
      chunks: gap == null ? null : _spaced(pieces, gap),
    );
  }

  /// A success envelope around [data].
  factory FakeResponse.ok(Object? data, {Map<String, Object?>? meta}) =>
      FakeResponse(200, <String, Object?>{
        'success': true,
        'data': data,
        'meta': <String, Object?>{'requestId': 'test-request', ...?meta},
      });

  /// An error envelope.
  factory FakeResponse.error(
    int statusCode,
    String code, {
    String message = 'error',
    Map<String, Object?>? details,
  }) => FakeResponse(statusCode, <String, Object?>{
    'success': false,
    'error': <String, Object?>{
      'code': code,
      'message': message,
      'requestId': 'test-request',
      'details': ?details,
    },
  });

  final int statusCode;
  final Object? body;
  final Map<String, String> headers;

  /// When set, the body is sent as these pieces (a streamed answer).
  final Stream<String>? chunks;
}

/// Test double for the HTTP layer: answers requests from a handler and
/// records them, so repositories and the API client can be tested without a
/// server. Lives in `lib/` so every package's tests can use it; it is never
/// used by application code.
final class FakeHttpAdapter implements HttpClientAdapter {
  FakeHttpAdapter(this.handler);

  /// Produces the response, or throws a [DioException] to simulate a
  /// transport failure.
  Future<FakeResponse> Function(RecordedRequest request) handler;

  final List<RecordedRequest> requests = <RecordedRequest>[];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    Object? body;
    if (requestStream != null) {
      final bytes = <int>[];
      await for (final chunk in requestStream) {
        bytes.addAll(chunk);
      }
      if (bytes.isNotEmpty) {
        final text = utf8.decode(bytes, allowMalformed: true);
        try {
          body = jsonDecode(text);
        } on FormatException {
          // A file upload (multipart) is not JSON: keep what was sent as text
          body = text;
        }
      }
    }
    final request = RecordedRequest(options, body);
    requests.add(request);

    final response = await handler(request);
    final payload = response.body;
    final chunks = response.chunks;
    if (chunks != null) {
      return ResponseBody(
        chunks.map((piece) => Uint8List.fromList(utf8.encode(piece))),
        response.statusCode,
        headers: <String, List<String>>{
          for (final entry in response.headers.entries) entry.key: <String>[entry.value],
        },
      );
    }
    return ResponseBody.fromString(
      payload is String ? payload : jsonEncode(payload),
      response.statusCode,
      headers: <String, List<String>>{
        Headers.contentTypeHeader: <String>[
          payload is String ? 'text/html' : Headers.jsonContentType,
        ],
        for (final entry in response.headers.entries)
          entry.key: <String>[entry.value],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}
