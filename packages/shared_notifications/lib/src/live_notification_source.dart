import 'dart:async';

import 'package:socket_io_client/socket_io_client.dart' as io;

import 'notification_item.dart';

/// The channel that tells an open app about a new notification at once.
abstract class LiveNotificationSource {
  /// New notifications as they arrive. Connects with the current access token
  /// and keeps reconnecting (with a fresh token) until [disconnect].
  Stream<NotificationItem> connect(Future<String?> Function() accessToken);

  Future<void> disconnect();
}

/// A live channel that can say when it is (re)established. Anything that arrived while it was
/// down was not delivered live, so the app fetches it from the server.
abstract interface class ReconnectingLiveSource {
  Stream<void> get connections;
}

/// A live channel that can say whether it is connected right now, and be
/// told to reconnect at once (the app woke up, or the network came back)
/// instead of waiting for its next retry.
abstract interface class LiveConnectionStatus {
  bool get isLive;

  void reconnectNow();
}

/// Something that can follow a topic of the live channel (`trip:<id>`): each message of the topic
/// arrives as its type (`seat.changed`). The follow survives reconnects and ends with the stream.
abstract interface class LiveTopicFollower {
  Stream<String> follow(String topic);
}

/// A live source that exposes raw live events from the server (e.g. 'sos.triggered', 'tracking.location').
abstract interface class LiveChannelSource {
  Stream<Map<String, dynamic>> get liveEvents;
}

/// A live channel that never emits and starts no timers. For tests.
class SilentLiveNotificationSource
    implements
        LiveNotificationSource,
        ReconnectingLiveSource,
        LiveConnectionStatus {
  const SilentLiveNotificationSource();

  @override
  Stream<NotificationItem> connect(Future<String?> Function() accessToken) =>
      const Stream<NotificationItem>.empty();

  @override
  Future<void> disconnect() async {}

  @override
  Stream<void> get connections => const Stream<void>.empty();

  @override
  bool get isLive => false;

  @override
  void reconnectNow() {}
}

/// Socket.IO to the API. It carries only notifications for the signed-in
/// person; the server accepts a connection only with a valid access token.
class SocketLiveNotificationSource
    implements
        LiveNotificationSource,
        ReconnectingLiveSource,
        LiveConnectionStatus,
        LiveTopicFollower,
        LiveChannelSource {
  SocketLiveNotificationSource(this._serverOrigin);

  final String _serverOrigin;
  io.Socket? _socket;
  StreamController<NotificationItem>? _controller;
  final StreamController<void> _connections =
      StreamController<void>.broadcast();
  final StreamController<(String, String)> _topicMessages =
      StreamController<(String, String)>.broadcast();
  final StreamController<Map<String, dynamic>> _liveEvents =
      StreamController<Map<String, dynamic>>.broadcast();
  final Map<String, int> _followers = <String, int>{};
  var _ready = false;
  Timer? _retry;
  var _attempt = 0;
  var _stopped = true;
  Future<String?> Function()? _accessToken;

  @override
  Stream<Map<String, dynamic>> get liveEvents => _liveEvents.stream;

  @override
  bool get isLive => _ready;

  @override
  void reconnectNow() {
    final accessToken = _accessToken;
    if (_stopped || _ready || accessToken == null) return;
    _retry?.cancel();
    _attempt = 0;
    unawaited(_open(accessToken));
  }

  @override
  Stream<NotificationItem> connect(Future<String?> Function() accessToken) {
    _stopped = false;
    _accessToken = accessToken;
    // Closed in disconnect()
    // ignore: close_sinks
    final controller = StreamController<NotificationItem>.broadcast();
    _controller = controller;
    unawaited(_open(accessToken));
    return controller.stream;
  }

  Future<void> _open(Future<String?> Function() accessToken) async {
    if (_stopped) return;
    final token = await accessToken();
    if (_stopped) return;
    if (token == null) {
      _scheduleRetry(accessToken);
      return;
    }
    _socket?.dispose();
    final socket = io.io(
      _serverOrigin,
      io.OptionBuilder()
          .setTransports(<String>['websocket'])
          .setAuth(<String, Object?>{'token': token})
          .disableAutoConnect()
          .disableReconnection()
          .build(),
    );
    _socket = socket;
    socket
      ..on('ready', (_) {
        _attempt = 0;
        _ready = true;
        // Topics followed before the connection was up, or before it dropped, are asked for again
        _followers.keys.forEach(_subscribe);
        _connections.add(null);
      })
      ..on('live', (Object? payload) {
        if (payload is Map) {
          final map = Map<String, dynamic>.from(payload);
          _liveEvents.add(map);
          if (payload['topic'] is String && payload['type'] is String) {
            _topicMessages.add(('${payload['topic']}', '${payload['type']}'));
          }
        }
      })
      ..on('notification', (Object? payload) {
        if (payload is Map) {
          _controller?.add(
            NotificationItem.fromJson(<String, Object?>{
              ...Map<String, Object?>.from(payload),
              'read': false,
            }),
          );
        }
      })
      // An expired token or a lost connection: try again with the current token
      ..on('unauthorized', (_) {
        _ready = false;
        _scheduleRetry(accessToken);
      })
      ..on('disconnect', (_) {
        _ready = false;
        _scheduleRetry(accessToken);
      })
      ..on('connect_error', (_) {
        _ready = false;
        _scheduleRetry(accessToken);
      })
      ..connect();
  }

  void _scheduleRetry(Future<String?> Function() accessToken) {
    if (_stopped || (_retry?.isActive ?? false)) return;
    _attempt += 1;
    final seconds = _attempt < 3 ? 2 * _attempt : (_attempt < 6 ? 10 : 30);
    _retry = Timer(
      Duration(seconds: seconds),
      () => unawaited(_open(accessToken)),
    );
  }

  @override
  Stream<void> get connections => _connections.stream;

  void _subscribe(String topic) {
    if (_ready) _socket?.emit('subscribe', <String, Object?>{'topic': topic});
  }

  @override
  Stream<String> follow(String topic) {
    // Closed in onCancel (the controller of a stream that is cancelled)
    // ignore: close_sinks
    late final StreamController<String> controller;
    StreamSubscription<(String, String)>? subscription;
    controller = StreamController<String>(
      onListen: () {
        _followers.update(topic, (count) => count + 1, ifAbsent: () => 1);
        _subscribe(topic);
        subscription = _topicMessages.stream
            .where((message) => message.$1 == topic)
            .listen((message) => controller.add(message.$2));
      },
      onCancel: () async {
        await subscription?.cancel();
        final left = (_followers[topic] ?? 1) - 1;
        if (left <= 0) {
          _followers.remove(topic);
          if (_ready) _socket?.emit('unsubscribe', <String, Object?>{'topic': topic});
        } else {
          _followers[topic] = left;
        }
      },
    );
    return controller.stream;
  }

  @override
  Future<void> disconnect() async {
    _stopped = true;
    _retry?.cancel();
    _ready = false;
    _socket?.dispose();
    _socket = null;
    await _controller?.close();
    _controller = null;
  }
}
