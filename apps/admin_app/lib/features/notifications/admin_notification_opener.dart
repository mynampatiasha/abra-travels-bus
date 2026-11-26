import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_notifications/shared_notifications.dart';

import '../../app/providers.dart';
import '../../routing/admin_route_guard.dart';
import '../../routing/admin_routes.dart';

/// Single unified helper for opening notifications across the admin app.
/// Used by the notification bell, the notification list screen, live toasts,
/// and tapped push notifications.
abstract final class AdminNotificationOpener {
  /// Opens a [NotificationItem], marking it read and navigating to its destination.
  static Future<void> open(
    BuildContext context,
    NotificationItem item,
  ) async {
    final container = ProviderScope.containerOf(context, listen: false);
    unawaited(container.read(notificationCenterProvider).markRead(item));

    if (!context.mounted) return;

    final dest = NotificationDestination.fromItem(item);
    await _navigate(context, container, dest);
  }

  /// Opens a raw route (e.g. from a push notification).
  static Future<void> openRoute(
    BuildContext context,
    String route,
  ) async {
    final container = ProviderScope.containerOf(context, listen: false);
    final dest = NotificationDestination.fromData(route: route);
    await _navigate(context, container, dest);
  }

  static Future<void> _navigate(
    BuildContext context,
    ProviderContainer container,
    NotificationDestination dest,
  ) async {
    final access = container.read(accessProvider);
    final l10n = AbraLocalizations.of(context);

    // Map onboarding review route if needed
    String targetPath = dest.path;
    if (targetPath.startsWith('/onboarding/')) {
      final id = targetPath.substring('/onboarding/'.length);
      targetPath = AdminRoutes.reviewOf(id);
    }

    // Check permission
    final section = AdminRoutes.sectionOf(targetPath);
    if (!AdminRouteGuard.canOpen(access, section)) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.text(AbraStrings.stateNoPermission)),
        ),
      );
      return;
    }

    // Preserve query parameters (e.g. tab=payout, open=xxx)
    final finalRoute = dest.queryParams.isNotEmpty
        ? Uri(path: targetPath, queryParameters: dest.queryParams).toString()
        : targetPath;

    context.go(finalRoute);
  }
}
