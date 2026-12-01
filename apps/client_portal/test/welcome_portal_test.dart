import 'package:client_portal/app/providers.dart';
import 'package:client_portal/features/welcome/portal_welcome_screen.dart';
import 'package:client_portal/routing/portal_route_guard.dart';
import 'package:client_portal/routing/portal_router.dart';
import 'package:client_portal/routing/portal_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_authentication/shared_authentication.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

import 'support/html_welcome.dart';
import 'support/test_portal.dart';

Finder field(String label) => find.widgetWithText(TextField, label);

const storedSession = <String, String>{
  AuthTokenStore.accessTokenKey: 'access-1',
  AuthTokenStore.refreshTokenKey: 'session-1.refresh-1',
  AuthTokenStore.sessionIdKey: 'session-1',
};

FakeResponse dashboard(List<(String, num)> cards) =>
    FakeResponse.ok(<String, Object?>{
      'cards': <Object?>[
        for (final (key, value) in cards)
          <String, Object?>{'key': key, 'value': value, 'unit': 'count'},
      ],
    });

/// Signs in from the sign-in page, and stops while the "welcome back"
/// screen is up.
Future<void> signInAndPause(WidgetTester tester) async {
  await tester.enterText(field('Email or phone number'), 'owner@example.com');
  await tester.enterText(field('Password'), 'correct-horse-battery');
  final button = find.widgetWithText(AbraButton, 'Sign in');
  await tester.ensureVisible(button);
  await tester.pump();
  await tester.tap(button);
  for (var i = 0; i < 30; i++) {
    await tester.pump(const Duration(milliseconds: 20));
  }
}

void main() {
  group('welcome', () {
    testWidgets('signed out, the portal opens on the welcome page', (
      tester,
    ) async {
      final app = TestPortal(FakeBackend(Persona.owner));
      await app.pump(tester, passWelcome: false);

      expect(locationOf(tester), PortalRoutes.welcome);
      expect(find.byType(PortalWelcomeScreen), findsOneWidget);
      // The welcome page and its tour are the client portal HTML page
      expect(htmlWelcomeAsset(tester), 'assets/images/client_welcome.html');
    });

    testWidgets('"Sign in" on the page goes to sign-in, keeping the page '
        'asked for', (tester) async {
      final app = TestPortal(FakeBackend(Persona.owner));
      await app.pump(tester, passWelcome: false);
      await open(tester, PortalRoutes.companyProfile);
      expect(locationOf(tester), PortalRoutes.welcome);

      tester.widget<AbraHtmlWelcome>(htmlWelcome).onSignIn();
      await settle(tester);
      expect(locationOf(tester), PortalRoutes.signIn);
      final uri = containerOf(
        tester,
      ).read(portalRouterProvider).routerDelegate.currentConfiguration.uri;
      expect(
        uri.queryParameters[PortalRoutes.fromParameter],
        '/company-profile',
      );
    });

    testWidgets('"Skip" on the page also goes to sign-in', (tester) async {
      final app = TestPortal(FakeBackend(Persona.owner));
      await app.pump(tester, passWelcome: false, size: const Size(420, 860));
      final page = tester.widget<AbraHtmlWelcome>(htmlWelcome);
      (page.onSkip ?? page.onSignIn)();
      await settle(tester);
      expect(locationOf(tester), PortalRoutes.signIn);
    });

    testWidgets('a stored session skips the welcome and the welcome back', (
      tester,
    ) async {
      final backend = FakeBackend(Persona.owner);
      final app = TestPortal(backend, stored: storedSession);
      await app.pump(tester, passWelcome: false);
      expect(find.byType(PortalWelcomeScreen), findsNothing);
      expect(locationOf(tester), isNot(PortalRoutes.welcome));
      expect(find.byType(AbraWelcomeBackSplash), findsNothing);
    });

    test('signed in, the welcome page leads into the portal', () {
      const signedOut = AccessState(AccessLevel.signedOut);
      expect(
        PortalRouteGuard.redirect(access: signedOut, path: '/company-profile'),
        '/welcome?from=%2Fcompany-profile',
      );
      expect(
        PortalRouteGuard.redirect(
          access: signedOut,
          path: PortalRoutes.welcome,
        ),
        isNull,
      );
      expect(
        PortalRouteGuard.redirect(access: signedOut, path: PortalRoutes.signIn),
        isNull,
      );
    });
  });

  group('welcome back', () {
    testWidgets('after signing in: the name and the operator\'s real numbers '
        'from the dashboard, then the portal', (tester) async {
      final backend = FakeBackend(Persona.owner);
      backend.overrides['GET client/dashboard'] = (_) =>
          dashboard(<(String, num)>[
            ('bookingsToday', 14),
            ('upcomingTrips', 6),
            ('activeBuses', 3),
            ('earnings7d', 990000),
          ]);
      final app = TestPortal(backend);
      await app.pump(tester);
      await signInAndPause(tester);

      expect(find.text('Welcome back, Omar Operator'), findsOneWidget);
      final splash = find.byType(AbraWelcomeBackSplash);
      for (final (label, value) in const [
        ('Bookings today', '14'),
        ('Upcoming trips', '6'),
        ('Active buses', '3'),
      ]) {
        expect(
          find.descendant(of: splash, matching: find.text(label)),
          findsOneWidget,
        );
        expect(
          find.descendant(of: splash, matching: find.text(value)),
          findsOneWidget,
        );
      }
      await settle(tester);
      expect(find.byType(AbraWelcomeBackSplash), findsNothing);
    });

    testWidgets('numbers the dashboard does not give are left out', (
      tester,
    ) async {
      final backend = FakeBackend(Persona.owner);
      backend.overrides['GET client/dashboard'] = (_) =>
          dashboard(<(String, num)>[('bookingsToday', 2)]);
      final app = TestPortal(backend);
      await app.pump(tester);
      await signInAndPause(tester);

      final splash = find.byType(AbraWelcomeBackSplash);
      expect(
        find.descendant(of: splash, matching: find.text('Bookings today')),
        findsOneWidget,
      );
      expect(
        find.descendant(of: splash, matching: find.text('Upcoming trips')),
        findsNothing,
      );
      expect(
        find.descendant(of: splash, matching: find.text('Active buses')),
        findsNothing,
      );
      await settle(tester);
    });
  });
}
