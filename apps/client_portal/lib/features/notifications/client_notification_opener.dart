import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_notifications/shared_notifications.dart';

import '../../app/providers.dart';
import '../../routing/portal_routes.dart';

/// Single unified helper for opening notifications across the operator client portal.
/// Used by the notification bell, the notification list screen, live toasts,
/// and tapped push notifications.
abstract final class ClientNotificationOpener {
  /// Opens a [NotificationItem], marking it read and navigating to its destination.
  static Future<void> open(
    BuildContext context,
    NotificationItem item,
  ) async {
    final container = ProviderScope.containerOf(context, listen: false);
    unawaited(container.read(notificationCenterProvider).markRead(item));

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
    final access = container.read(accessProvider);
    final l10n = AbraLocalizations.of(context);

    // Map destination path for portal
    String targetPath = dest.path;

    if (targetPath.startsWith('/onboarding/')) {
      final subId = item?.data['submissionId'] ?? dest.recordId;
      if (item?.data['subjectType'] == 'BUS' && subId != null) {
        targetPath = '/onboarding/$subId';
      } else {
        targetPath = '/kyc';
      }
    } else if (targetPath == '/live') {
      targetPath = PortalRoutes.liveTracking;
    } else if (targetPath.startsWith('/trips')) {
      targetPath = PortalRoutes.trips;
    } else if (targetPath.startsWith('/settlements')) {
      targetPath = PortalRoutes.earnings;
    }

    // Check permissions
    final section = PortalRoutes.sectionOf(targetPath);
    final requiredPerm = PortalRoutes.requiredPermission[section];
    if (requiredPerm != null && !access.can(requiredPerm)) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.text(AbraStrings.stateNoPermission)),
        ),
      );
      return;
    }

    // Preserve query parameters (e.g. open=xxx)
    final finalRoute = dest.queryParams.isNotEmpty
        ? Uri(path: targetPath, queryParameters: dest.queryParams).toString()
        : targetPath;

    context.go(finalRoute);
  }
}
