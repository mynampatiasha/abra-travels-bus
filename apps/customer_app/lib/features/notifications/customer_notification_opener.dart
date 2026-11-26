import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_notifications/shared_notifications.dart';

import '../../app/providers.dart';
import '../../routing/app_routes.dart';
import '../authentication/gate/sign_in_intent.dart';
import '../my_trips/repositories/trips_repository.dart';

/// Single unified helper for opening notifications across the customer app.
/// Used by the notification bell, the notification list screen, live toasts,
/// and tapped push notifications.
abstract final class CustomerNotificationOpener {
  /// Opens a [NotificationItem], marking it read and navigating to its destination.
  static Future<void> open(
    BuildContext context,
    NotificationItem item,
  ) async {
    final container = ProviderScope.containerOf(context, listen: false);
    final center = container.read(appDependenciesProvider).notifications;
    if (center != null) {
      unawaited(center.markRead(item));
    }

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

    // Disallow staff / admin / operator paths in customer app
    if (targetPath.startsWith('/operators') ||
        targetPath.startsWith('/onboarding') ||
        targetPath.startsWith('/reviews') ||
        targetPath.startsWith('/settlements') ||
        targetPath.startsWith('/driver-reports') ||
        targetPath.startsWith('/staff')) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.text(AbraStrings.stateNoPermission)),
        ),
      );
      return;
    }

    // Map destination path for customer app
    if (targetPath.startsWith('/bookings/') || targetPath.startsWith('/booking/')) {
      final bookingId = item?.data['bookingId'] ?? dest.recordId;
      if (bookingId != null && bookingId.isNotEmpty) {
        targetPath = AppRoutes.myTrip(bookingId);
      } else {
        targetPath = AppRoutes.myTrips;
      }
    } else if (targetPath == '/bookings') {
      final bookingId = item?.data['bookingId'] ?? dest.queryParams['open'] ?? dest.recordId;
      if (bookingId != null && bookingId.isNotEmpty) {
        targetPath = AppRoutes.myTrip(bookingId);
      } else {
        targetPath = AppRoutes.myTrips;
      }
    } else if (targetPath.startsWith('/refunds') || targetPath.startsWith('/refund/')) {
      final bookingId = item?.data['bookingId'] ?? dest.queryParams['open'] ?? dest.recordId;
      if (bookingId != null && bookingId.isNotEmpty) {
        targetPath = AppRoutes.myTripRefund(bookingId);
      } else {
        targetPath = AppRoutes.myTrips;
      }
    } else if (targetPath.startsWith('/trips/') || targetPath.startsWith('/trip/')) {
      final tripId = dest.recordId ?? item?.data['tripId'];
      if (tripId != null && tripId.isNotEmpty) {
        targetPath = AppRoutes.trip(tripId);
      } else {
        targetPath = AppRoutes.myTrips;
      }
    } else if (targetPath == '/trips') {
      targetPath = AppRoutes.myTrips;
    } else if (targetPath == '/offers') {
      targetPath = AppRoutes.offers;
    } else if (targetPath == '/dashboard') {
      targetPath = AppRoutes.home;
    }

    // Check if booking exists
    if (targetPath.startsWith('/my-trips/')) {
      final segments = Uri.parse(targetPath).pathSegments;
      if (segments.length >= 2) {
        final bookingId = segments[1];
        try {
          final tripsRepo = container.read(tripsRepositoryProvider);
          final bk = await tripsRepo.booking(bookingId);
          if (bk.id != bookingId) {
            throw Exception('NotFound');
          }
        } catch (_) {
          if (!context.mounted) return;
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(l10n.text(AbraStrings.stateNoLongerAvailable)),
            ),
          );
          return;
        }
      }
    }

    if (!context.mounted) return;

    if (!SignInIntent.isInAppLocation(targetPath)) {
      targetPath = AppRoutes.myTrips;
    }

    context.push(targetPath);
  }
}
