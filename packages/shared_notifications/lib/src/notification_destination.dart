import 'package:flutter/foundation.dart';
import 'notification_item.dart';

/// The target screen and record identified by a notification.
@immutable
class NotificationDestination {
  const NotificationDestination({
    required this.path,
    this.queryParams = const <String, String>{},
    this.recordId,
    this.fallbackPath,
  });

  /// The route path (e.g. `/operators/123`, `/reviews/456`, `/bookings`).
  final String path;

  /// Query parameters attached to the destination (e.g. `tab=payout`, `open=xyz`).
  final Map<String, String> queryParams;

  /// The specific record identifier, if any was extracted.
  final String? recordId;

  /// The fallback list or parent screen if the record cannot be opened.
  final String? fallbackPath;

  /// The full route URI string, including query parameters.
  String get fullRoute {
    if (queryParams.isEmpty) return path;
    final uri = Uri(path: path, queryParameters: queryParams);
    return uri.toString();
  }

  /// Parses a [NotificationItem] into a [NotificationDestination].
  factory NotificationDestination.fromItem(NotificationItem item) {
    return NotificationDestination.fromData(
      route: item.route,
      data: item.data,
      type: item.type,
    );
  }

  /// Parses raw route, data map, and optional type into a [NotificationDestination].
  factory NotificationDestination.fromData({
    String? route,
    Map<String, String> data = const <String, String>{},
    String type = '',
  }) {
    // 1. If explicit route is provided in notification payload:
    if (route != null && route.trim().isNotEmpty) {
      final uri = Uri.tryParse(route.trim());
      if (uri != null) {
        final path = uri.path;
        final query = Map<String, String>.from(uri.queryParameters);
        final recordId = query['open'] ??
            _extractId(path) ??
            data['operatorId'] ??
            data['bookingId'] ??
            data['submissionId'] ??
            data['ticketId'] ??
            data['settlementId'] ??
            data['tripId'] ??
            data['sosId'] ??
            data['refundId'] ??
            data['reportId'] ??
            data['requestId'];

        return NotificationDestination(
          path: path,
          queryParams: query,
          recordId: recordId,
          fallbackPath: _fallbackFor(path),
        );
      }
    }

    // 2. Legacy / fallback inference from data and type:
    if (type.contains('bank-changed') || type.contains('bank_changed')) {
      final opId = data['operatorId'];
      if (opId != null && opId.isNotEmpty) {
        return NotificationDestination(
          path: '/operators/$opId',
          queryParams: const {'tab': 'payout'},
          recordId: opId,
          fallbackPath: '/operators',
        );
      }
      return const NotificationDestination(
        path: '/operators',
        fallbackPath: '/operators',
      );
    }

    if (data['submissionId'] != null && data['submissionId']!.isNotEmpty) {
      final subId = data['submissionId']!;
      return NotificationDestination(
        path: '/reviews/$subId',
        recordId: subId,
        fallbackPath: '/reviews',
      );
    }

    if (data['ticketId'] != null && data['ticketId']!.isNotEmpty) {
      final ticketId = data['ticketId']!;
      return NotificationDestination(
        path: '/tickets',
        queryParams: {'open': ticketId},
        recordId: ticketId,
        fallbackPath: '/tickets',
      );
    }

    if (data['bookingId'] != null && data['bookingId']!.isNotEmpty) {
      final bookingId = data['bookingId']!;
      return NotificationDestination(
        path: '/bookings',
        queryParams: {'open': bookingId},
        recordId: bookingId,
        fallbackPath: '/bookings',
      );
    }

    if (data['tripId'] != null && data['tripId']!.isNotEmpty) {
      final tripId = data['tripId']!;
      return NotificationDestination(
        path: '/trips/$tripId',
        recordId: tripId,
        fallbackPath: '/trips',
      );
    }

    if (data['settlementId'] != null && data['settlementId']!.isNotEmpty) {
      final settlementId = data['settlementId']!;
      return NotificationDestination(
        path: '/settlements/$settlementId',
        recordId: settlementId,
        fallbackPath: '/settlements',
      );
    }

    if (data['sosId'] != null && data['sosId']!.isNotEmpty) {
      final sosId = data['sosId']!;
      return NotificationDestination(
        path: '/sos',
        queryParams: {'open': sosId},
        recordId: sosId,
        fallbackPath: '/sos',
      );
    }

    if (data['refundId'] != null && data['refundId']!.isNotEmpty) {
      final refundId = data['refundId']!;
      return NotificationDestination(
        path: '/refunds',
        queryParams: {'open': refundId},
        recordId: refundId,
        fallbackPath: '/refunds',
      );
    }

    if (data['reportId'] != null && data['reportId']!.isNotEmpty) {
      final reportId = data['reportId']!;
      return NotificationDestination(
        path: '/driver-reports',
        queryParams: {'open': reportId},
        recordId: reportId,
        fallbackPath: '/driver-reports',
      );
    }

    if (type.contains('trip')) {
      return const NotificationDestination(
        path: '/trips',
        fallbackPath: '/trips',
      );
    }
    if (type.contains('booking')) {
      return const NotificationDestination(
        path: '/bookings',
        fallbackPath: '/bookings',
      );
    }
    if (type.contains('settlement')) {
      return const NotificationDestination(
        path: '/settlements',
        fallbackPath: '/settlements',
      );
    }
    if (type.contains('refund')) {
      return const NotificationDestination(
        path: '/refunds',
        fallbackPath: '/refunds',
      );
    }
    if (type.contains('ticket')) {
      return const NotificationDestination(
        path: '/tickets',
        fallbackPath: '/tickets',
      );
    }
    if (type.contains('sos')) {
      return const NotificationDestination(
        path: '/sos',
        fallbackPath: '/sos',
      );
    }
    if (type.contains('report')) {
      return const NotificationDestination(
        path: '/driver-reports',
        fallbackPath: '/driver-reports',
      );
    }

    return const NotificationDestination(
      path: '/dashboard',
      fallbackPath: '/dashboard',
    );
  }

  static String? _extractId(String path) {
    final segments = Uri.parse(path).pathSegments;
    if (segments.length >= 2) {
      return segments.last;
    }
    return null;
  }

  static String _fallbackFor(String path) {
    if (path.startsWith('/operators/')) return '/operators';
    if (path.startsWith('/reviews/')) return '/reviews';
    if (path.startsWith('/onboarding/')) return '/reviews';
    if (path.startsWith('/tickets/')) return '/tickets';
    if (path.startsWith('/trips/')) return '/trips';
    if (path.startsWith('/settlements/')) return '/settlements';
    if (path.startsWith('/buses/')) return '/buses';
    return path;
  }
}
