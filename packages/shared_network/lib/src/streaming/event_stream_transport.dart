import 'package:dio/dio.dart';

import 'event_stream_transport_io.dart'
    if (dart.library.js_interop) 'event_stream_transport_web.dart'
    as platform;

/// One streamed POST: where it goes and what it sends.
final class StreamedHttpRequest {
  const StreamedHttpRequest({
    required this.url,
    required this.path,
    required this.headers,
    required this.body,
    required this.withCredentials,
  });

  /// The full address (the web transport needs it).
  final Uri url;

  /// The path below `/api/v1/` (the Dio transport resolves it against its base URL).
  final String path;
  final Map<String, String> headers;

  /// The JSON body, already encoded.
  final String body;

  /// Sends the browser's cookies (the web refresh cookie), like the other calls.
  final bool withCredentials;
}

/// The answer as it arrives: the status and headers at once, the body piece by piece.
final class StreamedHttpResponse {
  const StreamedHttpResponse({
    required this.statusCode,
    required this.body,
    this.contentType,
    this.requestId,
  });

  final int statusCode;
  final String? contentType;
  final String? requestId;
  final Stream<List<int>> body;
}

/// Sends a request and gives the answer as it arrives. Throws an `AppException` when no answer
/// came at all (offline, timeout).
typedef EventStreamTransport = Future<StreamedHttpResponse> Function(StreamedHttpRequest request);

/// The transport of this platform: Dio's streamed response on phones and desktops, the browser's
/// `fetch` with a readable body on the web (Dio's browser adapter only hands over the body once
/// it is complete, so the answer would not appear as it is written).
EventStreamTransport defaultEventStreamTransport(Dio dio) => platform.platformEventStreamTransport(dio);
