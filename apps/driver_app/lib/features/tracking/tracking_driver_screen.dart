import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:shared_localization/shared_localization.dart';

import '../../app/providers.dart';
import '../../core/l10n/driver_strings.dart';
import 'driver_trip_map.dart';
import 'location_sharing.dart';

/// The server's view of the trip. A failure is shown as a failure.
final driverTrackingProvider = FutureProvider.autoDispose
    .family<Map<String, dynamic>, String>((ref, tripId) async {
      final res = await ref.watch(driverApiClientProvider).get('/driver/trips/$tripId/tracking');
      return (res.data as Map).cast<String, dynamic>();
    });

/// What the driver sees during a trip: whether the location is really being
/// shared, where the server thinks the bus is, and the map of the trip.
/// Nothing here is a default.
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
    final l10n = AbraLocalizations.of(context);

    final phase = mine ? sharing.phase : SharingPhase.off;
    final sentAt = sharing.lastSentAt;
    final fresh = sentAt != null && DateTime.now().difference(sentAt) < const Duration(minutes: 1);

    final (String title, IconData icon, Color color) = switch (phase) {
      SharingPhase.off => (l10n.text(DriverStrings.shareOff), Icons.location_disabled, theme.colorScheme.outline),
      SharingPhase.starting => (l10n.text(DriverStrings.shareStarting), Icons.location_searching, Colors.orange),
      SharingPhase.locationOff => (l10n.text(DriverStrings.sharePhoneOff), Icons.location_off, Colors.red),
      SharingPhase.permissionDenied => (l10n.text(DriverStrings.shareNeedsPermission), Icons.location_off, Colors.red),
      SharingPhase.permissionBlocked => (l10n.text(DriverStrings.shareBlocked), Icons.location_off, Colors.red),
      SharingPhase.failed => (l10n.text(DriverStrings.shareStopped), Icons.error_outline, Colors.red),
      SharingPhase.on when sharing.sendFailed => (l10n.text(DriverStrings.shareSendFailed), Icons.cloud_off, Colors.orange),
      SharingPhase.on when sharing.weakGps => (l10n.text(DriverStrings.shareWeakGps), Icons.gps_not_fixed, Colors.orange),
      SharingPhase.on when fresh => (l10n.text(DriverStrings.shareOn), Icons.gps_fixed, Colors.green),
      SharingPhase.on => (l10n.text(DriverStrings.shareWaitingGps), Icons.location_searching, Colors.orange),
    };

    final progress = (data?['progressPercent'] as num?)?.toDouble();
    final nextStop = data?['nextStopName'] as String?;
    final eta = (data?['etaMinutes'] as num?)?.toInt();
    final delay = (data?['delayMinutes'] as num?)?.toInt() ?? 0;

    Future<void> Function()? action;
    var actionLabel = l10n.text(DriverStrings.shareTryAgain);
    if (phase == SharingPhase.locationOff) {
      action = () async => Geolocator.openLocationSettings();
      actionLabel = l10n.text(DriverStrings.shareOpenLocation);
    } else if (phase == SharingPhase.permissionBlocked) {
      action = () async => Geolocator.openAppSettings();
      actionLabel = l10n.text(DriverStrings.shareOpenApp);
    } else if (phase == SharingPhase.permissionDenied || phase == SharingPhase.failed) {
      action = () => ref.read(locationSharingProvider.notifier).start(widget.tripId);
    }

    final mapData = DriverMapData.from(server: data, sharing: sharing, tripId: widget.tripId);

    final status = Card(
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
              Text(l10n.text(DriverStrings.sharePointsWaiting, {'count': sharing.waiting})),
            ],
            if (delay > 0) ...[
              const SizedBox(height: 8),
              Text(l10n.text(DriverStrings.shareDelay, {'minutes': delay})),
            ],
            if (progress != null) ...[
              const SizedBox(height: 12),
              LinearProgressIndicator(value: (progress / 100).clamp(0.0, 1.0)),
              const SizedBox(height: 6),
              Text(l10n.text(DriverStrings.shareProgress, {'percent': progress.round()})),
            ],
            if (data?['offRoute'] == true) ...[
              const SizedBox(height: 8),
              Text(
                l10n.text(DriverStrings.shareOffRoute),
                style: TextStyle(color: theme.colorScheme.error, fontWeight: FontWeight.w700),
              ),
            ],
            if (nextStop != null) Text(l10n.text(DriverStrings.shareNextStop, {'stop': nextStop})),
            if (eta != null)
              Text(
                eta > 0
                    ? l10n.text(DriverStrings.shareEta, {'minutes': eta})
                    : l10n.text(DriverStrings.shareEtaPassed),
              ),
            if (server.hasError) ...[
              const SizedBox(height: 8),
              Text(l10n.text(DriverStrings.shareLoadFailed), style: TextStyle(color: theme.colorScheme.error)),
            ],
            if (action != null) ...[
              const SizedBox(height: 12),
              FilledButton(onPressed: () => unawaited(action!()), child: Text(actionLabel)),
            ],
            if (phase == SharingPhase.on && sharing.notificationsBlocked) ...[
              const SizedBox(height: 12),
              Text(l10n.text(DriverStrings.shareNotificationsOff)),
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: TextButton.icon(
                  onPressed: () => unawaited(Geolocator.openAppSettings()),
                  icon: const Icon(Icons.notifications_off_outlined, size: 18),
                  label: Text(l10n.text(DriverStrings.shareTurnOnNotifications)),
                ),
              ),
            ],
          ],
        ),
      ),
    );

    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        status,
        if (driverMapSupported && !mapData.isEmpty)
          Card(
            clipBehavior: Clip.antiAlias,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
            child: LayoutBuilder(
              builder: (context, box) => DriverTripMap(
                data: mapData,
                mapHeight: (box.maxWidth * 0.75).clamp(220.0, 420.0),
                onRefresh: () => ref.invalidate(driverTrackingProvider(widget.tripId)),
                onFullScreen: () => unawaited(
                  Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => DriverMapScreen(tripId: widget.tripId),
                    ),
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }
}

/// The same map on the whole screen. The trip screen underneath keeps asking
/// the server, so this one stays up to date.
class DriverMapScreen extends ConsumerWidget {
  const DriverMapScreen({required this.tripId, super.key});

  final String tripId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final data = DriverMapData.from(
      server: ref.watch(driverTrackingProvider(tripId)).value,
      sharing: ref.watch(locationSharingProvider),
      tripId: tripId,
    );
    final l10n = AbraLocalizations.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(l10n.text(DriverStrings.mapTitle))),
      body: SafeArea(
        child: data.isEmpty
            ? Center(child: Text(l10n.text(DriverStrings.mapNoData)))
            : DriverTripMap(
                data: data,
                onRefresh: () => ref.invalidate(driverTrackingProvider(tripId)),
              ),
      ),
    );
  }
}
