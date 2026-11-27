import 'package:dio/dio.dart';
import 'package:driver_app/app/driver_app.dart';
import 'package:driver_app/app/providers.dart';
import 'package:driver_app/features/welcome/driver_welcome_screen.dart';
import 'package:driver_app/features/welcome/driver_welcome_stats.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_authentication/shared_authentication.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_notifications/shared_notifications.dart';
import 'package:shared_ui/shared_ui.dart';


import 'support/signed_in_driver.dart';

String _pathOf(RecordedRequest request) =>
    request.path.replaceFirst(RegExp(r'^/'), '');

class _FixedToken implements AuthTokenSource {
  _FixedToken(this.token);
  final String? token;
  @override
  Future<String?> accessToken() async => token;
  @override
  Future<bool> refreshAccessToken() async => false;
  @override
  Future<void> onSessionRejected() async {}
}

ApiClient _client(FakeHttpAdapter adapter, [String? token]) => ApiClient(
      config: AppConfig(
        environment: AppEnvironment.test,
        appKind: AppKind.driver,
        apiBaseUrl: Uri.parse('http://localhost:4000'),
        clientType: ClientType.mobile,
      ),
      dio: Dio()..httpClientAdapter = adapter,
      logger: DeveloperLogger(),
    )..attachTokenSource(_FixedToken(token));

/// The driver app with its server answered by [trips] (`GET /driver/trips`)
/// and a driver account that signs in with a password.
Widget _app(FakeHttpAdapter adapter, {SecureStore? store}) => ProviderScope(
  overrides: [
    driverDioProvider.overrideWithValue(Dio()..httpClientAdapter = adapter),
    driverSecureStoreProvider.overrideWithValue(store ?? InMemorySecureStore()),
    driverLiveNotificationSourceProvider.overrideWithValue(const SilentLiveNotificationSource()),
  ],
  child: const DriverApp(),
);

class _Token implements AuthTokenSource {
  @override
  Future<String?> accessToken() async => 't';
  @override
  Future<bool> refreshAccessToken() async => false;
  @override
  Future<void> onSessionRejected() async {}
}

Map<String, Object?> _ravi() => testDriver(name: 'Ravi').toJson();

FakeHttpAdapter _server(Future<FakeResponse> Function() trips) =>
    FakeHttpAdapter((request) async {
      final path = _pathOf(request);
      if (path == 'auth/login') {
        return FakeResponse.ok(<String, Object?>{
          'accessToken': 'token-1',
          'accessTokenExpiresInSeconds': 900,
          'refreshToken': 'refresh-1',
          'refreshTokenExpiresAt': '2027-01-01T00:00:00.000Z',
          'sessionId': '66f0c0ffee00000000000043',
          'mfaEnrollmentRequired': false,
          'user': <String, Object?>{
            'id': '66f0c0ffee00000000000042',
            'userType': 'DRIVER',
            'name': 'Ravi',
            'phone': '+919876543210',
            'status': 'ACTIVE',
            'preferredLanguage': 'en',
            'emailVerified': false,
            'phoneVerified': true,
            'hasPassword': true,
            'mfaEnabled': false,
          },
        });
      }
      if (path == 'me') {
        return FakeResponse.ok(<String, Object?>{
          'user': <String, Object?>{
            'id': '66f0c0ffee00000000000042',
            'userType': 'DRIVER',
            'name': 'Ravi',
            'phone': '+919876543210',
            'status': 'ACTIVE',
            'preferredLanguage': 'en',
            'emailVerified': false,
            'phoneVerified': true,
            'hasPassword': true,
            'mfaEnabled': false,
          },
          'session': <String, Object?>{
            'id': '66f0c0ffee00000000000043',
            'mfaEnrollmentRequired': false,
          },
        });
      }
      if (path == 'driver/trips') return trips();
      return FakeResponse.ok(const <Object?>[]);
    });

Map<String, Object?> _trip(DateTime departure, {int? booked}) =>
    <String, Object?>{
      'id': 'trip-${departure.millisecondsSinceEpoch}',
      'departureAt': departure.toUtc().toIso8601String(),
      'status': 'SCHEDULED',
      'bookedSeats': ?booked,
    };

Future<void> _start(WidgetTester tester, FakeHttpAdapter adapter) async {
  tester.view.devicePixelRatio = 1;
  // Wide enough for the driver home behind the "welcome back" screen.
  tester.view.physicalSize = const Size(520, 900);
  addTearDown(tester.view.reset);
  await tester.pumpWidget(_app(adapter));
  await tester.pumpAndSettle();
}

Future<void> _signIn(WidgetTester tester) async {
  await tester.tap(find.text('Sign in').last);
  await tester.pumpAndSettle();
  await tester.enterText(find.byType(TextField).at(0), '9876543210');
  await tester.enterText(find.byType(TextField).at(1), 'my-password');
  await tester.tap(find.widgetWithText(ElevatedButton, 'Sign in'));
  for (var i = 0; i < 20; i++) {
    await tester.pump(const Duration(milliseconds: 20));
  }
}

void main() {
  group('welcome', () {
    testWidgets('a driver who is not signed in sees the welcome page first', (
      tester,
    ) async {
      await _start(tester, _server(() async => FakeResponse.ok(<Object?>[])));
      expect(find.byType(DriverWelcomeScreen), findsOneWidget);
      expect(
        find.text('Your trips.\nYour passengers.\nOne simple app.'),
        findsOneWidget,
      );
      expect(find.text('Take the tour'), findsOneWidget);
      expect(find.text('Driver Login'), findsNothing);
    });

    testWidgets('"Sign in" opens the sign-in screen', (tester) async {
      await _start(tester, _server(() async => FakeResponse.ok(<Object?>[])));
      await tester.tap(find.text('Sign in'));
      await tester.pumpAndSettle();
      expect(find.text('Driver Login'), findsOneWidget);
    });

    testWidgets('the tour shows the five driver steps with Next, Back and '
        'Skip', (tester) async {
      await _start(tester, _server(() async => FakeResponse.ok(<Object?>[])));
      await tester.tap(find.text('Take the tour'));
      await tester.pumpAndSettle();

      const titles = <String>[
        'Your trips for today',
        'Passenger list and check-in',
        'Before-you-start checklist',
        'Live location and delay updates',
        'SOS and support',
      ];
      for (var i = 0; i < titles.length; i++) {
        expect(find.text(titles[i]), findsOneWidget);
        expect(find.text('Step ${i + 1} of 5'), findsOneWidget);
        if (i < titles.length - 1) {
          await tester.tap(find.text('Next'));
          await tester.pumpAndSettle();
        }
      }
      expect(find.textContaining('driverWelcome'), findsNothing);
      await tester.tap(find.text('Back'));
      await tester.pumpAndSettle();
      expect(find.text('Live location and delay updates'), findsOneWidget);

      await tester.tap(find.text('Skip'));
      await tester.pumpAndSettle();
      expect(find.text('Driver Login'), findsOneWidget);
    });

    testWidgets('a signed-in driver never sees it', (tester) async {
      final adapter = _server(() async => FakeResponse.ok(<Object?>[]));
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(400, 800);
      addTearDown(tester.view.reset);
      final store = InMemorySecureStore();
      await AuthTokenStore(store).save(accessToken: 'token-1', refreshToken: 'refresh-1', sessionId: 's');
      await tester.pumpWidget(_app(adapter, store: store));
      await tester.pumpAndSettle();
      expect(find.byType(DriverWelcomeScreen), findsNothing);
      expect(find.byType(AbraWelcomeBackSplash), findsNothing);
    });
  });

  group('welcome back', () {
    testWidgets('after signing in: the driver\'s name and today\'s real '
        'numbers, then the app', (tester) async {
      // "Today" is the India date, whatever the device's time zone
      final india = toIndiaTime(DateTime.now());
      DateTime indiaClock(int dayOffset, int hour, [int minute = 0]) => DateTime.utc(
        india.year,
        india.month,
        india.day + dayOffset,
        hour,
        minute,
      ).subtract(const Duration(hours: 5, minutes: 30));
      final today = indiaClock(0, 23);
      final tomorrow = indiaClock(1, 9);
      await _start(
        tester,
        _server(
          () async => FakeResponse.ok(<Object?>[
            _trip(today, booked: 12),
            _trip(today.subtract(const Duration(minutes: 30)), booked: 9),
            _trip(tomorrow, booked: 3),
          ]),
        ),
      );
      await _signIn(tester);

      expect(find.byType(AbraWelcomeBackSplash), findsOneWidget);
      expect(find.text('Welcome back, Ravi'), findsOneWidget);
      expect(find.text('Trips today'), findsOneWidget);
      expect(find.text('2'), findsOneWidget);
      expect(find.text('Passengers booked today'), findsOneWidget);
      expect(find.text('21'), findsOneWidget);
      expect(find.text('Upcoming trips'), findsOneWidget);

      await tester.pumpAndSettle();
      expect(find.byType(AbraWelcomeBackSplash), findsNothing);
    });

    testWidgets('when the trips cannot be read, only the greeting shows', (
      tester,
    ) async {
      await _start(
        tester,
        _server(
          () async => const FakeResponse(503, <String, Object?>{
            'success': false,
            'error': <String, Object?>{
              'code': 'SERVICE_UNAVAILABLE',
              'message': 'Try again later',
            },
          }),
        ),
      );
      await _signIn(tester);
      expect(find.text('Welcome back, Ravi'), findsOneWidget);
      expect(find.text('Trips today'), findsNothing);
      expect(find.text('Upcoming trips'), findsNothing);
      await tester.pumpAndSettle();
    });

    test('a trip without a seat count adds no passenger number', () async {
      final now = DateTime(2026, 11, 24, 8);
      final adapter = FakeHttpAdapter(
        (_) async => FakeResponse.ok(<Object?>[
          _trip(DateTime(2026, 11, 24, 18)),
          <String, Object?>{'id': 'no-time'},
        ]),
      );
      final l10n = AbraLocalizations(
        locale: const Locale('en'),
        layers: const <Map<String, String>>[
          <String, String>{
            'driverWelcomeStatTripsToday': 'Trips today',
            'driverWelcomeStatPassengersToday': 'Passengers booked today',
            'driverWelcomeStatUpcoming': 'Upcoming trips',
          },
        ],
      );
      final stats = await driverWelcomeStats(
        _client(adapter, 't'),
        l10n,
        clock: () => now,
      );
      expect(stats.map((s) => (s.label, s.value)), <(String, num)>[
        ('Trips today', 1),
        ('Upcoming trips', 0),
      ]);
    });
  });
}
