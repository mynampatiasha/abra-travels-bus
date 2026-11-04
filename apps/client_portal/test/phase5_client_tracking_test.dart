import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:client_portal/features/live/client_live_tracking_screen.dart';

void main() {
  testWidgets('ClientLiveTrackingScreen displays section title and running fleet', (WidgetTester tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: ClientLiveTrackingScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Live buses and safety'), findsOneWidget);
    expect(find.text('Where your running buses are, and any SOS from passengers.'), findsOneWidget);
  });
}
