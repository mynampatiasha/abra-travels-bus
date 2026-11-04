import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:driver_app/features/sos/sos_driver_screen.dart';

void main() {
  testWidgets('SosDriverSheet renders category options and submit button', (WidgetTester tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: SosDriverSheet(tripId: 'test-trip-123'),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Emergency SOS'), findsOneWidget);
    expect(find.text('Accident'), findsOneWidget);
    expect(find.text('Breakdown'), findsOneWidget);
    expect(find.text('Medical emergency'), findsOneWidget);
    expect(find.text('Threat or fight'), findsOneWidget);
    expect(find.text('Send SOS'), findsOneWidget);
  });
}
