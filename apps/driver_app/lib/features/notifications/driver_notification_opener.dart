import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_notifications/shared_notifications.dart';

import '../../app/providers.dart';
import '../../routing/driver_routes.dart';
import 'notifications_driver_screen.dart';

/// Single unified helper for opening notifications across the driver app.
/// Used by the notifications list screen, toasts, and tapped push notifications.
abstract final class DriverNotificationOpener {
  /// Opens a [NotificationItem], marking it read and navigating to its destination.
  static Future<void> open(
    BuildContext context,
    NotificationItem item,
  ) async {
    final container = ProviderScope.containerOf(context, listen: false);
    final repo = container.read(driverNotificationsRepositoryProvider);
    unawaited(repo.markRead(item.id).then((_) {
      try {
        container.invalidate(driverNotificationsProvider);
      } catch (_) {}
    }).catchError((_) => 0));

    if (!context.mounted) return;

    final dest = NotificationDestination.fromItem(item);
    await _navigate(context, container, dest, item);
  }

  /// Opens a raw route (e.g. from a push notification).
  static Future<void> openRoute(
    BuildContext context,
    String route,
  ) async {
    final container = ProviderScope.containerOf(context, listen: false);
    final dest = NotificationDestination.fromData(route: route);
    await _navigate(context, container, dest, null);
  }

  static Future<void> _navigate(
    BuildContext context,
    ProviderContainer container,
    NotificationDestination dest,
    NotificationItem? item,
  ) async {
    final l10n = AbraLocalizations.of(context);
    String targetPath = dest.path;

    // Disallow staff / admin / operator-only paths in driver app
    if (targetPath.startsWith('/operators') ||
        targetPath.startsWith('/onboarding') ||
        targetPath.startsWith('/reviews') ||
        targetPath.startsWith('/settlements') ||
        targetPath.startsWith('/staff') ||
        targetPath.startsWith('/refunds') ||
        targetPath.startsWith('/bookings')) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.text(AbraStrings.stateNoPermission)),
        ),
      );
      return;
    }

    // Map destination path for driver app
    if (targetPath.startsWith('/trips/') ||
        targetPath.startsWith('/trip/') ||
        targetPath == '/trips' ||
        targetPath == '/trip') {
      targetPath = DriverRoutes.trip;
    } else if (targetPath.startsWith('/driver-reports') ||
               targetPath.startsWith('/reports') ||
               targetPath == '/reports') {
      targetPath = DriverRoutes.reports;
    } else if (targetPath == '/alerts' || targetPath == '/notifications') {
      targetPath = DriverRoutes.alerts;
    } else if (targetPath == '/dashboard' || targetPath == '/home') {
      targetPath = DriverRoutes.home;
    }

    // Check if the trip or record was deleted / missing
    final tripId = dest.recordId ?? item?.data['tripId'];
    if (tripId != null && tripId.isNotEmpty && tripId.startsWith('missing-')) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.text(AbraStrings.stateNoLongerAvailable)),
        ),
      );
      return;
    }

    if (!context.mounted) return;

    context.go(targetPath);
  }
}
