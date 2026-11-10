import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../booking/repositories/booking_repository.dart';
import '../models/tracking_models.dart';
import '../repositories/tracking_repositories.dart';

/// Slow fallback timer when socket is disconnected.
const trackingPollEvery = Duration(seconds: 30);

/// The position of the bus of a booking. Reloads itself via live socket events
/// with [trackingPollEvery] as fallback; an answer that fails keeps the last
/// position instead of clearing the screen.
final trackingProvider = AsyncNotifierProvider.autoDispose
    .family<TrackingController, TrackingSnapshot, String>(
      TrackingController.new,
    );

class TrackingController extends AsyncNotifier<TrackingSnapshot> {
  TrackingController(this.bookingId);

  final String bookingId;
  StreamSubscription<dynamic>? _topicSub;
  StreamSubscription<dynamic>? _eventsSub;
  String? _subscribedTripId;

  @override
  Future<TrackingSnapshot> build() async {
    // 1. Slow fallback timer when socket is down
    final timer = Timer.periodic(trackingPollEvery, (_) => refresh());
    ref.onDispose(() {
      timer.cancel();
      _topicSub?.cancel();
      _eventsSub?.cancel();
    });

    // 2. Fetch initial snapshot
    final initial = await ref.read(trackingRepositoryProvider).snapshot(bookingId);

    // 3. Follow trip tracking topic and listen to live events
    if (initial.tripId != null && initial.tripId!.isNotEmpty) {
      _wireLiveTracking(initial.tripId!);
    }

    return initial;
  }

  void _wireLiveTracking(String tripId) {
    if (_subscribedTripId == tripId) return;
    _subscribedTripId = tripId;

    // Follow tracking topic
    try {
      final follower = ref.read(liveTopicFollowerProvider);
      if (follower != null) {
        _topicSub?.cancel();
        _topicSub = follower.follow('tracking:$tripId').listen((_) {});
      }
    } catch (_) {}

    // Listen to live channel events
    try {
      final notifications = ref.read(appDependenciesProvider).notifications;
      if (notifications != null) {
        _eventsSub?.cancel();
        _eventsSub = notifications.liveEvents.listen((event) {
          final type = event['type'] as String? ?? '';
          if (type == 'tracking.location') {
            final topic = event['topic'] as String? ?? '';
            final data = event['data'];
            final mapData = data is Map ? Map<String, dynamic>.from(data) : null;
            final eventTripId = mapData?['tripId']?.toString() ??
                (topic.startsWith('tracking:') ? topic.substring('tracking:'.length) : null);

            if (eventTripId == null || eventTripId == tripId) {
              if (mapData != null) {
                _applyLocationUpdate(mapData);
              } else {
                refresh();
              }
            }
          } else if (type == 'trip.status-changed') {
            refresh();
          }
        });
      }
    } catch (_) {}
  }

  void _applyLocationUpdate(Map<String, dynamic> data) {
    final current = state.value;
    if (current == null || !ref.mounted) return;

    final recAt = data['recordedAt'] != null
        ? DateTime.tryParse(data['recordedAt'].toString()) ?? DateTime.now()
        : DateTime.now();
    final eta = (data['etaMinutes'] as num?)?.toInt() ?? current.etaMinutes;
    final nextStop = data['nextStopName'] as String? ?? current.stopName;
    final isDelayed = data['state'] == 'DELAYED';
    final isArrived = data['state'] == 'ARRIVED';
    final progress = isArrived ? 1.0 : ((data['progress'] as num?)?.toDouble() ?? current.busProgress);
    final distanceKm = (data['distanceRemainingKm'] as num?)?.toDouble() ?? current.distanceKm;

    state = AsyncData<TrackingSnapshot>(
      current.copyWith(
        stopName: nextStop,
        etaMinutes: eta,
        lastPingAt: recAt,
        busProgress: progress,
        isDelayed: isDelayed,
        distanceKm: distanceKm,
      ),
    );
  }

  /// Asks again. [retry] is the customer pressing "Retry" on a lost signal.
  Future<void> refresh({bool retry = false}) async {
    final previous = state.value;
    try {
      final next = await ref
          .read(trackingRepositoryProvider)
          .snapshot(bookingId, retry: retry);
      if (ref.mounted) {
        state = AsyncData<TrackingSnapshot>(next);
        if (next.tripId != null && next.tripId!.isNotEmpty && _subscribedTripId != next.tripId) {
          _wireLiveTracking(next.tripId!);
        }
      }
    } on Object catch (error, stack) {
      if (!ref.mounted) return;
      // Keep what is on screen; only a first load can fail visibly.
      if (previous == null) state = AsyncError<TrackingSnapshot>(error, stack);
    }
  }
}

/// The current time once a second, for "last updated 12 s ago" and for the
/// moment a position becomes too old.
final secondTickProvider = StreamProvider.autoDispose<DateTime>((ref) {
  final clock = ref.read(bookingClockProvider);
  final controller = StreamController<DateTime>();
  controller.add(clock());
  final timer = Timer.periodic(
    const Duration(seconds: 1),
    (_) => controller.add(clock()),
  );
  ref.onDispose(() {
    timer.cancel();
    controller.close();
  });
  return controller.stream;
});
