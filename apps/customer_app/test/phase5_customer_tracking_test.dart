import 'package:customer_app/routing/customer_router.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_app.dart';

void main() {
  testWidgets('Women safety route displays emergency helplines', (WidgetTester tester) async {
    final app = TestApp();
    await app.pump(tester, size: const Size(400, 2000));
    await app.signIn(tester);

    final router = ProviderScope.containerOf(
      tester.element(find.byType(MaterialApp)),
    ).read(customerRouterProvider);

    router.go('/my-trips/test-booking-1/safety');
    await tester.pumpAndSettle();

    expect(find.text('112'), findsWidgets);
    expect(find.text('1091'), findsWidgets);
    expect(find.text('108'), findsWidgets);
  });

  testWidgets('TripSharingScreen displays active share details and Stop sharing button', (WidgetTester tester) async {
    final app = TestApp(handler: (req) async {
      final path = req.path.replaceFirst(RegExp(r'^/'), '');
      if (path == 'me') return currentUserResponse;
      if (path == 'customer/trip-shares') {
        return FakeResponse.ok(<Object?>[
          <String, Object?>{
            'bookingId': 'test-booking-1',
            'token': 'SHARE-ABC-123',
            'shareUrl': 'abratravels.com/share/SHARE-ABC-123',
            'sharedWithName': 'Meera Rao',
            'isRevoked': false,
            'expiresAt': '2026-11-06T12:00:00.000Z',
          },
        ]);
      }
      if (path == 'customer/emergency-contacts') {
        return FakeResponse.ok(<Object?>[]);
      }
      return currentUserResponse;
    });

    await app.pump(tester, size: const Size(400, 2000));
    await app.signIn(tester);

    final router = ProviderScope.containerOf(
      tester.element(find.byType(MaterialApp)),
    ).read(customerRouterProvider);

    router.go('/my-trips/test-booking-1/share');
    await tester.pumpAndSettle();

    expect(find.text('Trip sharing'), findsWidgets);
    expect(find.text('Stop sharing'), findsOneWidget);
    expect(find.textContaining('abratravels.com/share/SHARE-ABC-123'), findsWidgets);
  });

  testWidgets('TripSharingScreen inactive state displays Share live trip button', (WidgetTester tester) async {
    final app = TestApp(handler: (req) async {
      final path = req.path.replaceFirst(RegExp(r'^/'), '');
      if (path == 'me') return currentUserResponse;
      if (path == 'customer/trip-shares') {
        return FakeResponse.ok(<Object?>[]);
      }
      if (path == 'customer/emergency-contacts') {
        return FakeResponse.ok(<Object?>[]);
      }
      return currentUserResponse;
    });

    await app.pump(tester, size: const Size(400, 2000));
    await app.signIn(tester);

    final router = ProviderScope.containerOf(
      tester.element(find.byType(MaterialApp)),
    ).read(customerRouterProvider);

    router.go('/my-trips/test-booking-1/share');
    await tester.pumpAndSettle();

    expect(find.text('Trip sharing'), findsWidgets);
    expect(find.text('Share live trip'), findsOneWidget);
  });
}
