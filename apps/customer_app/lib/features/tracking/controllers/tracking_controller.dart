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

  @override
  Future<TrackingSnapshot> build() {
    // 1. Live Socket.IO subscription
    try {
      final notifications = ref.read(appDependenciesProvider).notifications;
      if (notifications != null) {
        final sub = notifications.liveEvents.listen((event) {
          final type = event['type'] as String? ?? '';
          if (type == 'tracking.location' || type == 'trip.status-changed') {
            refresh();
          }
        });
        ref.onDispose(sub.cancel);
      }
    } catch (_) {}

    // 2. Slow fallback timer when socket is down
    final timer = Timer.periodic(trackingPollEvery, (_) => refresh());
    ref.onDispose(timer.cancel);
    return ref.read(trackingRepositoryProvider).snapshot(bookingId);
  }

  /// Asks again. [retry] is the customer pressing "Retry" on a lost signal.
  Future<void> refresh({bool retry = false}) async {
    final previous = state.value;
    try {
      final next = await ref
          .read(trackingRepositoryProvider)
          .snapshot(bookingId, retry: retry);
      if (ref.mounted) state = AsyncData<TrackingSnapshot>(next);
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
