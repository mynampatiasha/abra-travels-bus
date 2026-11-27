import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:driver_app/app/driver_app.dart';
import 'package:driver_app/app/providers.dart';
import 'package:shared_storage/shared_storage.dart';

/// A phone with no stored sign-in.
final _nobodySignedIn = [
  driverSecureStoreProvider.overrideWithValue(InMemorySecureStore()),
];

void main() {
  testWidgets('DriverApp basic smoke test', (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(overrides: _nobodySignedIn, child: const DriverApp()),
    );
    await tester.pumpAndSettle();
    expect(find.byType(DriverApp), findsOneWidget);
  });

  testWidgets('a visitor who has not signed in lands on the welcome page, then sign-in, not the home', (tester) async {
    await tester.pumpWidget(ProviderScope(overrides: _nobodySignedIn, child: const DriverApp()));
    await tester.pumpAndSettle();
    expect(find.text('Take the tour'), findsOneWidget);
    expect(find.text('Hello, Driver'), findsNothing);
    await tester.ensureVisible(find.text('Sign in'));
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
    expect(find.text('Driver Login'), findsOneWidget);
    expect(find.text('Hello, Driver'), findsNothing);
  });

  testWidgets('sign-in asks for the mobile number and the password, and shows no verification-code link', (tester) async {
    await tester.pumpWidget(ProviderScope(overrides: _nobodySignedIn, child: const DriverApp()));
    await tester.pumpAndSettle();
    // The welcome page scrolls: on a short window Sign in is under the hero logo
    await tester.ensureVisible(find.text('Sign in'));
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
    expect(find.text('Mobile Number'), findsOneWidget);
    expect(find.text('Password'), findsOneWidget);
    expect(find.text('Sign in'), findsOneWidget);
    expect(find.text('Sign in with a verification code instead'), findsNothing);
    expect(find.text('Send Verification Code'), findsNothing);
    expect(find.byType(TextField), findsNWidgets(2));
  });
}
