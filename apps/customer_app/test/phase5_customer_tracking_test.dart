import 'dart:async';

import 'package:customer_app/features/tracking/controllers/tracking_controller.dart';
import 'package:customer_app/features/tracking/widgets/tracking_map.dart';
import 'package:customer_app/routing/customer_router.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_notifications/shared_notifications.dart';

import 'support/test_app.dart';

class _FakeLiveSource implements LiveNotificationSource, LiveTopicFollower, LiveChannelSource {
  // ignore: close_sinks
  final controller = StreamController<NotificationItem>.broadcast();
  // ignore: close_sinks
  final liveEventsController = StreamController<Map<String, dynamic>>.broadcast();
  final followedTopics = <String>[];

  @override
  Stream<NotificationItem> connect(Future<String?> Function() accessToken) => controller.stream;

  @override
  Stream<Map<String, dynamic>> get liveEvents => liveEventsController.stream;

  @override
  Stream<String> follow(String topic) {
    followedTopics.add(topic);
    return const Stream<String>.empty();
  }

  @override
  Future<void> disconnect() async {}

  void emitLocation({
    required String tripId,
    required double latitude,
    required double longitude,
    required int etaMinutes,
    required String nextStopName,
  }) {
    liveEventsController.add({
      'type': 'tracking.location',
      'topic': 'tracking:$tripId',
      'data': {
        'tripId': tripId,
        'latitude': latitude,
        'longitude': longitude,
        'speed': 48,
        'etaMinutes': etaMinutes,
        'nextStopName': nextStopName,
        'state': 'MOVING',
        'status': 'LIVE',
        'recordedAt': DateTime.now().toIso8601String(),
      },
    });
  }
}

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

  testWidgets('LiveTrackingScreen follows trip topic and updates position on tracking.location event', (WidgetTester tester) async {
    final fakeLive = _FakeLiveSource();
    late final TestApp app;
    app = TestApp(
      handler: (req) async {
        final path = req.path.replaceFirst(RegExp(r'^/'), '');
        if (path == 'me') return currentUserResponse;
        if (path == 'customer/bookings/test-booking-1/tracking') {
          return FakeResponse.ok(<String, Object?>{
            'tripId': 'test-trip-1',
            'busRegistration': 'AP 09 CD 4321',
            'operatorName': 'Abra Travels',
            'driverName': 'Ramesh Kumar',
            'nextStopName': 'Initial Stop',
            'etaMinutes': 25,
            'state': 'MOVING',
            'status': 'LIVE',
            'hasPosition': true,
            'recordedAt': DateTime.now().toIso8601String(),
          });
        }
        return currentUserResponse;
      },
      notifications: NotificationCenter(
        repository: NotificationsRepository(ApiClient(
          config: AppConfig(
            environment: AppEnvironment.test,
            appKind: AppKind.customer,
            apiBaseUrl: Uri.parse('http://localhost:4000'),
          ),
          logger: MemoryLogger(),
        )),
        live: fakeLive,
        fallbackInterval: null,
      ),
      extraOverrides: [
        secondTickProvider.overrideWith((ref) => Stream.value(DateTime.now())),
        // No Google map in widget tests: there is no platform view to draw it
        mapBuilderProvider.overrideWithValue(
          (context, spec) => RouteMapPlaceholder(spec: spec),
        ),
      ],
    );

    await app.pump(tester, size: const Size(400, 2000));
    await app.signIn(tester);

    final router = ProviderScope.containerOf(
      tester.element(find.byType(MaterialApp)),
    ).read(customerRouterProvider);

    router.go('/my-trips/test-booking-1/track');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 200));

    expect(find.textContaining('Initial Stop'), findsWidgets);
    expect(fakeLive.followedTopics, contains('tracking:test-trip-1'));

    // Emit live location update
    fakeLive.emitLocation(
      tripId: 'test-trip-1',
      latitude: 12.97,
      longitude: 77.59,
      etaMinutes: 8,
      nextStopName: 'Majestic Stop',
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));

    expect(find.textContaining('Majestic Stop'), findsWidgets);
  });
}
