import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:admin_app/features/safety/admin_sos_page.dart';

void main() {
  testWidgets('AdminSosPage displays SOS board title and description', (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    addTearDown(tester.view.resetPhysicalSize);

    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(
          home: Scaffold(
            body: AdminSosPage(),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('SOS board'), findsWidgets);
    expect(find.text('Alerts customers sent from the app. Act on the newest first.'), findsOneWidget);
  });
}
