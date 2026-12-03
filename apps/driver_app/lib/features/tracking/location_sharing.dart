import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:geolocator_android/geolocator_android.dart';
import 'package:geolocator_apple/geolocator_apple.dart';
import 'package:shared_authentication/shared_authentication.dart';

import '../../app/providers.dart';
import 'notification_access.dart';

enum SharingPhase { off, starting, on, locationOff, permissionDenied, permissionBlocked, failed }

@immutable
class LocationSharingState {
  const LocationSharingState({
    this.phase = SharingPhase.off,
    this.tripId,
    this.lastFixAt,
    this.lastSentAt,
    this.speedKmh,
    this.waiting = 0,
    this.sendFailed = false,
    this.weakGps = false,
    this.latitude,
    this.longitude,
    this.notificationsBlocked = false,
  });

  final SharingPhase phase;
  final String? tripId;
  final DateTime? lastFixAt;
  final DateTime? lastSentAt;
  final int? speedKmh;

  /// Points kept on the phone, not yet accepted by the server.
  final int waiting;
  final bool sendFailed;
  final bool weakGps;

  /// The last good fix of this phone.
  final double? latitude;
  final double? longitude;

  /// Sharing works, but Android is hiding the app's notifications.
  final bool notificationsBlocked;

  LocationSharingState copyWith({
    SharingPhase? phase,
    DateTime? lastFixAt,
    DateTime? lastSentAt,
    int? speedKmh,
    int? waiting,
    bool? sendFailed,
    bool? weakGps,
    double? latitude,
    double? longitude,
    bool? notificationsBlocked,
  }) => LocationSharingState(
    phase: phase ?? this.phase,
    tripId: tripId,
    lastFixAt: lastFixAt ?? this.lastFixAt,
    lastSentAt: lastSentAt ?? this.lastSentAt,
    speedKmh: speedKmh ?? this.speedKmh,
    waiting: waiting ?? this.waiting,
    sendFailed: sendFailed ?? this.sendFailed,
    weakGps: weakGps ?? this.weakGps,
    latitude: latitude ?? this.latitude,
    longitude: longitude ?? this.longitude,
    notificationsBlocked: notificationsBlocked ?? this.notificationsBlocked,
  );
}

final locationSharingProvider =
    NotifierProvider<LocationSharingController, LocationSharingState>(
      LocationSharingController.new,
    );

/// Sends the phone's real position while a trip is running. It lives for the
/// whole app, not for one screen. Points that cannot be sent are kept on the
/// phone and sent, with the time they were taken, when the network returns.
class LocationSharingController extends Notifier<LocationSharingState> {
  static const _tripKey = 'abra.driver.gps.trip';
  static const _queueKey = 'abra.driver.gps.queue';
  static const _every = Duration(seconds: 8);
  static const _maxKept = 2000;
  static const _maxErrorMetres = 200.0;

  StreamSubscription<Position>? _positions;
  Timer? _heartbeat;
  final List<Map<String, Object?>> _queue = <Map<String, Object?>>[];
  DateTime? _lastKept;
  bool _sending = false;
  int _run = 0;

  /// The words of Android's "trip running" notice, in the driver's language.
  /// Set by the host, which knows the language.
  String noticeTitle = 'Trip in progress';
  String noticeText = 'Abra Driver is sharing the bus location.';

  @override
  LocationSharingState build() {
    ref.listen<AuthState>(driverAuthStateProvider, (_, next) {
      if (next is AuthSignedOut) unawaited(stop());
    });
    ref.onDispose(_release);
    return const LocationSharingState();
  }

  /// The trip that was being shared when the app last closed.
  String? get savedTripId {
    final id = ref.read(driverPreferencesProvider).getString(_tripKey);
    return id == null || id.isEmpty ? null : id;
  }

  Future<void> start(String tripId) async {
    final sameTrip = state.tripId == tripId;
    if (sameTrip && (state.phase == SharingPhase.starting || state.phase == SharingPhase.on)) {
      return;
    }
    _release();
    final run = _run;
    state = LocationSharingState(phase: SharingPhase.starting, tripId: tripId);
    try {
      if (!await Geolocator.isLocationServiceEnabled()) {
        if (run == _run) state = state.copyWith(phase: SharingPhase.locationOff);
        return;
      }
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (run != _run) return;
      if (permission == LocationPermission.deniedForever) {
        state = state.copyWith(phase: SharingPhase.permissionBlocked);
        return;
      }
      if (permission != LocationPermission.whileInUse && permission != LocationPermission.always) {
        state = state.copyWith(phase: SharingPhase.permissionDenied);
        return;
      }

      // Asked before sharing starts, so its notice can be seen. A "no" does
      // not stop sharing.
      final notificationsAllowed = await ref.read(notificationAccessProvider).request();
      if (run != _run) return;

      _restore(tripId);
      _positions = Geolocator.getPositionStream(locationSettings: _settings()).listen(
        _onPosition,
        onError: (Object _) {
          if (run != _run) return;
          _release();
          state = state.copyWith(phase: SharingPhase.failed);
        },
      );
      // A parked bus may produce no new fixes: ask for one so it is not shown as lost
      _heartbeat = Timer.periodic(const Duration(seconds: 20), (_) => unawaited(_beat()));
      state = state.copyWith(
        phase: SharingPhase.on,
        waiting: _queue.length,
        notificationsBlocked: !notificationsAllowed,
      );
      unawaited(_beat());
    } on Object {
      if (run == _run) state = state.copyWith(phase: SharingPhase.failed);
    }
  }

  /// The driver may have changed the answer in the phone's settings.
  Future<void> refreshNotificationAccess() async {
    if (state.phase != SharingPhase.on) return;
    final allowed = await ref.read(notificationAccessProvider).isAllowed();
    if (ref.mounted && state.phase == SharingPhase.on) {
      state = state.copyWith(notificationsBlocked: !allowed);
    }
  }

  /// Ends sharing. Points still waiting get one last attempt.
  Future<void> stop() async {
    if (state.tripId == null && savedTripId == null) return;
    await _flush();
    _release();
    _queue.clear();
    final store = ref.read(driverPreferencesProvider);
    await store.setString(_tripKey, '');
    await store.setString(_queueKey, '');
    if (ref.mounted) state = const LocationSharingState();
  }

  void _release() {
    _run++;
    unawaited(_positions?.cancel());
    _positions = null;
    _heartbeat?.cancel();
    _heartbeat = null;
  }

  LocationSettings _settings() {
    // The driver's words if they are loaded; English until then.
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
      return AndroidSettings(
        accuracy: LocationAccuracy.high,
        intervalDuration: _every,
        // No foreground service for now (see AndroidManifest.xml): without its permission
        // Android would close the app. The location is shared while the app is open.
        // foregroundNotificationConfig: ForegroundNotificationConfig(
        //   notificationTitle: noticeTitle,
        //   notificationText: noticeText,
        //   enableWakeLock: true,
        //   setOngoing: true,
        // ),
      );
    }
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.iOS) {
      return AppleSettings(
        accuracy: LocationAccuracy.high,
        activityType: ActivityType.automotiveNavigation,
        pauseLocationUpdatesAutomatically: false,
        allowBackgroundLocationUpdates: true,
        showBackgroundLocationIndicator: true,
      );
    }
    return const LocationSettings(accuracy: LocationAccuracy.high);
  }

  Future<void> _beat() async {
    final run = _run;
    final kept = _lastKept;
    if (kept == null || DateTime.now().difference(kept) >= const Duration(seconds: 30)) {
      try {
        final position = await Geolocator.getCurrentPosition(
          locationSettings: const LocationSettings(
            accuracy: LocationAccuracy.high,
            timeLimit: Duration(seconds: 15),
          ),
        );
        if (run == _run) _onPosition(position);
      } on Object {
        // No fix now: the server will show "signal lost" if this goes on
      }
    }
    if (run == _run) await _flush();
  }

  void _onPosition(Position position) {
    if (!ref.mounted || state.tripId == null) return;
    if (position.accuracy > _maxErrorMetres) {
      state = state.copyWith(weakGps: true);
      return;
    }
    final now = DateTime.now();
    final kept = _lastKept;
    if (kept != null && now.difference(kept) < _every - const Duration(seconds: 1)) return;
    _lastKept = now;

    final speed = position.speed.isFinite && position.speed > 0 ? position.speed * 3.6 : 0.0;
    final heading = position.heading.isFinite ? position.heading.clamp(0.0, 360.0) : 0.0;
    _queue.add(<String, Object?>{
      'latitude': position.latitude,
      'longitude': position.longitude,
      'speed': double.parse(speed.toStringAsFixed(1)),
      'heading': double.parse(heading.toStringAsFixed(1)),
      'recordedAt': position.timestamp.toUtc().toIso8601String(),
    });
    if (_queue.length > _maxKept) _queue.removeRange(0, _queue.length - _maxKept);
    state = state.copyWith(
      lastFixAt: now,
      speedKmh: speed.round(),
      waiting: _queue.length,
      weakGps: false,
      latitude: position.latitude,
      longitude: position.longitude,
    );
    unawaited(_save());
    unawaited(_flush());
  }

  Future<void> _flush() async {
    final tripId = state.tripId;
    if (_sending || tripId == null || _queue.isEmpty) return;
    _sending = true;
    var finished = false;
    try {
      final batch = _queue.take(100).toList();
      final res = await ref.read(driverApiClientProvider).post(
        '/driver/trips/$tripId/locations',
        body: <String, Object?>{'points': batch},
      );
      if (!ref.mounted || state.tripId != tripId) return;
      _queue.removeWhere(batch.contains);
      final data = res.data;
      finished = data is Map && data['tripActive'] == false;
      if (finished) _queue.clear();
      state = state.copyWith(
        waiting: _queue.length,
        sendFailed: false,
        lastSentAt: finished ? null : DateTime.now(),
      );
      await _save();
    } on Object {
      if (ref.mounted && state.tripId == tripId) {
        state = state.copyWith(sendFailed: true, waiting: _queue.length);
      }
    } finally {
      _sending = false;
    }
    if (finished) await stop();
  }

  void _restore(String tripId) {
    final store = ref.read(driverPreferencesProvider);
    final sameTrip = savedTripId == tripId;
    final saved = sameTrip ? store.getString(_queueKey) : null;
    _queue.clear();
    _lastKept = null;
    if (saved != null && saved.isNotEmpty) {
      try {
        _queue.addAll(
          (jsonDecode(saved) as List<dynamic>).map((p) => Map<String, Object?>.from(p as Map)),
        );
      } on Object {
        _queue.clear();
      }
    }
    unawaited(store.setString(_tripKey, tripId));
  }

  Future<void> _save() => ref.read(driverPreferencesProvider).setString(_queueKey, jsonEncode(_queue));
}
