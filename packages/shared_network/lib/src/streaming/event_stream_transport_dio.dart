import 'package:dio/dio.dart';
import 'package:shared_core/shared_core.dart';

import '../failure_mapper.dart';
import 'event_stream_transport.dart';

/// [EventStreamTransport] over Dio (`ResponseType.stream`). Used on phones and desktops, and in
/// tests (it goes through the Dio adapter, so `FakeHttpAdapter` answers it).
EventStreamTransport dioEventStreamTransport(Dio dio) => (request) async {
  try {
    final response = await dio.request<ResponseBody>(
      request.path,
      data: request.body,
      options: Options(
        method: 'POST',
        headers: request.headers,
        responseType: ResponseType.stream,
        validateStatus: (_) => true,
        extra: <String, Object?>{if (request.withCredentials) 'withCredentials': true},
      ),
    );
    final body = response.data;
    return StreamedHttpResponse(
      statusCode: response.statusCode ?? 0,
      contentType: response.headers.value(Headers.contentTypeHeader),
      requestId: response.headers.value('x-request-id'),
      body: body == null ? const Stream<List<int>>.empty() : body.stream,
    );
  } on DioException catch (exception) {
    throw AppException(FailureMapper.fromDioException(exception));
  }
};
