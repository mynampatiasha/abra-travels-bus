import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';

import '../../app/providers.dart';
import 'location_sharing.dart';

/// The server's view of the trip. A failure is shown as a failure.
final driverTrackingProvider = FutureProvider.autoDispose
    .family<Map<String, dynamic>, String>((ref, tripId) async {
      final res = await ref.watch(driverApiClientProvider).get('/driver/trips/$tripId/tracking');
      return (res.data as Map).cast<String, dynamic>();
    });

/// What the driver sees during a trip: whether the location is really being
/// shared, and where the server thinks the bus is. Nothing here is a default.
class TrackingDriverWidget extends ConsumerStatefulWidget {
  const TrackingDriverWidget({required this.tripId, super.key});

  final String tripId;

  @override
  ConsumerState<TrackingDriverWidget> createState() => _TrackingDriverWidgetState();
}

class _TrackingDriverWidgetState extends ConsumerState<TrackingDriverWidget> {
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(const Duration(seconds: 15), (_) {
      ref.invalidate(driverTrackingProvider(widget.tripId));
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final sharing = ref.watch(locationSharingProvider);
    final mine = sharing.tripId == widget.tripId;
    final server = ref.watch(driverTrackingProvider(widget.tripId));
    final data = server.value;
    final theme = Theme.of(context);

    final phase = mine ? sharing.phase : SharingPhase.off;
    final sentAt = sharing.lastSentAt;
    final fresh = sentAt != null && DateTime.now().difference(sentAt) < const Duration(minutes: 1);

    final (String title, IconData icon, Color color) = switch (phase) {
      SharingPhase.off => ('Location sharing is off', Icons.location_disabled, theme.colorScheme.outline),
      SharingPhase.starting => ('Starting location sharing', Icons.location_searching, Colors.orange),
      SharingPhase.locationOff => ('Phone location is turned off', Icons.location_off, Colors.red),
      SharingPhase.permissionDenied => ('Location permission is needed', Icons.location_off, Colors.red),
      SharingPhase.permissionBlocked => ('Location is blocked for this app', Icons.location_off, Colors.red),
      SharingPhase.failed => ('Location sharing stopped', Icons.error_outline, Colors.red),
      SharingPhase.on when sharing.sendFailed => ('Could not send to the server', Icons.cloud_off, Colors.orange),
      SharingPhase.on when sharing.weakGps => ('Weak GPS signal', Icons.gps_not_fixed, Colors.orange),
      SharingPhase.on when fresh => ('Sharing your location', Icons.gps_fixed, Colors.green),
      SharingPhase.on => ('Waiting for GPS', Icons.location_searching, Colors.orange),
    };

    final progress = (data?['progressPercent'] as num?)?.toDouble();
    final nextStop = data?['nextStopName'] as String?;
    final eta = (data?['etaMinutes'] as num?)?.toInt();
    final delay = (data?['delayMinutes'] as num?)?.toInt() ?? 0;

    Future<void> Function()? action;
    var actionLabel = 'Try again';
    if (phase == SharingPhase.locationOff) {
      action = () async => Geolocator.openLocationSettings();
      actionLabel = 'Open location settings';
    } else if (phase == SharingPhase.permissionBlocked) {
      action = () async => Geolocator.openAppSettings();
      actionLabel = 'Open app settings';
    } else if (phase == SharingPhase.permissionDenied || phase == SharingPhase.failed) {
      action = () => ref.read(locationSharingProvider.notifier).start(widget.tripId);
    }

    return Card(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(icon, color: color),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(title, style: theme.textTheme.titleSmall?.copyWith(color: color)),
                ),
                if (mine && sharing.speedKmh != null) Text('${sharing.speedKmh} km/h'),
              ],
            ),
            if (mine && sharing.waiting > 1) ...[
              const SizedBox(height: 8),
              Text('${sharing.waiting} points waiting to be sent'),
            ],
            if (delay > 0) ...[
              const SizedBox(height: 8),
              Text('Delay reported: $delay min'),
            ],
            if (progress != null) ...[
              const SizedBox(height: 12),
              LinearProgressIndicator(value: (progress / 100).clamp(0.0, 1.0)),
              const SizedBox(height: 6),
              Text('About ${progress.round()}% of the route'),
            ],
            if (nextStop != null) Text('Next stop: $nextStop'),
            if (eta != null) Text('Scheduled arrival in about $eta min'),
            if (server.hasError) ...[
              const SizedBox(height: 8),
              Text('Could not load trip tracking.', style: TextStyle(color: theme.colorScheme.error)),
            ],
            if (action != null) ...[
              const SizedBox(height: 12),
              FilledButton(onPressed: () => unawaited(action!()), child: Text(actionLabel)),
            ],
          ],
        ),
      ),
    );
  }
}
