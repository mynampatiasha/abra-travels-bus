import 'package:dio/dio.dart';
import 'package:driver_app/app/driver_app.dart';
import 'package:driver_app/app/providers.dart';
import 'package:driver_app/routing/driver_router.dart';
import 'package:driver_app/routing/driver_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_authentication/shared_authentication.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_notifications/shared_notifications.dart';

import 'driver_languages_test.dart' show filesOnDisk;
import 'support/signed_in_driver.dart';

Map<String, Object?> _session(String accessToken, {String refreshToken = 'refresh-2'}) =>
    <String, Object?>{
      'accessToken': accessToken,
      'accessTokenExpiresInSeconds': 900,
      'refreshToken': refreshToken,
      'refreshTokenExpiresAt': '2027-01-01T00:00:00.000Z',
      'sessionId': '66f0c0ffee00000000000043',
      'mfaEnrollmentRequired': false,
      'user': testDriver().toJson(),
    };

Map<String, Object?> _me() => <String, Object?>{
  'user': <String, Object?>{...testDriver().toJson(), 'mustChangePassword': false},
  'session': <String, Object?>{'id': '66f0c0ffee00000000000043', 'mfaEnrollmentRequired': false},
};

/// A backend that knows one driver. Every request is recorded.
FakeHttpAdapter _backend({bool cookieSignedIn = false}) => FakeHttpAdapter((request) async {
  final path = request.path.replaceFirst(RegExp('^/?(api/v1/)?/?'), '');
  final auth = request.header('Authorization');
  switch (path) {
    case 'auth/login':
      return FakeResponse.ok(_session('access-1'));
    case 'auth/refresh':
      final body = request.body;
      final fromBody = body is Map ? body['refreshToken'] : null;
      if (fromBody == 'refresh-1' || (fromBody == null && cookieSignedIn)) {
        return FakeResponse.ok(_session('access-2', refreshToken: fromBody == null ? '' : 'refresh-2'));
      }
      return FakeResponse.error(401, 'UNAUTHENTICATED');
    case 'auth/logout':
      return FakeResponse.ok(<String, Object?>{'signedOut': true});
    case 'me':
      if (auth == 'Bearer access-1' || auth == 'Bearer access-2') return FakeResponse.ok(_me());
      return FakeResponse.error(401, 'TOKEN_EXPIRED');
    case 'driver/trips':
    case 'driver/reports':
    case 'driver/reports/due':
    case 'driver/reports/types':
    case 'driver/buses':
      return FakeResponse.ok(<Object?>[]);
    case 'driver/profile':
      return FakeResponse.ok(<String, Object?>{'phone': '+91 90000 00000'});
    case 'notifications':
      return FakeResponse.ok(<Object?>[], meta: <String, Object?>{'unreadCount': 0});
  }
  return FakeResponse.error(404, 'RESOURCE_NOT_FOUND');
});

/// The real app with the real session, API client and router; only the
/// network and the device store are fakes.
Future<ProviderContainer> _start(
  WidgetTester tester, {
  required FakeHttpAdapter backend,
  required SecureStore store,
  ClientType clientType = ClientType.mobile,
}) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = const Size(800, 1600);
  addTearDown(tester.view.reset);
  final container = ProviderContainer(
    retry: (_, _) => null,
    overrides: [
      driverAppConfigProvider.overrideWithValue(
        AppConfig(
          environment: AppEnvironment.test,
          appKind: AppKind.driver,
          apiBaseUrl: Uri.parse('http://localhost:4000'),
          clientType: clientType,
        ),
      ),
      driverDioProvider.overrideWithValue(Dio()..httpClientAdapter = backend),
      driverSecureStoreProvider.overrideWithValue(store),
      driverTranslationsProvider.overrideWithValue(filesOnDisk()),
      driverLiveNotificationSourceProvider.overrideWithValue(const SilentLiveNotificationSource()),
    ],
  );
  addTearDown(container.dispose);
  await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const DriverApp()));
  await tester.pumpAndSettle();
  if (find.text('Take the tour').evaluate().isNotEmpty) {
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
  }
  return container;
}

String _location(ProviderContainer container) =>
    container.read(driverRouterProvider).routerDelegate.currentConfiguration.uri.path;

void main() {
  group('staying signed in', () {
    testWidgets('phone: signing in keeps the refresh token in the keystore', (tester) async {
      final store = InMemorySecureStore();
      final container = await _start(tester, backend: _backend(), store: store);
      expect(find.text('Driver Login'), findsOneWidget);

      await tester.enterText(find.byType(TextField).at(0), '9000000000');
      await tester.enterText(find.byType(TextField).at(1), 'a long password');
      await tester.tap(find.text('Sign in'));
      await tester.pumpAndSettle();

      expect(_location(container), DriverRoutes.home);
      expect(await store.read(AuthTokenStore.refreshTokenKey), 'refresh-2');
      expect(await store.read(AuthTokenStore.accessTokenKey), 'access-1');
    });

    testWidgets('phone: the app restarted with a stored session opens signed in', (tester) async {
      final store = InMemorySecureStore();
      final tokens = AuthTokenStore(store);
      // What an earlier run of the app left in the keystore (access token expired)
      await tokens.save(accessToken: 'expired', refreshToken: 'refresh-1', sessionId: 's');
      final backend = _backend();
      final container = await _start(tester, backend: backend, store: store);

      expect(_location(container), DriverRoutes.home);
      expect(container.read(driverAuthStateProvider), isA<AuthSignedIn>());
      expect(container.read(currentDriverProvider), 'Test Driver');
      expect(find.text('Driver Login'), findsNothing);
      // The expired access token was renewed with the stored refresh token
      expect(backend.requests.any((r) => r.path.endsWith('auth/refresh')), isTrue);
    });

    testWidgets('phone: nothing stored opens the sign-in page without calling the server', (tester) async {
      final backend = _backend();
      await _start(tester, backend: backend, store: InMemorySecureStore());
      expect(find.text('Driver Login'), findsOneWidget);
      expect(backend.requests, isEmpty);
    });

    testWidgets('browser: a reload is signed in again from the app\'s own cookie', (tester) async {
      final backend = _backend(cookieSignedIn: true);
      // A reload starts with empty memory; only the HttpOnly cookie remains
      final container = await _start(
        tester,
        backend: backend,
        store: InMemorySecureStore(),
        clientType: ClientType.web,
      );
      expect(_location(container), DriverRoutes.home);
      final refresh = backend.requests.firstWhere((r) => r.path.endsWith('auth/refresh'));
      expect(refresh.header('X-Abra-Client'), 'web');
      expect(refresh.header('X-Abra-App'), 'driver');
      expect(refresh.options.extra['withCredentials'], isTrue);
    });

    testWidgets('browser: signing in uses the web flow (no refresh token kept by the page)', (tester) async {
      final store = InMemorySecureStore();
      final backend = _backend();
      final container = await _start(tester, backend: backend, store: store, clientType: ClientType.web);
      expect(find.text('Driver Login'), findsOneWidget);
      await tester.enterText(find.byType(TextField).at(0), '9000000000');
      await tester.enterText(find.byType(TextField).at(1), 'a long password');
      await tester.tap(find.text('Sign in'));
      await tester.pumpAndSettle();
      final login = backend.requests.firstWhere((r) => r.path.endsWith('auth/login'));
      expect((login.body as Map)['device'], containsPair('clientType', 'WEB'));
      expect(login.header('X-Abra-App'), 'driver');
      expect(_location(container), DriverRoutes.home);
    });

    testWidgets('browser: no cookie of the driver app means the sign-in page', (tester) async {
      await _start(tester, backend: _backend(), store: InMemorySecureStore(), clientType: ClientType.web);
      expect(find.text('Driver Login'), findsOneWidget);
    });

    testWidgets('signing out ends the session and clears the keystore', (tester) async {
      final store = InMemorySecureStore();
      await AuthTokenStore(store).save(accessToken: 'access-1', refreshToken: 'refresh-1', sessionId: 's');
      final backend = _backend();
      final container = await _start(tester, backend: backend, store: store);
      container.read(driverRouterProvider).go(DriverRoutes.profile);
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.byIcon(Icons.logout_rounded), 200);
      await tester.tap(find.byIcon(Icons.logout_rounded));
      await tester.pumpAndSettle();
      expect(find.text('Driver Login'), findsOneWidget);
      expect(backend.requests.any((r) => r.path.endsWith('auth/logout')), isTrue);
      expect(await store.read(AuthTokenStore.refreshTokenKey), isNull);
    });
  });

  group('changing language never breaks a screen', () {
    const tabs = [
      DriverRoutes.home,
      DriverRoutes.trip,
      DriverRoutes.reports,
      DriverRoutes.alerts,
      DriverRoutes.profile,
    ];
    final languages = AbraLocaleConfig.priorityLanguages.map((l) => l.locale.languageCode).toList();

    for (final tab in tabs) {
      testWidgets('$tab in every language, with the real API client', (tester) async {
        final store = InMemorySecureStore();
        await AuthTokenStore(store).save(accessToken: 'access-1', refreshToken: 'refresh-1', sessionId: 's');
        final container = await _start(tester, backend: _backend(), store: store);
        container.read(driverRouterProvider).go(tab);
        await tester.pumpAndSettle();
        final client = container.read(driverApiClientProvider);
        final session = container.read(driverSessionProvider);
        for (final language in [...languages, 'en']) {
          container.read(driverLanguageProvider.notifier).set(language);
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull, reason: '$tab in $language');
          expect(_location(container), tab, reason: '$tab in $language');
          // The client and the session are the same objects: nothing was rebuilt
          expect(identical(container.read(driverApiClientProvider), client), isTrue);
          expect(identical(container.read(driverSessionProvider), session), isTrue);
        }
        expect(container.read(driverAuthStateProvider), isA<AuthSignedIn>());
      });
    }

    testWidgets('requests carry the language chosen at the time of the request', (tester) async {
      final store = InMemorySecureStore();
      await AuthTokenStore(store).save(accessToken: 'access-1', refreshToken: 'refresh-1', sessionId: 's');
      final backend = _backend();
      final container = await _start(tester, backend: backend, store: store);
      container.read(driverLanguageProvider.notifier).set('te');
      await tester.pumpAndSettle();
      container.read(driverRouterProvider).go(DriverRoutes.reports);
      await tester.pumpAndSettle();
      final reports = backend.requests.lastWhere((r) => r.path.endsWith('driver/reports/due'));
      expect(reports.header('Accept-Language'), 'te');
    });

    testWidgets('the chosen language is kept on the device', (tester) async {
      final preferences = InMemoryPreferencesStore();
      final container = ProviderContainer(
        overrides: [driverPreferencesProvider.overrideWithValue(preferences)],
      );
      addTearDown(container.dispose);
      container.read(driverLanguageProvider.notifier).set('kn');
      final again = ProviderContainer(
        overrides: [driverPreferencesProvider.overrideWithValue(preferences)],
      );
      addTearDown(again.dispose);
      expect(again.read(driverLanguageProvider), 'kn');
    });
  });
}
