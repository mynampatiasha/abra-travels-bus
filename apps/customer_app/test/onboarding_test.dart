import 'dart:async';

import 'package:customer_app/features/language/language_screen.dart';
import 'package:customer_app/features/onboarding/first_launch.dart';
import 'package:customer_app/routing/app_routes.dart';
import 'package:customer_app/routing/customer_router.dart';
import 'package:customer_app/routing/route_guard.dart';
import 'package:customer_app/shell/app_shell.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_authentication/shared_authentication.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

import 'support/test_app.dart';

String locationOf(WidgetTester tester) => ProviderScope.containerOf(
  tester.element(find.byType(MaterialApp)),
).read(customerRouterProvider).routerDelegate.currentConfiguration.uri.path;

final AuthSignedIn signedInState = AuthSignedIn(
  user: UserProfile.fromJson(userJson),
  sessionId: 'session-1',
  mfaEnrollmentRequired: false,
);

void main() {
  group('first launch: the welcome and the tour', () {
    testWidgets('a new device, signed out, starts with the welcome page '
        'after the splash screen', (tester) async {
      final app = TestApp(isFirstLaunch: true);
      await app.pump(tester);

      expect(locationOf(tester), AppRoutes.onboarding);
      expect(find.byType(AbraWelcomeFlow), findsOneWidget);
      expect(
        find.text(
          'Book your bus.\nPick your seat.\nTravel with peace of mind.',
        ),
        findsOneWidget,
      );
      expect(find.text('Take the tour'), findsOneWidget);
      expect(find.text('Sign in'), findsOneWidget);
      expect(find.text('Look around first'), findsOneWidget);
      // Nothing is asked of the server to show it.
      expect(app.requestedPaths.where((path) => !path.endsWith('me')), isEmpty);
    });

    testWidgets('a device with a signed-in customer skips the welcome', (
      tester,
    ) async {
      final app = TestApp(isFirstLaunch: true, stored: storedSession);
      await app.pump(tester);

      expect(find.byType(AbraWelcomeFlow), findsNothing);
      expect(locationOf(tester), AppRoutes.home);
      expect(find.byType(AppShell), findsOneWidget);
    });

    testWidgets('the tour has the five steps; Next, Back and the step '
        'count work', (tester) async {
      final app = TestApp(isFirstLaunch: true);
      await app.pump(tester);
      await tester.tap(find.text('Take the tour'));
      await tester.pumpAndSettle();

      const titles = <String>[
        'Search and compare buses',
        'Pick your seat',
        'Pay safely, ticket on WhatsApp',
        'Track your bus live',
        'Safety and easy refunds',
      ];
      for (var i = 0; i < titles.length; i++) {
        expect(find.text(titles[i]), findsOneWidget);
        expect(find.text('Step ${i + 1} of 5'), findsOneWidget);
        if (i < titles.length - 1) {
          await tester.tap(find.text('Next'));
          await tester.pumpAndSettle();
        }
      }
      // Every text is a real message, never a missing key.
      expect(find.textContaining('welcome'), findsNothing);
      expect(find.text('Next'), findsNothing);

      await tester.tap(find.text('Back'));
      await tester.pumpAndSettle();
      expect(find.text('Track your bus live'), findsOneWidget);
    });

    testWidgets('Skip leads to the language step, then Home; the welcome '
        'is not shown again', (tester) async {
      final app = TestApp(isFirstLaunch: true);
      await app.pump(tester);
      await tester.tap(find.text('Take the tour'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Skip'));
      await tester.pumpAndSettle();

      expect(locationOf(tester), AppRoutes.language);
      expect(find.byType(LanguageScreen), findsOneWidget);
      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();
      expect(locationOf(tester), AppRoutes.home);
      expect(find.byType(AppShell), findsOneWidget);
      expect(app.preferences.getBool(WelcomeSeen.preferenceKey), isTrue);

      // The next start of the app goes straight to Home.
      await app.pump(tester);
      expect(locationOf(tester), AppRoutes.home);
    });

    testWidgets('"Sign in" keeps the language step, then opens sign-in', (
      tester,
    ) async {
      final app = TestApp(isFirstLaunch: true);
      await app.pump(tester);
      await tester.tap(find.text('Sign in'));
      await tester.pumpAndSettle();

      expect(locationOf(tester), AppRoutes.language);
      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();
      expect(locationOf(tester), AppRoutes.login);
      expect(find.text('Mobile number'), findsOneWidget);
      expect(app.preferences.getBool(WelcomeSeen.preferenceKey), isTrue);
    });

    testWidgets('the last step of the tour signs in too', (tester) async {
      final app = TestApp(isFirstLaunch: true);
      await app.pump(tester);
      await tester.tap(find.text('Take the tour'));
      await tester.pumpAndSettle();
      for (var step = 1; step < 5; step++) {
        await tester.tap(find.text('Next'));
        await tester.pumpAndSettle();
      }
      await tester.tap(find.text('Sign in'));
      await tester.pumpAndSettle();
      expect(locationOf(tester), AppRoutes.language);
      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();
      expect(locationOf(tester), AppRoutes.login);
    });

    testWidgets('"Look around first" continues as a guest', (tester) async {
      final app = TestApp(isFirstLaunch: true);
      await app.pump(tester);
      await tester.ensureVisible(find.text('Look around first'));
      await tester.tap(find.text('Look around first'));
      await tester.pumpAndSettle();
      expect(locationOf(tester), AppRoutes.language);
      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();
      expect(locationOf(tester), AppRoutes.home);
    });

    testWidgets('the welcome, the tour and the language step fit small '
        'phones and wide screens', (tester) async {
      for (final size in const [
        Size(320, 568),
        Size(430, 932),
        Size(1366, 768),
      ]) {
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = size;
        addTearDown(tester.view.reset);
        final app = TestApp(isFirstLaunch: true);
        await app.pump(tester, size: size);
        expect(tester.takeException(), isNull, reason: 'welcome at $size');
        await tester.ensureVisible(find.text('Take the tour'));
        await tester.tap(find.text('Take the tour'));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull, reason: 'tour at $size');
        await tester.tap(find.text('Skip'));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull, reason: 'language at $size');
      }
    });

    test('only a signed-out device that has not seen it is sent to the '
        'welcome', () {
      String? start(AuthState auth, {required bool seen}) =>
          RouteGuard.redirect(
            auth: auth,
            location: Uri.parse(AppRoutes.splash),
            hasSeenOnboarding: seen,
          );
      expect(start(const AuthSignedOut(), seen: false), AppRoutes.onboarding);
      expect(start(const AuthSignedOut(), seen: true), AppRoutes.home);
      expect(start(signedInState, seen: false), AppRoutes.home);
      // A signed-in customer who lands on it is sent on to Home.
      expect(
        RouteGuard.redirect(
          auth: signedInState,
          location: Uri.parse(AppRoutes.onboarding),
        ),
        AppRoutes.home,
      );
      // A link still wins over the welcome.
      expect(
        RouteGuard.redirect(
          auth: const AuthSignedOut(),
          location: Uri.parse('/splash?from=%2Fsearch'),
          hasSeenOnboarding: false,
        ),
        '/search',
      );
      // The welcome and the language step are open without an account.
      for (final path in [AppRoutes.onboarding, AppRoutes.language]) {
        expect(
          RouteGuard.redirect(
            auth: const AuthSignedOut(),
            location: Uri.parse(path),
          ),
          isNull,
        );
      }
    });
  });

  group('welcome back after signing in', () {
    testWidgets('greets the customer by name with their real trip numbers, '
        'then opens the app', (tester) async {
      final app = TestApp();
      await app.pump(tester);
      app.adapter.handler = (request) async {
        if (request.path.endsWith('customer/bookings')) {
          final tab = request.options.queryParameters['tab'];
          return FakeResponse.ok(
            <String, Object?>{'items': <Object?>[]},
            meta: <String, Object?>{
              'page': 1,
              'pageSize': 1,
              'total': tab == 'upcoming' ? 2 : 7,
            },
          );
        }
        return signInResponse;
      };
      unawaited(
        app.sessionManager.signInWithPassword(
          identifier: 'asha@example.com',
          password: 'violet-river-lantern',
        ),
      );
      for (var i = 0; i < 30; i++) {
        await tester.pump(const Duration(milliseconds: 20));
      }

      expect(find.byType(AbraWelcomeBackSplash), findsOneWidget);
      expect(find.text('Welcome back, Asha'), findsOneWidget);
      expect(find.text('Upcoming trips'), findsOneWidget);
      expect(find.text('2'), findsOneWidget);
      expect(find.text('Trips completed'), findsOneWidget);
      expect(find.text('7'), findsOneWidget);

      await tester.pumpAndSettle();
      expect(find.byType(AbraWelcomeBackSplash), findsNothing);
      expect(find.byType(AppShell), findsOneWidget);
    });

    testWidgets('a number the server cannot give is left out', (tester) async {
      final app = TestApp();
      await app.pump(tester);
      app.adapter.handler = (request) async {
        if (request.path.endsWith('customer/bookings')) {
          final tab = request.options.queryParameters['tab'];
          if (tab == 'completed') {
            return const FakeResponse(503, <String, Object?>{
              'success': false,
              'error': <String, Object?>{
                'code': 'SERVICE_UNAVAILABLE',
                'message': 'Try again later',
              },
            });
          }
          return FakeResponse.ok(
            <String, Object?>{'items': <Object?>[]},
            meta: <String, Object?>{'page': 1, 'pageSize': 1, 'total': 4},
          );
        }
        return signInResponse;
      };
      unawaited(
        app.sessionManager.signInWithPassword(
          identifier: 'asha@example.com',
          password: 'violet-river-lantern',
        ),
      );
      for (var i = 0; i < 30; i++) {
        await tester.pump(const Duration(milliseconds: 20));
      }
      expect(find.text('Welcome back, Asha'), findsOneWidget);
      expect(find.text('Upcoming trips'), findsOneWidget);
      expect(find.text('4'), findsOneWidget);
      expect(find.text('Trips completed'), findsNothing);
      await tester.pumpAndSettle();
    });

    testWidgets('a session restored at start-up opens the app without it', (
      tester,
    ) async {
      final app = TestApp(stored: storedSession);
      await app.pump(tester);
      expect(find.byType(AbraWelcomeBackSplash), findsNothing);
      expect(
        app.requestedPaths.where((path) => path.contains('customer/bookings')),
        isEmpty,
      );
    });
  });

  group('sign-in', () {
    testWidgets('offers the mobile number only (no Google or Apple buttons)', (
      tester,
    ) async {
      final app = TestApp();
      await app.pump(tester);
      await tester.tap(
        find.descendant(of: find.byType(AppBar), matching: find.text('Log in')),
      );
      await tester.pumpAndSettle();

      expect(find.text('Mobile number'), findsOneWidget);
      expect(find.textContaining('Google'), findsNothing);
      expect(find.textContaining('Apple'), findsNothing);
      expect(app.requestedPaths, isEmpty);
    });
  });
}
