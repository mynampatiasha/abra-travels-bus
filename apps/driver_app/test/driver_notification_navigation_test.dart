import 'dart:io';

import 'package:dio/dio.dart';
import 'package:driver_app/app/driver_app.dart';
import 'package:driver_app/app/providers.dart';
import 'package:driver_app/features/driver_core/driver_core_driver_screen.dart';
import 'package:driver_app/features/notifications/driver_notification_opener.dart';
import 'package:driver_app/features/notifications/notifications_driver_screen.dart';
import 'package:driver_app/routing/driver_router.dart';
import 'package:driver_app/routing/driver_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_notifications/shared_notifications.dart';

import 'support/signed_in_driver.dart';

const launchLanguages = ['en', 'hi', 'te', 'kn', 'ta', 'ml', 'mr', 'bn'];

Map<String, String> driverArb(String tag) =>
    parseArb(File('l10n/driver_$tag.arb').readAsStringSync());

Map<String, String> sharedArb(String tag) => parseArb(
  File('../../packages/shared_localization/l10n/app_$tag.arb').readAsStringSync(),
);

MergedTranslationSource filesOnDisk() => MergedTranslationSource([
  MemoryTranslationSource({for (final tag in launchLanguages) tag: driverArb(tag)}),
  MemoryTranslationSource({for (final tag in launchLanguages) tag: sharedArb(tag)}),
]);

class _SignedIn implements AuthTokenSource {
  @override
  Future<String?> accessToken() async => 'test-driver-token';
  @override
  Future<bool> refreshAccessToken() async => false;
  @override
  Future<void> onSessionRejected() async {}
}

Future<ProviderContainer> pumpDriverApp(
  WidgetTester tester, {
  required Future<FakeResponse> Function(RecordedRequest) handler,
}) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = const Size(800, 1600);
  addTearDown(tester.view.reset);

  final adapter = FakeHttpAdapter(handler);
  final client = ApiClient(
    config: AppConfig(
      environment: AppEnvironment.test,
      appKind: AppKind.driver,
      apiBaseUrl: Uri.parse('http://localhost:4000'),
      clientType: ClientType.mobile,
    ),
    dio: Dio()..httpClientAdapter = adapter,
    logger: DeveloperLogger(),
  )..attachTokenSource(_SignedIn());

  final container = ProviderContainer(
    overrides: [
      driverApiClientProvider.overrideWithValue(client),
      driverTranslationsProvider.overrideWithValue(filesOnDisk()),
      signedInDriverOverride,
    ],
  );
  addTearDown(container.dispose);
  container.read(driverLanguageProvider.notifier).set('en');

  await tester.pumpWidget(
    UncontrolledProviderScope(container: container, child: const DriverApp()),
  );
  await tester.pumpAndSettle();
  // The live center loads its list at sign-in; the test signs in by override, so load it here
  await tester.runAsync(
    () => container.read(driverNotificationCenterProvider).refresh(),
  );
  container.read(driverRouterProvider).go(DriverRoutes.alerts);
  await tester.pumpAndSettle();
  return container;
}

void main() {
  group('Driver Notification Navigation', () {
    testWidgets('Tapping notification on alerts screen opens trip page', (tester) async {
      final itemJson = {
        'id': 'notif-d-1',
        'type': 'trip.driver-assigned',
        'title': 'Trip assigned',
        'body': 'You have been assigned to trip T1 Mumbai - Pune',
        'data': {
          'tripId': 'trip-101',
          'route': '/trips/trip-101',
        },
        'read': false,
        'createdAt': DateTime.now().toIso8601String(),
      };

      await pumpDriverApp(
        tester,
        handler: (req) async {
          if (req.path.contains('notifications/unread-count') || req.path.endsWith('/read')) {
            return FakeResponse.ok({'count': 0});
          }
          if (req.path.contains('notifications')) {
            return FakeResponse.ok([itemJson]);
          }
          if (req.path.contains('trips')) {
            return FakeResponse.ok([
              {
                'id': 'trip-101',
                'status': 'SCHEDULED',
                'originName': 'Mumbai',
                'destinationName': 'Pune',
              }
            ]);
          }
          return FakeResponse.ok(null);
        },
      );

      final notifFinder = find.text('Trip assigned');
      expect(notifFinder, findsOneWidget);

      await tester.tap(notifFinder);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.byType(DriverTripScreen), findsOneWidget);
    });

    testWidgets('Push notification tap routes through DriverNotificationOpener', (tester) async {
      await pumpDriverApp(
        tester,
        handler: (req) async => FakeResponse.ok(null),
      );

      final context = tester.element(find.byType(NotificationsDriverScreen));
      await DriverNotificationOpener.openRoute(
        context,
        '/trips/trip-101',
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.byType(DriverTripScreen), findsOneWidget);
    });

    testWidgets('User without permission sees localized stateNoPermission snackbar', (tester) async {
      await pumpDriverApp(
        tester,
        handler: (req) async => FakeResponse.ok(null),
      );

      final context = tester.element(find.byType(NotificationsDriverScreen));
      await DriverNotificationOpener.openRoute(
        context,
        '/operators/op-123?tab=payout',
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      expect(find.text('No permission to open this'), findsOneWidget);
      expect(find.byType(DriverTripScreen), findsNothing);
    });

    testWidgets('Deleted record shows stateNoLongerAvailable snackbar', (tester) async {
      await pumpDriverApp(
        tester,
        handler: (req) async => FakeResponse.ok(null),
      );

      final context = tester.element(find.byType(NotificationsDriverScreen));
      await DriverNotificationOpener.openRoute(
        context,
        '/trips/missing-trip-999',
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 200));

      expect(find.text('No longer available'), findsOneWidget);
    });

    testWidgets('Legacy notice without destination opens closest list page', (tester) async {
      await pumpDriverApp(
        tester,
        handler: (req) async {
          if (req.path.endsWith('/read')) {
            return FakeResponse.ok({'count': 0});
          }
          return FakeResponse.ok(null);
        },
      );

      final context = tester.element(find.byType(NotificationsDriverScreen));
      final item = NotificationItem(
        id: 'legacy-driver-1',
        type: 'trip.delayed',
        title: 'Trip delay alert',
        body: 'Trip has a delay notice',
        data: const {},
        read: false,
        createdAt: DateTime.now(),
      );

      await DriverNotificationOpener.open(
        context,
        item,
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.byType(DriverTripScreen), findsOneWidget);
    });
  });
}
