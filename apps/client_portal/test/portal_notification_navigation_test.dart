import 'package:client_portal/features/bookings/client_bookings_screen.dart';
import 'package:client_portal/features/crew/client_driver_reports_screen.dart';
import 'package:client_portal/features/earnings/client_earnings_screen.dart';
import 'package:client_portal/features/kyc/kyc_client_manage_screen.dart';
import 'package:client_portal/features/notifications/client_notification_opener.dart';
import 'package:client_portal/features/notifications/client_notification_screen.dart';
import 'package:client_portal/features/trips/trips_client_manage_screen.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_notifications/shared_notifications.dart';

import 'support/test_portal.dart';

void main() {
  group('Portal Notification Navigation', () {
    testWidgets('Tapping notification in bell opens bookings page', (tester) async {
      final backend = FakeBackend(Persona.owner);
      final itemJson = {
        'id': 'notif-bk-1',
        'type': 'client.booking-created',
        'title': 'New booking',
        'body': 'Booking for trip Mumbai - Pune',
        'data': {
          'bookingId': 'bk-123',
          'route': '/bookings?open=bk-123',
        },
        'read': false,
        'createdAt': DateTime.now().toIso8601String(),
      };

      backend.overrides['GET notifications/unread-count'] =
          (_) => FakeResponse.ok({'count': 1});
      backend.overrides['GET notifications'] =
          (_) => FakeResponse(200, {
                'success': true,
                'data': [itemJson],
                'meta': {'page': 1, 'pageSize': 20, 'total': 1},
              });
      backend.overrides['POST notifications/notif-bk-1/read'] =
          (_) => FakeResponse.ok({'id': 'notif-bk-1', 'read': true});

      final app = TestPortal.signedIn(backend);
      await app.pump(tester);

      final bellFinder = find.byType(NotificationBell);
      expect(bellFinder, findsOneWidget);
      await tester.tap(bellFinder);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 200));

      final itemFinder = find.text('New booking');
      expect(itemFinder, findsOneWidget);

      await tester.tap(itemFinder);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.byType(ClientBookingsScreen), findsOneWidget);
    });

    testWidgets('Tapping notification on notifications screen opens KYC screen', (tester) async {
      final backend = FakeBackend(Persona.owner);
      final itemJson = {
        'id': 'notif-kyc-1',
        'type': 'onboarding.approved',
        'title': 'KYC approved',
        'body': 'Your documents were verified successfully.',
        'data': {
          'submissionId': 'sub-123',
          'route': '/kyc',
        },
        'read': false,
        'createdAt': DateTime.now().toIso8601String(),
      };

      backend.overrides['GET notifications/unread-count'] =
          (_) => FakeResponse.ok({'count': 1});
      backend.overrides['GET notifications'] =
          (_) => FakeResponse(200, {
                'success': true,
                'data': [itemJson],
                'meta': {'page': 1, 'pageSize': 20, 'total': 1},
              });
      backend.overrides['POST notifications/notif-kyc-1/read'] =
          (_) => FakeResponse.ok({'id': 'notif-kyc-1', 'read': true});

      final app = TestPortal.signedIn(backend);
      await app.pump(tester);

      await open(tester, '/notifications');
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 200));

      expect(find.byType(ClientNotificationScreen), findsOneWidget);

      final notifCard = find.text('KYC approved');
      expect(notifCard, findsOneWidget);
      await tester.tap(notifCard);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.byType(ClientKycVerificationScreen), findsOneWidget);
    });

    testWidgets('Push notification tap routes through ClientNotificationOpener', (tester) async {
      final backend = FakeBackend(Persona.owner);
      final app = TestPortal.signedIn(backend);
      await app.pump(tester);

      final element = tester.element(find.byType(NotificationBell));
      await ClientNotificationOpener.openRoute(
        element,
        '/bookings?open=bk-push-1',
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.byType(ClientBookingsScreen), findsOneWidget);
    });

    testWidgets('User without permission sees localized stateNoPermission snackbar', (tester) async {
      const restrictedPersona = Persona(
        name: 'Restricted Staff',
        userType: 'OPERATOR_STAFF',
        roleKey: 'OPERATOR_CREW',
        operatorId: operatorAId,
        permissions: {'trips.read'},
      );

      final backend = FakeBackend(restrictedPersona);
      final item = NotificationItem(
        id: 'notif-secret-reports',
        type: 'driver.report',
        title: 'Safety report filed',
        body: 'Confidential driver report',
        data: const {
          'route': '/driver-reports',
        },
        read: false,
        createdAt: DateTime.now(),
      );

      final app = TestPortal.signedIn(backend);
      await app.pump(tester);

      final context = tester.element(find.byType(NotificationBell));
      await ClientNotificationOpener.open(
        context,
        item,
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      expect(find.text('No permission to open this'), findsOneWidget);
      expect(find.byType(ClientDriverReportsScreen), findsNothing);
    });

    testWidgets('Deleted record shows stateNoLongerAvailable snackbar', (tester) async {
      final backend = FakeBackend(Persona.owner);
      backend.overrides['GET client/bookings/missing-bk-123'] =
          (_) => FakeResponse.error(404, 'RESOURCE_NOT_FOUND');

      final app = TestPortal.signedIn(backend);
      await app.pump(tester);

      final context = tester.element(find.byType(NotificationBell));
      await ClientNotificationOpener.openRoute(
        context,
        '/bookings?open=missing-bk-123',
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 200));

      expect(find.text('No longer available'), findsOneWidget);
    });

    testWidgets('Legacy notice without destination opens closest list page', (tester) async {
      final backend = FakeBackend(Persona.owner);
      final item = NotificationItem(
        id: 'legacy-trip-1',
        type: 'trip.delayed',
        title: 'Trip delayed',
        body: 'A trip was delayed',
        data: const {},
        read: false,
        createdAt: DateTime.now(),
      );

      final app = TestPortal.signedIn(backend);
      await app.pump(tester);

      final context = tester.element(find.byType(NotificationBell));
      await ClientNotificationOpener.open(
        context,
        item,
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.byType(ClientTripsScreen), findsOneWidget);
    });
  });
}
