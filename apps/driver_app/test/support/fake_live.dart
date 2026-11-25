import 'dart:async';

import 'package:shared_notifications/shared_notifications.dart';

/// The live channel, driven by the test instead of a socket.
class FakeLive implements LiveNotificationSource, LiveConnectionStatus {
  // ignore: close_sinks
  final controller = StreamController<NotificationItem>.broadcast();
  var connected = 0;
  var up = true;

  @override
  Stream<NotificationItem> connect(Future<String?> Function() accessToken) {
    connected++;
    return controller.stream;
  }

  @override
  Future<void> disconnect() async => connected = 0;

  @override
  bool get isLive => up;

  @override
  void reconnectNow() {}
}
