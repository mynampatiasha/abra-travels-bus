import 'package:admin_app/bootstrap/admin_environment.dart';
import 'package:admin_app/features/catalogue/pages/operators_page.dart';
import 'package:admin_app/features/notifications/admin_notification_opener.dart';
import 'package:admin_app/features/notifications/admin_notification_screen.dart';
import 'package:admin_app/features/operators/operators_admin_manage_screen.dart';
import 'package:admin_app/features/reviews/review_detail_page.dart';
import 'package:admin_app/features/sales/admin_refunds_page.dart';
import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_notifications/shared_notifications.dart';
import 'package:shared_permissions/shared_permissions.dart';

import 'support/test_admin.dart';

void main() {
  group('Admin Notification Navigation', () {
    testWidgets('Tapping notification in bell opens operator payout tab', (tester) async {
      final backend = FakeBackend(Persona.superAdmin);
      backend.of('operators').add({
        'id': operatorAId,
        'companyName': 'Alpha Lines',
        'displayName': 'Alpha',
        'status': 'ACTIVE',
        'bankDetails': {
          'accountNumber': '1234567890',
          'ifsc': 'HDFC0001234',
          'verified': false,
        },
      });

      final itemJson = {
        'id': 'notif-bank-1',
        'type': 'operator.bank-changed',
        'title': 'Bank account changed',
        'body': 'Alpha Lines changed the payout bank account. Verify it.',
        'data': {
          'operatorId': operatorAId,
          'route': '/operators/$operatorAId?tab=payout',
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
      backend.overrides['POST notifications/notif-bank-1/read'] =
          (_) => FakeResponse.ok({'id': 'notif-bank-1', 'read': true});

      final app = TestAdmin.signedIn(backend);
      await app.pump(tester);

      // Open notification bell dropdown
      final bellFinder = find.byType(NotificationBell);
      expect(bellFinder, findsOneWidget);
      await tester.tap(bellFinder);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 200));

      // Find the notification item in the bell popup
      final itemFinder = find.text('Bank account changed');
      expect(itemFinder, findsOneWidget);

      // Tap the notification
      await tester.tap(itemFinder);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      await tester.pump(const Duration(milliseconds: 300));

      // Verify OperatorDetailPage is open
      expect(find.byType(OperatorDetailPage), findsOneWidget);
    });

    testWidgets('Tapping notification on notifications screen opens KYC review', (tester) async {
      final backend = FakeBackend(Persona.superAdmin);
      const subId = 'sub-999';
      backend.addSubmission();

      final itemJson = {
        'id': 'notif-kyc-1',
        'type': 'onboarding.submitted',
        'title': 'KYC submitted',
        'body': 'Beta Fleet submitted KYC documents for review.',
        'data': {
          'submissionId': subId,
          'route': '/onboarding/$subId',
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
      backend.overrides['GET onboarding/submissions/$subId'] =
          (_) => FakeResponse.ok(backend.of('submissions').first);

      final app = TestAdmin.signedIn(backend);
      await app.pump(tester);

      // Open /notifications directly
      await open(tester, '/notifications', settleDown: false);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 200));

      expect(find.byType(AdminNotificationScreen), findsOneWidget);

      // Tap notification card on notification screen
      final notifCard = find.text('KYC submitted');
      expect(notifCard, findsOneWidget);
      await tester.tap(notifCard);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      await tester.pump(const Duration(milliseconds: 300));

      // ReviewDetailPage should open
      expect(find.byType(ReviewDetailPage), findsOneWidget);
    });

    testWidgets('Push notification tap routes through AdminNotificationOpener', (tester) async {
      final backend = FakeBackend(Persona.superAdmin);
      backend.of('operators').add({
        'id': operatorAId,
        'companyName': 'Alpha Lines',
        'displayName': 'Alpha',
        'status': 'ACTIVE',
      });

      final app = TestAdmin.signedIn(backend);
      await app.pump(tester);

      // Directly trigger openRoute as push does
      final element = tester.element(find.byType(NotificationBell));
      await AdminNotificationOpener.openRoute(
        element,
        '/operators/$operatorAId?tab=payout',
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.byType(OperatorDetailPage), findsOneWidget);
    });

    testWidgets('User without permission sees localized stateNoPermission snackbar', (tester) async {
      // Persona with only bookingsRead permission (no operatorsRead)
      const restrictedPersona = Persona(
        name: 'Restricted Staff',
        userType: 'STAFF',
        roleKey: 'SALES_STAFF',
        permissions: {PermissionKeys.bookingsRead},
      );

      final backend = FakeBackend(restrictedPersona);
      final item = NotificationItem(
        id: 'notif-secret-1',
        type: 'operator.bank-changed',
        title: 'Bank account changed',
        body: 'Confidential update',
        data: const {
          'route': '/operators/$operatorAId?tab=payout',
          'operatorId': operatorAId,
        },
        read: false,
        createdAt: DateTime.now(),
      );

      final app = TestAdmin.signedIn(backend);
      await app.pump(tester);

      final context = tester.element(find.byType(NotificationBell));
      await AdminNotificationOpener.open(
        context,
        item,
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      // Should show SnackBar with "No permission to open this"
      expect(find.text('No permission to open this'), findsOneWidget);
      // OperatorDetailPage should NOT open
      expect(find.byType(OperatorDetailPage), findsNothing);
    });

    testWidgets('Deleted record shows stateNoLongerAvailable snackbar', (tester) async {
      final backend = FakeBackend(Persona.superAdmin);
      // Refund does NOT exist in backend
      backend.overrides['GET admin/refunds/missing-refund-123'] =
          (_) => FakeResponse.error(404, 'RESOURCE_NOT_FOUND');

      final app = TestAdmin.signedIn(backend);
      await app.pump(tester);

      final context = tester.element(find.byType(NotificationBell));
      await AdminNotificationOpener.openRoute(
        context,
        '/refunds?open=missing-refund-123',
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 200));

      // Should show SnackBar with "No longer available"
      expect(find.text('No longer available'), findsOneWidget);
    });

    testWidgets('Legacy notice without destination opens closest list page', (tester) async {
      final backend = FakeBackend(Persona.superAdmin);
      final item = NotificationItem(
        id: 'legacy-1',
        type: 'operator.bank-changed',
        title: 'Legacy bank changed',
        body: 'Bank account was updated long ago without route',
        data: const {}, // No route, no operatorId
        read: false,
        createdAt: DateTime.now(),
      );

      final app = TestAdmin.signedIn(backend);
      await app.pump(tester);

      final context = tester.element(find.byType(NotificationBell));
      await AdminNotificationOpener.open(
        context,
        item,
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      // Falls back to OperatorsPage
      expect(find.byType(OperatorsPage), findsOneWidget);
    });
  });
}
