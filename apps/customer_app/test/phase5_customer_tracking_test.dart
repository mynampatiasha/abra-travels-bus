import 'package:customer_app/routing/customer_router.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/test_app.dart';

void main() {
  testWidgets('Women safety route displays emergency helplines', (WidgetTester tester) async {
    final app = TestApp();
    await app.pump(tester);

    ProviderScope.containerOf(
      tester.element(find.byType(MaterialApp)),
    ).read(customerRouterProvider).go('/booking/test-booking-1/safety');

    for (var i = 0; i < 6; i++) {
      await tester.pump(const Duration(milliseconds: 30));
    }
    await tester.pumpAndSettle();

    expect(find.text('112'), findsWidgets);
    expect(find.text('1091'), findsWidgets);
    expect(find.text('108'), findsWidgets);
  });
}
