import 'package:dio/dio.dart';
import 'package:driver_app/app/providers.dart';
import 'package:driver_app/features/driver_core/driver_core_driver_screen.dart';
import 'package:driver_app/features/sos/sos_driver_screen.dart';
import 'package:driver_app/features/tracking/tracking_driver_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:driver_app/features/driver_rules/driver_rules_driver_screen.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/signed_in_driver.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_network/shared_network.dart';
import 'test_localizations.dart';

class _SignedIn implements AuthTokenSource {
  @override
  Future<String?> accessToken() async => 'test-driver-token';

  @override
  Future<bool> refreshAccessToken() async => false;

  @override
  Future<void> onSessionRejected() async {}
}

String _pathOf(RecordedRequest request) => request.path.replaceFirst(RegExp(r'^/'), '');

Future<(FakeHttpAdapter, Widget)> _screen(
  Future<FakeResponse> Function(RecordedRequest request) handler,
  Widget home,
) async {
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
  return (
    adapter,
    ProviderScope(
      overrides: [
        driverApiClientProvider.overrideWithValue(client),
        signedInDriverOverride,
        // Widget tests have no GPS: give the SOS sheet a fixed position
        sosPositionProvider.overrideWithValue(() async => (latitude: 17.4, longitude: 78.5)),
      ],
      child: MaterialApp(
        localizationsDelegates: driverTestLocalizationsDelegates,
        home: Scaffold(body: home),
      ),
    ),
  );
}

void main() {
  group('Driver App Phase 5 Widget Tests', () {
    testWidgets('DriverHomeScreen loads and displays assigned trips from API', (tester) async {
      final (adapter, app) = await _screen((req) async {
        if (_pathOf(req) == 'driver/trips') {
          return FakeResponse.ok(<Object?>[
            <String, Object?>{
              'id': 'trip-101',
              'routeName': 'Hyderabad → Bengaluru',
              'busRegistration': 'TS 09 AB 1234',
              'status': 'SCHEDULED',
              'departureTime': '2026-11-05T20:00:00Z',
              'tripCode': 'HYD-BLR-01',
            },
          ]);
        }
        return FakeResponse.error(404, 'NOT_FOUND');
      }, const DriverHomeScreen());

      await tester.pumpWidget(app);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.textContaining('Hyderabad → Bengaluru'), findsWidgets);
      expect(find.textContaining('TS 09 AB 1234'), findsWidgets);
      expect(find.text('Open Trip Details & Passengers'), findsOneWidget);
    });

    testWidgets('DriverHomeScreen shows empty state when no trips assigned', (tester) async {
      final (adapter, app) = await _screen((req) async {
        if (_pathOf(req) == 'driver/trips') {
          return FakeResponse.ok(<Object?>[]);
        }
        return FakeResponse.error(404, 'NOT_FOUND');
      }, const DriverHomeScreen());

      await tester.pumpWidget(app);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.text('No Active Trip Today'), findsOneWidget);
      expect(find.text('Assigned trips will appear here when scheduled.'), findsOneWidget);
    });

    testWidgets('DriverHomeScreen displays Start Boarding button for SCHEDULED trip and calls endpoint', (tester) async {
      var boardCalled = false;
      final (adapter, app) = await _screen((req) async {
        final path = _pathOf(req);
        if (path == 'driver/trips') {
          return FakeResponse.ok(<Object?>[
            <String, Object?>{
              'id': 'trip-101',
              'routeName': 'Hyderabad → Bengaluru',
              'busRegistration': 'TS 09 AB 1234',
              'status': 'SCHEDULED',
              'departureTime': '2026-11-05T20:00:00Z',
              'tripCode': 'HYD-BLR-01',
            },
          ]);
        }
        if (path == 'driver/trips/trip-101/board' && req.method == 'POST') {
          boardCalled = true;
          return FakeResponse.ok(<String, Object?>{'success': true, 'status': 'BOARDING'});
        }
        return FakeResponse.error(404, 'NOT_FOUND');
      }, const DriverHomeScreen());

      await tester.pumpWidget(app);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.text('Start Boarding'), findsOneWidget);
      await tester.tap(find.text('Start Boarding'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(boardCalled, isTrue);
    });

    testWidgets('DriverHomeScreen Start Trip opens the "Before you start" checklist (nothing starts yet)', (tester) async {
      var startCalled = false;
      final adapter = FakeHttpAdapter((req) async {
        final path = _pathOf(req);
        if (path == 'driver/trips') {
          return FakeResponse.ok(<Object?>[
            <String, Object?>{
              'id': 'trip-102',
              'routeName': 'Hyderabad → Mumbai',
              'busRegistration': 'TS 10 CD 5678',
              'status': 'BOARDING',
              'departureTime': '2026-11-05T21:00:00Z',
              'tripCode': 'HYD-MUM-01',
            },
          ]);
        }
        if (path == 'driver/trips/trip-102/start' && req.method == 'POST') startCalled = true;
        if (path == 'driver/trips/trip-102/checklist') {
          return FakeResponse.ok(<String, Object?>{'route': 'Hyderabad → Mumbai', 'busRegistration': 'TS 10 CD 5678', 'items': <Object?>[]});
        }
        return FakeResponse.error(404, 'NOT_FOUND');
      });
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
      final router = GoRouter(routes: [
        GoRoute(path: '/', builder: (_, _) => const Scaffold(body: DriverHomeScreen())),
        GoRoute(path: '/pre-trip/:tripId', builder: (_, s) => DriverPreTripChecklistScreen(tripId: s.pathParameters['tripId']!)),
      ]);
      await tester.pumpWidget(ProviderScope(
        overrides: [
        driverApiClientProvider.overrideWithValue(client),
        signedInDriverOverride,
        // Widget tests have no GPS: give the SOS sheet a fixed position
        sosPositionProvider.overrideWithValue(() async => (latitude: 17.4, longitude: 78.5)),
      ],
        child: MaterialApp.router(
        localizationsDelegates: driverTestLocalizationsDelegates,
        routerConfig: router,
      ),
      ));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      await tester.tap(find.text('Start Trip (In Transit)'));
      await tester.pumpAndSettle();

      expect(find.text('Before you start'), findsOneWidget);
      expect(startCalled, isFalse);
    });

    testWidgets('DriverTripScreen lists manifest passengers and allows manual check-in', (tester) async {
      var checkInCalled = false;
      Object? checkInBody;
      final (adapter, app) = await _screen((req) async {
        final path = _pathOf(req);
        if (path == 'driver/trips') {
          return FakeResponse.ok(<Object?>[
            <String, Object?>{
              'id': 'trip-103',
              'routeName': 'Hyderabad → Bengaluru',
              'busRegistration': 'TS 09 AB 1234',
              'status': 'BOARDING',
              'tripCode': 'HYD-BLR-03',
            },
          ]);
        }
        if (path == 'driver/trips/trip-103/manifest') {
          // The server's shape: a plain list of passengers.
          return FakeResponse.ok(<Object?>[
            <String, Object?>{
              'seatId': '1A',
              'name': 'Asha Passenger',
              'status': 'BOOKED',
              'checkedIn': false,
              'boardingPointName': 'Ameerpet',
              'bookingId': 'b-103',
              'pnr': 'ABRA103',
            },
          ]);
        }
        if (path == 'driver/trips/trip-103/tracking') {
          return FakeResponse.ok(<String, Object?>{
            'progress': 20,
            'speed': 40,
            'state': 'BOARDING',
            'stops': <Object?>[],
          });
        }
        if (path == 'driver/trips/trip-103/check-in' && req.method == 'POST') {
          checkInCalled = true;
          checkInBody = req.body;
          // The server refuses any field it does not know.
          expect(req.body, <String, Object?>{'bookingId': 'b-103', 'seatId': '1A'});
          return FakeResponse.ok(<String, Object?>{'success': true, 'seatId': '1A', 'checkedIn': true});
        }
        return FakeResponse.error(404, 'NOT_FOUND');
      }, const DriverTripScreen());

      await tester.pumpWidget(app);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pump(const Duration(milliseconds: 100));

      expect(find.textContaining('Asha Passenger'), findsWidgets);
      expect(find.textContaining('Boarding: Ameerpet'), findsOneWidget);
      expect(find.text('Passengers (0/1 checked in)'), findsOneWidget);
      expect(find.textContaining('1A'), findsWidgets);

      final checkInButton = find.widgetWithText(ElevatedButton, 'Check In');
      expect(checkInButton, findsOneWidget);
      await tester.tap(checkInButton);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      expect(checkInCalled, isTrue);
      // The server refuses a request with any other field
      expect(checkInBody, <String, Object?>{'bookingId': 'b-103', 'seatId': '1A'});
    });

    testWidgets('TrackingDriverWidget never claims to be live when nothing is being shared', (tester) async {
      final (adapter, app) = await _screen((req) async {
        final path = _pathOf(req);
        if (path == 'driver/trips/trip-101/tracking') {
          return FakeResponse.ok(<String, Object?>{
            'progressPercent': 45,
            'nextStopName': 'Bengaluru',
            'speed': 55,
            'state': 'IN_TRANSIT',
            'stops': <Object?>[
              <String, Object?>{'name': 'Hyderabad'},
              <String, Object?>{'name': 'Bengaluru'},
            ],
          });
        }
        return FakeResponse.error(404, 'NOT_FOUND');
      }, const TrackingDriverWidget(tripId: 'trip-101'));

      await tester.pumpWidget(app);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.text('Location sharing is off'), findsOneWidget);
      expect(find.text('About 45% of the route'), findsOneWidget);
      expect(find.text('Next stop: Bengaluru'), findsOneWidget);
      expect(find.textContaining('Live'), findsNothing);
    });

    testWidgets('SosDriverSheet renders category options and submits emergency alert', (tester) async {
      tester.view.physicalSize = const Size(800, 1400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      var sosSubmitted = false;
      final (adapter, app) = await _screen((req) async {
        if (_pathOf(req) == 'driver/sos' && req.method == 'POST') {
          sosSubmitted = true;
          return FakeResponse.ok(<String, Object?>{'success': true, 'alertId': 'sos-123', 'status': 'TRIGGERED'});
        }
        return FakeResponse.error(404, 'NOT_FOUND');
      }, const SosDriverSheet(tripId: 'trip-101'));

      await tester.pumpWidget(app);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.text('Emergency SOS'), findsOneWidget);
      expect(find.text('Medical emergency'), findsOneWidget);
      expect(find.text('Send SOS'), findsOneWidget);

      await tester.tap(find.text('Medical emergency'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      await tester.tap(find.text('Send SOS'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(sosSubmitted, isTrue);
      expect(find.textContaining('SOS alert sent'), findsOneWidget);
    });

    testWidgets('SosDriverSheet displays 112 emergency call fallback when API fails', (tester) async {
      tester.view.physicalSize = const Size(800, 1400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      final (adapter, app) = await _screen((req) async {
        if (_pathOf(req) == 'driver/sos') {
          return FakeResponse.error(500, 'INTERNAL_ERROR', message: 'Server unreachable');
        }
        return FakeResponse.error(404, 'NOT_FOUND');
      }, const SosDriverSheet(tripId: 'trip-101'));

      await tester.pumpWidget(app);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      await tester.tap(find.text('Send SOS'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.text('Call 112'), findsOneWidget);
      expect(find.text('Retry'), findsOneWidget);
    });
  });
}
