import 'package:admin_app/app/providers.dart';
import 'package:admin_app/features/welcome/admin_welcome_screen.dart';
import 'package:admin_app/routing/admin_route_guard.dart';
import 'package:admin_app/routing/admin_router.dart';
import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_authentication/shared_authentication.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

import 'support/test_admin.dart';

Finder field(String label) => find.widgetWithText(TextField, label);

const storedSession = <String, String>{
  AuthTokenStore.accessTokenKey: 'access-1',
  AuthTokenStore.refreshTokenKey: 'session-1.refresh-1',
  AuthTokenStore.sessionIdKey: 'session-1',
};

String locationOf(WidgetTester tester) => containerOf(
  tester,
).read(adminRouterProvider).routerDelegate.currentConfiguration.uri.path;

Uri uriOf(WidgetTester tester) => containerOf(
  tester,
).read(adminRouterProvider).routerDelegate.currentConfiguration.uri;

FakeResponse dashboard({num? bookings, num? kyc, num? sos}) =>
    FakeResponse.ok(<String, Object?>{
      'cards': <Object?>[
        if (bookings != null)
          <String, Object?>{
            'key': 'bookings',
            'value': bookings,
            'unit': 'count',
          },
      ],
      'attention': <Object?>[
        if (kyc != null) <String, Object?>{'key': 'kyc', 'count': kyc},
        if (sos != null) <String, Object?>{'key': 'sos', 'count': sos},
      ],
    });

/// Signs in from the sign-in page, and stops while the "welcome back"
/// screen is up.
Future<void> signInAndPause(WidgetTester tester) async {
  await tester.enterText(field('Email'), 'staff@example.com');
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
    testWidgets('signed out, the app opens on the welcome page', (
      tester,
    ) async {
      final app = TestAdmin(FakeBackend(Persona.superAdmin));
      await app.pump(tester, passWelcome: false);

      expect(locationOf(tester), AdminRoutes.welcome);
      expect(find.byType(AdminWelcomeScreen), findsOneWidget);
      expect(
        find.text('Every operator.\nEvery booking.\nOne clear view.'),
        findsOneWidget,
      );
      expect(find.text('Take the tour'), findsOneWidget);
      expect(find.text('What you can do'), findsOneWidget);
    });

    testWidgets('"Sign in" goes to sign-in, keeping the section asked for', (
      tester,
    ) async {
      final app = TestAdmin(FakeBackend(Persona.superAdmin));
      await app.pump(tester, passWelcome: false);
      await open(tester, AdminRoutes.reviews);
      expect(locationOf(tester), AdminRoutes.welcome);

      await tester.tap(find.text('Sign in'));
      await settle(tester);
      expect(locationOf(tester), AdminRoutes.signIn);
      expect(
        uriOf(tester).queryParameters[AdminRoutes.fromParameter],
        AdminRoutes.reviews,
      );
    });

    testWidgets('the tour: five admin steps, Next, Back, Skip', (tester) async {
      final app = TestAdmin(FakeBackend(Persona.superAdmin));
      await app.pump(tester, passWelcome: false, size: const Size(420, 860));
      await tester.tap(find.text('Take the tour'));
      await settle(tester);

      const titles = <String>[
        'Approve operators and buses',
        'Bookings, payments and refunds',
        'Commission and payouts',
        'Safety, SOS and support',
        'Staff roles and reports',
      ];
      for (var i = 0; i < titles.length; i++) {
        expect(find.text(titles[i]), findsOneWidget);
        expect(find.text('Step ${i + 1} of 5'), findsOneWidget);
        if (i < titles.length - 1) {
          await tester.tap(find.text('Next'));
          await settle(tester);
        }
      }
      expect(find.textContaining('welcome'), findsNothing);
      await tester.tap(find.text('Back'));
      await settle(tester);
      expect(find.text('Safety, SOS and support'), findsOneWidget);
      await tester.tap(find.text('Skip'));
      await settle(tester);
      expect(locationOf(tester), AdminRoutes.signIn);
    });

    testWidgets('a stored session skips the welcome and the welcome back', (
      tester,
    ) async {
      final app = TestAdmin(
        FakeBackend(Persona.superAdmin),
        stored: storedSession,
      );
      await app.pump(tester, passWelcome: false);
      expect(find.byType(AdminWelcomeScreen), findsNothing);
      expect(locationOf(tester), isNot(AdminRoutes.welcome));
      expect(find.byType(AbraWelcomeBackSplash), findsNothing);
    });

    test('signed out, every section leads to the welcome page first', () {
      const signedOut = AccessState(AccessLevel.signedOut);
      expect(
        AdminRouteGuard.redirect(access: signedOut, path: AdminRoutes.reviews),
        '/welcome?from=%2Freviews',
      );
      for (final path in [AdminRoutes.welcome, AdminRoutes.signIn]) {
        expect(AdminRouteGuard.redirect(access: signedOut, path: path), isNull);
      }
    });
  });

  group('welcome back', () {
    testWidgets('after signing in: the name and today\'s real numbers from '
        'the dashboard, then the app', (tester) async {
      final backend = FakeBackend(Persona.superAdmin);
      backend.overrides['GET admin/dashboard'] = (_) =>
          dashboard(bookings: 42, kyc: 5, sos: 1);
      final app = TestAdmin(backend);
      await app.pump(tester);
      await signInAndPause(tester);

      final splash = find.byType(AbraWelcomeBackSplash);
      expect(find.text('Welcome back, Asha Admin'), findsOneWidget);
      for (final (label, value) in const [
        ('Bookings today', '42'),
        ('KYC waiting for review', '5'),
        ('Open SOS alerts', '1'),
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
      final asked = app.adapter.requests.where(
        (r) => r.path == 'admin/dashboard',
      );
      expect(asked.first.options.queryParameters['range'], 'today');
      await settle(tester);
      expect(find.byType(AbraWelcomeBackSplash), findsNothing);
    });

    testWidgets('a number the dashboard does not give is left out', (
      tester,
    ) async {
      final backend = FakeBackend(Persona.superAdmin);
      backend.overrides['GET admin/dashboard'] = (_) => dashboard(kyc: 3);
      final app = TestAdmin(backend);
      await app.pump(tester);
      await signInAndPause(tester);

      final splash = find.byType(AbraWelcomeBackSplash);
      expect(
        find.descendant(
          of: splash,
          matching: find.text('KYC waiting for review'),
        ),
        findsOneWidget,
      );
      expect(
        find.descendant(of: splash, matching: find.text('Bookings today')),
        findsNothing,
      );
      expect(
        find.descendant(of: splash, matching: find.text('Open SOS alerts')),
        findsNothing,
      );
      await settle(tester);
    });
  });
}
