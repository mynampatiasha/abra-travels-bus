import 'package:customer_app/features/my_trips/controllers/trips_controller.dart';
import 'package:customer_app/features/my_trips/models/trip_models.dart';
import 'package:customer_app/features/my_trips/refund_status_screen.dart';
import 'package:customer_app/features/my_trips/repositories/trips_repository.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_ui/shared_ui.dart';

import 'my_trips_api_test.dart' show trip;
import 'support/test_app.dart' show englishTranslations;

void main() {
  final now = DateTime.utc(2026, 11, 5);

  Widget testScreen(Booking booking) {
    final config = AbraLocaleConfig();
    return ProviderScope(
      overrides: [
        bookingProvider('b1').overrideWith((ref) => Future.value(booking)),
      ],
      child: MaterialApp(
        supportedLocales: config.supportedLocales,
        localizationsDelegates: <LocalizationsDelegate<Object?>>[
          AbraLocalizationsDelegate(config: config, source: englishTranslations),
          ...GlobalMaterialLocalizations.delegates,
        ],
        home: const RefundStatusScreen(bookingId: 'b1'),
      ),
    );
  }

  testWidgets('refund screen not blank when refund is processing', (tester) async {
    final booking = myTripFromJson(
      trip(
        status: 'PARTIALLY_CANCELLED',
        cancelled: const <String>['2'],
        refunds: <Map<String, Object?>>[
          <String, Object?>{
            'status': 'PROCESSING',
            'amountPaise': 67500,
            'seatIds': <Object?>['2'],
            'requestedAt': '2026-11-04T11:00:00.000Z',
          },
        ],
      ),
      now,
    );

    await tester.pumpWidget(testScreen(booking));
    await tester.pumpAndSettle();

    expect(find.byType(RefundStatusScreen), findsOneWidget);
    expect(find.text('Refund status'), findsOneWidget);
    // Screen must not be blank: has card and refund amount details
    expect(find.byType(AbraCard), findsWidgets);
    expect(find.textContaining('675'), findsWidgets);
  });

  testWidgets('refund screen not blank when refund is null (0% non-refundable or pending)', (tester) async {
    final booking = myTripFromJson(
      trip(
        status: 'CANCELLED',
        cancelled: const <String>['1', '2'],
        refunds: const <Map<String, Object?>>[], // No refund record
      ),
      now,
    );

    await tester.pumpWidget(testScreen(booking));
    await tester.pumpAndSettle();

    expect(find.byType(RefundStatusScreen), findsOneWidget);
    expect(find.text('Refund status'), findsWidgets);
    // Must render the no-refund / processing card, not be blank
    expect(find.byType(AbraCard), findsOneWidget);
    expect(find.byIcon(Icons.hourglass_empty_rounded), findsOneWidget);
    expect(find.byType(FilledButton), findsWidgets);
  });
}
