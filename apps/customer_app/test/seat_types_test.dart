import 'package:customer_app/core/ui/seat_tile.dart';
import 'package:customer_app/features/booking/models/seat_models.dart';
import 'package:customer_app/features/booking/widgets/seat_grid.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_localization/shared_localization.dart';

import 'support/test_app.dart' show englishTranslations;

void main() {
  Widget wrap(Widget child) {
    final config = AbraLocaleConfig();
    return MaterialApp(
      supportedLocales: config.supportedLocales,
      localizationsDelegates: <LocalizationsDelegate<Object?>>[
        AbraLocalizationsDelegate(config: config, source: englishTranslations),
        ...GlobalMaterialLocalizations.delegates,
      ],
      home: Scaffold(
        body: Center(child: SizedBox(width: 400, height: 600, child: child)),
      ),
    );
  }

  testWidgets('seater and sleeper seats drawn with distinct shapes and dimensions', (tester) async {
    final mixedSeats = <Seat>[
      const Seat(
        id: '1A',
        deck: SeatDeck.lower,
        row: 0,
        column: 0,
        status: SeatStatus.available,
        farePaise: 80000,
        placeType: SeatPlaceType.seat,
      ),
      const Seat(
        id: 'B1',
        deck: SeatDeck.lower,
        row: 1,
        column: 0,
        status: SeatStatus.available,
        farePaise: 120000,
        placeType: SeatPlaceType.sleeper,
      ),
    ];

    final seatMap = SeatMap(kind: SeatLayoutKind.sleeper, seats: mixedSeats);

    await tester.pumpWidget(
      wrap(
        SeatGrid(
          map: seatMap,
          deck: SeatDeck.lower,
          chosenIds: const [],
          currencyCode: 'INR',
          onSeatTap: (_) {},
        ),
      ),
    );
    await tester.pumpAndSettle();

    final tiles = tester.widgetList<SeatTile>(find.byType(SeatTile)).toList();
    expect(tiles, hasLength(2));

    final seaterTile = tiles.firstWhere((t) => t.id == '1A');
    final sleeperTile = tiles.firstWhere((t) => t.id == 'B1');

    // Seater must have seat shape; sleeper must have berth shape
    expect(seaterTile.shape, SeatTileShape.seat);
    expect(sleeperTile.shape, SeatTileShape.berth);

    // Sleeper berth width must be larger than standard seater width
    expect(sleeperTile.width, greaterThan(seaterTile.width));
  });

  testWidgets('seat filter dims non-matching place types', (tester) async {
    final mixedSeats = <Seat>[
      const Seat(
        id: '1A',
        deck: SeatDeck.lower,
        row: 0,
        column: 0,
        status: SeatStatus.available,
        farePaise: 80000,
        placeType: SeatPlaceType.seat,
      ),
      const Seat(
        id: 'B1',
        deck: SeatDeck.lower,
        row: 1,
        column: 0,
        status: SeatStatus.available,
        farePaise: 120000,
        placeType: SeatPlaceType.sleeper,
      ),
    ];

    final seatMap = SeatMap(kind: SeatLayoutKind.sleeper, seats: mixedSeats);

    await tester.pumpWidget(
      wrap(
        SeatGrid(
          map: seatMap,
          deck: SeatDeck.lower,
          chosenIds: const [],
          currencyCode: 'INR',
          onSeatTap: (_) {},
          filterPlaceType: SeatPlaceType.sleeper,
        ),
      ),
    );
    await tester.pumpAndSettle();

    // Seater should be dimmed with Opacity
    expect(find.byType(Opacity), findsOneWidget);
  });
}
