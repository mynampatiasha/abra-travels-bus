import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';

import '../../core/l10n/driver_strings.dart';
import '../driver_core/driver_core_driver_screen.dart';
import 'location_sharing.dart';

const _sharingStatuses = <String>['BOARDING', 'DEPARTED', 'IN_TRANSIT', 'DELAYED'];

/// Sits around every signed-in screen and keeps location sharing matched to the
/// driver's trips: on while a trip is running, off when it has ended.
class LocationSharingHost extends ConsumerStatefulWidget {
  const LocationSharingHost({required this.child, super.key});

  final Widget child;

  @override
  ConsumerState<LocationSharingHost> createState() => _LocationSharingHostState();
}

class _LocationSharingHostState extends ConsumerState<LocationSharingHost>
    with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      // Resume at once after a restart, even before the trips can be loaded
      final controller = ref.read(locationSharingProvider.notifier);
      final saved = controller.savedTripId;
      if (saved != null) unawaited(controller.start(saved));
      _sync(ref.read(driverTripsProvider).value);
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState lifecycle) {
    // Back from the phone's settings or from another app: check again
    if (lifecycle == AppLifecycleState.resumed) {
      ref.invalidate(driverTripsProvider);
      unawaited(ref.read(locationSharingProvider.notifier).refreshNotificationAccess());
      _sync(ref.read(driverTripsProvider).value);
    }
  }

  void _sync(List<Map<String, dynamic>>? trips) {
    // An empty list may only mean "no network", so it never stops sharing
    if (trips == null || trips.isEmpty) return;
    final controller = ref.read(locationSharingProvider.notifier);
    final running = trips.where((t) => _sharingStatuses.contains(t['status']));
    if (running.isNotEmpty) {
      final id = running.first['id'] as String;
      final sharing = ref.read(locationSharingProvider);
      // After a "no", ask again only when the driver taps the button
      if (sharing.tripId == id && sharing.phase == SharingPhase.permissionDenied) return;
      unawaited(controller.start(id));
      return;
    }
    final shared = ref.read(locationSharingProvider).tripId;
    if (shared != null && trips.any((t) => t['id'] == shared)) {
      unawaited(controller.stop());
    }
  }

  @override
  Widget build(BuildContext context) {
    // Used by Android's notice from the next time sharing starts
    final l10n = AbraLocalizations.of(context);
    ref.read(locationSharingProvider.notifier)
      ..noticeTitle = l10n.text(DriverStrings.shareNoticeTitle)
      ..noticeText = l10n.text(DriverStrings.shareNoticeText);
    ref.listen(driverTripsProvider, (_, next) => _sync(next.value));
    return widget.child;
  }
}
