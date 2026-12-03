import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_models/shared_models.dart';

import 'auth_token_source.dart';
import 'failure_mapper.dart';
import 'streaming/event_stream_transport.dart';

/// Creates the value of the `X-Request-Id` header.
typedef RequestIdFactory = String Function();

/// The single HTTP entry point to the Abra Travels API (`/api/v1`).
///
/// - Sends JSON, parses the `{ success, data, meta }` envelope.
/// - Throws [AppException] with a typed [AppFailure] for every failure.
/// - Adds the access token to authenticated requests; when the server
///   answers `TOKEN_EXPIRED` or `PERMISSIONS_CHANGED` it refreshes the
///   session once and repeats the request.
/// - Sends a request id and the preferred language.
/// - Logs method, path, status and request id only — never headers, bodies
///   or query strings.
class ApiClient {
  ApiClient({
    required AppConfig config,
    Dio? dio,
    AppLogger logger = const SilentLogger(),
    String Function()? languageTag,
    RequestIdFactory? requestIdFactory,
    EventStreamTransport? eventStreamTransport,
  }) : _config = config,
       _logger = logger,
       _languageTag = languageTag,
       _requestIdFactory = requestIdFactory ?? _randomRequestId,
       _dio = dio ?? Dio(),
       _eventStreamTransport = eventStreamTransport {
    _dio.options
      ..baseUrl = config.apiV1Url.toString()
      ..connectTimeout = config.connectTimeout
      ..receiveTimeout = config.receiveTimeout
      ..sendTimeout = config.connectTimeout
      ..responseType = ResponseType.json
      ..contentType = Headers.jsonContentType
      // Every status is handled here, so failures are mapped in one place.
      ..validateStatus = (_) => true;
  }

  final AppConfig _config;
  final Dio _dio;
  final AppLogger _logger;
  final String Function()? _languageTag;
  final RequestIdFactory _requestIdFactory;
  AuthTokenSource? _tokenSource;
  final EventStreamTransport? _eventStreamTransport;

  static final Random _random = Random.secure();

  static String _randomRequestId() => List<String>.generate(
    16,
    (_) => _random.nextInt(256).toRadixString(16).padLeft(2, '0'),
  ).join();

  /// Connects the authentication layer. Called once by the session manager.
  void attachTokenSource(AuthTokenSource source) => _tokenSource = source;

  Future<ApiSuccess> get(
    String path, {
    Map<String, Object?>? query,
    bool authenticated = true,
  }) => _send('GET', path, query: query, authenticated: authenticated);

  Future<ApiSuccess> post(
    String path, {
    Object? body,
    bool authenticated = true,
    String? idempotencyKey,
  }) => _send(
    'POST',
    path,
    body: body,
    authenticated: authenticated,
    idempotencyKey: idempotencyKey,
  );

  Future<ApiSuccess> put(
    String path, {
    Object? body,
    bool authenticated = true,
    String? idempotencyKey,
  }) => _send(
    'PUT',
    path,
    body: body,
    authenticated: authenticated,
    idempotencyKey: idempotencyKey,
  );

  Future<ApiSuccess> patch(
    String path, {
    Object? body,
    bool authenticated = true,
  }) => _send('PATCH', path, body: body, authenticated: authenticated);

  Future<ApiSuccess> delete(
    String path, {
    Object? body,
    bool authenticated = true,
  }) => _send('DELETE', path, body: body, authenticated: authenticated);

  /// Uploads a form with files (`multipart/form-data`), for example a document.
  Future<ApiSuccess> postForm(String path, FormData form) => _send(
    'POST',
    path,
    body: form,
    authenticated: true,
    contentType: Headers.multipartFormDataContentType,
  );

  /// Posts [body] to an endpoint that answers with server-sent events
  /// (`text/event-stream`), for example `assistant/chat/stream`, and gives the
  /// body as it arrives. Authentication, language, request id and the web
  /// cookie are as for [post]; a refusal (an error status) throws the same
  /// [AppException] as [post] would, after one session refresh when the token
  /// merely expired. A success that is a normal JSON envelope instead of a
  /// stream (a server or proxy that does not stream) is handed on as one
  /// `done` event with the envelope's `data`, so the caller never has to ask
  /// twice.
  Future<Stream<List<int>>> postStream(String path, {Object? body}) =>
      _postStream(path, body, isRetryAfterRefresh: false);

  Future<Stream<List<int>>> _postStream(
    String path,
    Object? body, {
    required bool isRetryAfterRefresh,
  }) async {
    final tokenSource = _tokenSource;
    final accessToken = await tokenSource?.accessToken();
    if (accessToken == null) throw const AppException(SessionExpiredFailure());
    final relative = path.startsWith('/') ? path.substring(1) : path;
    final base = _dio.options.baseUrl.endsWith('/')
        ? _dio.options.baseUrl
        : '${_dio.options.baseUrl}/';
    final languageTag = _languageTag?.call();
    final requestId = _requestIdFactory();
    final web = _config.clientType == ClientType.web;
    final transport = _eventStreamTransport ?? defaultEventStreamTransport(_dio);
    final response = await transport(
      StreamedHttpRequest(
        url: Uri.parse(base).resolve(relative),
        path: relative,
        headers: <String, String>{
          'X-Request-Id': requestId,
          'Accept': 'text/event-stream',
          'Content-Type': Headers.jsonContentType,
          'Accept-Language': ?languageTag,
          'Authorization': 'Bearer $accessToken',
          if (web) 'X-Abra-Client': 'web',
          if (web) 'X-Abra-App': _config.appKind.name,
        },
        body: jsonEncode(body),
        withCredentials: web,
      ),
    );
    final status = response.statusCode;
    _logger.debug(
      'API POST (stream)',
      context: <String, Object?>{
        'path': path,
        'status': status,
        'requestId': response.requestId ?? requestId,
      },
    );
    final isEventStream =
        (response.contentType ?? '').toLowerCase().contains('text/event-stream');
    if (status >= 200 && status < 300 && isEventStream) return response.body;

    // Not a stream: read the whole answer (an error, or a server that does not stream)
    final bytes = <int>[];
    try {
      await for (final chunk in response.body) {
        bytes.addAll(chunk);
      }
    } on Object {
      throw const AppException(NetworkFailure());
    }
    Object? decoded;
    try {
      decoded = bytes.isEmpty ? null : jsonDecode(utf8.decode(bytes));
    } on FormatException {
      decoded = null;
    }
    if (status >= 200 && status < 300) {
      if (decoded is! Map) {
        throw AppException(ServerFailure(statusCode: status, requestId: response.requestId));
      }
      final data = decoded.containsKey('data') ? decoded['data'] : decoded;
      return Stream<List<int>>.value(utf8.encode('event: done\ndata: ${jsonEncode(data)}\n\n'));
    }
    final failure = FailureMapper.fromErrorResponse(
      status,
      decoded,
      requestIdHeader: response.requestId ?? requestId,
    );
    if (failure is ApiFailure && failure.isUnauthenticated && tokenSource != null) {
      if (failure.isAboutWhatWasTyped) throw AppException(failure);
      if (!isRetryAfterRefresh) {
        if (await tokenSource.refreshAccessToken()) {
          return _postStream(path, body, isRetryAfterRefresh: true);
        }
        throw const AppException(SessionExpiredFailure());
      }
      await tokenSource.onSessionRejected();
      throw const AppException(SessionExpiredFailure());
    }
    throw AppException(failure);
  }

  /// Downloads a file the signed-in person may see (a document). Refreshes the session once
  /// when the token merely expired, like every other call.
  Future<Uint8List> getBytes(String path) async =>
      (await _download(path, isRetryAfterRefresh: false)).bytes;

  /// Like [getBytes], with the reply's headers too (names in lower case), for a download that
  /// reports more than its bytes (for example how many rows it left out).
  Future<({Uint8List bytes, Map<String, String> headers})> getBytesWithHeaders(
    String path,
  ) => _download(path, isRetryAfterRefresh: false);

  Future<({Uint8List bytes, Map<String, String> headers})> _download(
    String path, {
    required bool isRetryAfterRefresh,
  }) async {
    final tokenSource = _tokenSource;
    final accessToken = await tokenSource?.accessToken();
    if (accessToken == null) throw const AppException(SessionExpiredFailure());
    final Response<List<int>> response;
    try {
      response = await _dio.request<List<int>>(
        path.startsWith('/') ? path.substring(1) : path,
        options: Options(
          method: 'GET',
          responseType: ResponseType.bytes,
          headers: <String, Object?>{
            'X-Request-Id': _requestIdFactory(),
            'Authorization': 'Bearer $accessToken',
            if (_config.clientType == ClientType.web) 'X-Abra-Client': 'web',
            if (_config.clientType == ClientType.web)
              'X-Abra-App': _config.appKind.name,
          },
          extra: <String, Object?>{
            if (_config.clientType == ClientType.web) 'withCredentials': true,
          },
        ),
      );
    } on DioException catch (exception) {
      throw AppException(FailureMapper.fromDioException(exception));
    }
    final status = response.statusCode ?? 0;
    final bytes = Uint8List.fromList(response.data ?? const <int>[]);
    if (status >= 200 && status < 300) {
      return (
        bytes: bytes,
        headers: <String, String>{
          for (final entry in response.headers.map.entries)
            entry.key.toLowerCase(): entry.value.join(','),
        },
      );
    }

    Object? errorBody;
    try {
      errorBody = jsonDecode(utf8.decode(bytes));
    } on FormatException {
      errorBody = null;
    }
    final failure = FailureMapper.fromErrorResponse(
      status,
      errorBody,
      requestIdHeader: response.headers.value('x-request-id') ?? '',
    );
    if (failure is ApiFailure &&
        failure.isUnauthenticated &&
        tokenSource != null) {
      if (failure.isAboutWhatWasTyped) throw AppException(failure);
      if (!isRetryAfterRefresh) {
        if (await tokenSource.refreshAccessToken()) {
          return _download(path, isRetryAfterRefresh: true);
        }
        throw const AppException(SessionExpiredFailure());
      }
      await tokenSource.onSessionRejected();
      throw const AppException(SessionExpiredFailure());
    }
    throw AppException(failure);
  }

  Future<ApiSuccess> _send(
    String method,
    String path, {
    Map<String, Object?>? query,
    Object? body,
    required bool authenticated,
    String? idempotencyKey,
    String? contentType,
    bool isRetryAfterRefresh = false,
  }) async {
    final tokenSource = _tokenSource;
    final accessToken = authenticated ? await tokenSource?.accessToken() : null;
    if (authenticated && accessToken == null) {
      throw const AppException(SessionExpiredFailure());
    }

    final requestId = _requestIdFactory();
    final languageTag = _languageTag?.call();
    final headers = <String, Object?>{
      'X-Request-Id': requestId,
      'Accept': Headers.jsonContentType,
      'Accept-Language': ?languageTag,
      if (accessToken != null) 'Authorization': 'Bearer $accessToken',
      'Idempotency-Key': ?idempotencyKey,
      // Required by the server whenever the refresh cookie is relied upon.
      if (_config.clientType == ClientType.web) 'X-Abra-Client': 'web',
      // Each app has its own refresh cookie, so signing into one app never
      // signs another app on the same host in or out.
      if (_config.clientType == ClientType.web)
        'X-Abra-App': _config.appKind.name,
    };

    final stopwatch = Stopwatch()..start();
    final Response<Object?> response;
    try {
      response = await _dio.request<Object?>(
        // Paths are relative to /api/v1/.
        path.startsWith('/') ? path.substring(1) : path,
        data: body,
        queryParameters: query == null
            ? null
            : <String, Object?>{
                for (final entry in query.entries)
                  if (entry.value != null) entry.key: entry.value,
              },
        options: Options(
          method: method,
          headers: headers,
          contentType: contentType,
          // Lets the browser send and store the HttpOnly refresh cookie.
          extra: <String, Object?>{
            if (_config.clientType == ClientType.web) 'withCredentials': true,
          },
        ),
      );
    } on DioException catch (exception) {
      final failure = FailureMapper.fromDioException(exception);
      _logger.warning(
        'API request failed',
        context: <String, Object?>{
          'method': method,
          'path': path,
          'requestId': requestId,
          'failure': failure.runtimeType.toString(),
        },
      );
      throw AppException(failure);
    }

    final status = response.statusCode ?? 0;
    final serverRequestId = response.headers.value('x-request-id') ?? requestId;
    _logger.debug(
      'API $method',
      context: <String, Object?>{
        'path': path,
        'status': status,
        'requestId': serverRequestId,
        'durationMs': stopwatch.elapsedMilliseconds,
      },
    );

    if (status >= 200 && status < 300) {
      final data = response.data;
      try {
        if (data is! Map) throw const ModelParseException('body is no object');
        return ApiSuccess.fromJson(asJsonMap(data));
      } on FormatException {
        throw AppException(
          ServerFailure(statusCode: status, requestId: serverRequestId),
        );
      }
    }

    final failure = FailureMapper.fromErrorResponse(
      status,
      response.data,
      requestIdHeader: serverRequestId,
    );
    if (failure is ApiFailure && authenticated && failure.isUnauthenticated) {
      return _recoverFromUnauthenticated(
        failure,
        isRetryAfterRefresh: isRetryAfterRefresh,
        retry: () => _send(
          method,
          path,
          query: query,
          body: body,
          authenticated: true,
          idempotencyKey: idempotencyKey,
          contentType: contentType,
          isRetryAfterRefresh: true,
        ),
      );
    }
    throw AppException(failure);
  }

  /// A 401 on an authenticated request: renew the sign-in once and retry. It is
  /// over only when the renewal is refused, or the new token is refused too.
  Future<ApiSuccess> _recoverFromUnauthenticated(
    ApiFailure failure, {
    required bool isRetryAfterRefresh,
    required Future<ApiSuccess> Function() retry,
  }) async {
    final tokenSource = _tokenSource;
    if (tokenSource == null) throw AppException(failure);
    // A wrong password or code typed while signed in says nothing about the session
    if (failure.isAboutWhatWasTyped) throw AppException(failure);

    if (!isRetryAfterRefresh) {
      // Throws when offline; the session is kept in that case.
      if (await tokenSource.refreshAccessToken()) return retry();
      throw const AppException(SessionExpiredFailure());
    }
    await tokenSource.onSessionRejected();
    throw const AppException(SessionExpiredFailure());
  }
}
