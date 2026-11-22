import 'package:dio/dio.dart';

import 'event_stream_transport.dart';
import 'event_stream_transport_dio.dart';

EventStreamTransport platformEventStreamTransport(Dio dio) => dioEventStreamTransport(dio);
