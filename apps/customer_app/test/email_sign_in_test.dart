import 'package:customer_app/features/authentication/email_sign_in.dart';
import 'package:customer_app/routing/customer_router.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_app.dart';

void main() {
  late TestApp app;

  Future<void> submit(WidgetTester tester, FakeResponse login) async {
    app = TestApp(
      handler: (request) async => switch (request.path) {
        'auth/login' => login,
        'auth/logout' => FakeResponse.ok(null),
        'me' => currentUserResponse,
        _ => FakeResponse.error(404, 'RESOURCE_NOT_FOUND'),
      },
    );
    await app.pump(tester, size: const Size(400, 800));
    tester.takeException();
    ProviderScope.containerOf(
      tester.element(find.byType(MaterialApp)),
    ).read(customerRouterProvider).go('/login');
    await tester.pumpAndSettle();

    Future<void> press(String label) async {
      await tester.ensureVisible(find.text(label));
      await tester.pumpAndSettle();
      await tester.tap(find.text(label));
      await tester.pumpAndSettle();
    }

    await press('Sign in with email');
    final fields = find.descendant(
      of: find.byType(EmailSignIn),
      matching: find.byType(TextField),
    );
    await tester.enterText(fields.first, ' review@example.com ');
    await tester.enterText(fields.last, 'violet-river-lantern');
    await tester.pumpAndSettle();
    await press('Sign in');
  }

  int requests(String path) =>
      app.adapter.requests.where((r) => r.path == path).length;

  testWidgets('a customer signs in with email and password', (tester) async {
    await submit(tester, signInResponse);
    final body =
        app.adapter.requests.firstWhere((r) => r.path == 'auth/login').body!
            as Map;
    expect(body['identifier'], 'review@example.com');
    expect(find.byType(EmailSignIn), findsNothing);
    expect(requests('auth/logout'), 0);
  });

  testWidgets('a wrong password is said plainly', (tester) async {
    await submit(tester, FakeResponse.error(401, 'INVALID_CREDENTIALS'));
    expect(find.text('The email or password is incorrect.'), findsOneWidget);
    expect(find.byType(EmailSignIn), findsOneWidget);
  });

  testWidgets('an account of another kind is refused and signed out', (
    tester,
  ) async {
    final data = <String, Object?>{
      'tokenType': 'Bearer',
      'accessToken': 'access-1',
      'accessTokenExpiresInSeconds': 900,
      'refreshToken': 'session-1.refresh-1',
      'refreshTokenExpiresAt': '2026-11-01T00:00:00.000Z',
      'sessionId': 'session-1',
      'mfaEnrollmentRequired': false,
      'user': <String, Object?>{...userJson, 'userType': 'STAFF'},
    };
    await submit(tester, FakeResponse.ok(data));
    expect(
      find.text('This account cannot sign in to this app.'),
      findsOneWidget,
    );
    expect(requests('auth/logout'), 1);
    expect(find.byType(EmailSignIn), findsOneWidget);
  });
}
