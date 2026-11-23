import 'package:customer_app/features/discovery/controllers/search_form_controller.dart';
import 'package:customer_app/features/home/widgets/popular_routes_section.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/test_app.dart';

void main() {
  PopularRoute route() => PopularRoute.fromJson(<String, Object?>{
    'slug': 'bengaluru-to-mysuru',
    'name': 'Bengaluru to Mysuru',
    'origin': 'Bengaluru',
    'destination': 'Mysuru',
    'originCityId': 'city-blr',
    'destinationCityId': 'city-mys',
    'distanceKm': 145,
    'durationHours': 3.5,
    'busesThisWeek': 4,
    'minFarePaise': 49500,
  });

  testWidgets('Home lists the popular routes the server sends; a tap fills the search', (tester) async {
    final app = TestApp(popularRoutes: FakePopularRoutesRepository(<PopularRoute>[route()]));
    await app.pump(tester, size: const Size(400, 2400));
    expect(find.text('Popular routes'), findsOneWidget);
    expect(find.textContaining('Not connected yet'), findsNothing);
    final chip = find.byKey(const Key('popular-route-city-blr-city-mys'));
    expect(chip, findsOneWidget);
    expect(find.descendant(of: chip, matching: find.textContaining('Mysuru')), findsOneWidget);
    expect(find.descendant(of: chip, matching: find.textContaining('495')), findsOneWidget);

    await tester.ensureVisible(chip);
    await tester.tap(chip);
    await tester.pumpAndSettle();
    final form = ProviderScope.containerOf(tester.element(chip)).read(searchFormControllerProvider);
    expect(form.from?.id, 'city-blr');
    expect(form.to?.id, 'city-mys');
  });

  testWidgets('Home hides Popular routes when there are none', (tester) async {
    final app = TestApp();
    await app.pump(tester, size: const Size(400, 2400));
    expect(find.text('Popular routes'), findsNothing);
    expect(find.textContaining('Not connected yet'), findsNothing);
  });
}
