import 'package:flutter_test/flutter_test.dart';
import 'package:shared_notifications/shared_notifications.dart';

void main() {
  group('NotificationDestination', () {
    test('parses route with query parameters and extracted ID', () {
      final item = NotificationItem(
        id: 'n1',
        type: 'operator.bank-changed',
        title: 'Bank account changed',
        body: 'Verify it',
        data: const {
          'route': '/operators/op_123?tab=payout',
          'operatorId': 'op_123',
        },
        read: false,
        createdAt: DateTime.now(),
      );

      final dest = NotificationDestination.fromItem(item);
      expect(dest.path, '/operators/op_123');
      expect(dest.queryParams['tab'], 'payout');
      expect(dest.recordId, 'op_123');
      expect(dest.fallbackPath, '/operators');
      expect(dest.fullRoute, '/operators/op_123?tab=payout');
    });

    test('parses open query parameter as recordId', () {
      final item = NotificationItem(
        id: 'n2',
        type: 'refund.created',
        title: 'Refund requested',
        body: 'Check refund',
        data: const {
          'route': '/refunds?open=ref_999',
          'refundId': 'ref_999',
        },
        read: false,
        createdAt: DateTime.now(),
      );

      final dest = NotificationDestination.fromItem(item);
      expect(dest.path, '/refunds');
      expect(dest.queryParams['open'], 'ref_999');
      expect(dest.recordId, 'ref_999');
      expect(dest.fallbackPath, '/refunds');
      expect(dest.fullRoute, '/refunds?open=ref_999');
    });

    test('infers bank changed destination from legacy notice without route', () {
      final item = NotificationItem(
        id: 'n3',
        type: 'operator.bank-changed',
        title: 'Bank account changed',
        body: 'Verify it',
        data: const {
          'operatorId': 'op_456',
        },
        read: false,
        createdAt: DateTime.now(),
      );

      final dest = NotificationDestination.fromItem(item);
      expect(dest.path, '/operators/op_456');
      expect(dest.queryParams['tab'], 'payout');
      expect(dest.recordId, 'op_456');
      expect(dest.fallbackPath, '/operators');
    });

    test('infers booking destination from legacy notice without route', () {
      final item = NotificationItem(
        id: 'n4',
        type: 'booking.created',
        title: 'New booking',
        body: 'PNR 123',
        data: const {
          'bookingId': 'bk_789',
        },
        read: false,
        createdAt: DateTime.now(),
      );

      final dest = NotificationDestination.fromItem(item);
      expect(dest.path, '/bookings');
      expect(dest.queryParams['open'], 'bk_789');
      expect(dest.recordId, 'bk_789');
    });

    test('falls back safely for completely empty notification', () {
      final item = NotificationItem(
        id: 'n5',
        type: 'general',
        title: 'Hello',
        body: 'Welcome',
        data: const {},
        read: false,
        createdAt: DateTime.now(),
      );

      final dest = NotificationDestination.fromItem(item);
      expect(dest.path, '/dashboard');
      expect(dest.fallbackPath, '/dashboard');
      expect(dest.recordId, isNull);
    });
  });
}
