import 'package:customer_app/features/home/widgets/home_offers_slider.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_ui/shared_ui.dart';

import 'support/test_app.dart';

void main() {
  HomeOffer offer(String code, {String title = 'Weekend special'}) => HomeOffer.fromJson(<String, Object?>{
    'code': code,
    'title': title,
    'description': '10% off up to Rs 200',
    'validTill': DateTime.now().add(const Duration(days: 20)).toUtc().toIso8601String(),
    'terms': <String>['One use for each customer'],
  });

  testWidgets('Home shows the offers the server sends, with the code to copy', (tester) async {
    final app = TestApp(
      homeOffers: FakeHomeOffersRepository(<HomeOffer>[offer('FESTIVE10'), offer('NEWUSER50', title: 'First trip')]),
    );
    await app.pump(tester, size: const Size(400, 2400));
    expect(find.text('FESTIVE10'), findsOneWidget);
    expect(find.text('NEWUSER50'), findsOneWidget);
    expect(find.text('Weekend special'), findsOneWidget);
    expect(find.textContaining('built in Phase 3'), findsNothing);
  });

  testWidgets('Home offers have WhatsApp next to the code, with the code and the offer written', (tester) async {
    final opened = <Uri>[];
    AbraShare.opener = (uri) async {
      opened.add(uri);
      return true;
    };
    final app = TestApp(homeOffers: FakeHomeOffersRepository(<HomeOffer>[offer('FESTIVE10')]));
    await app.pump(tester, size: const Size(400, 2400));
    final whatsApp = find.byKey(const Key('home-offer-FESTIVE10-whatsapp'));
    await tester.ensureVisible(whatsApp);
    await tester.tap(whatsApp);
    await tester.pumpAndSettle();
    expect(
      opened.single.toString(),
      'https://wa.me/?text=Use%20code%20FESTIVE10%20on%20Abra%20Travels%20to%20get%2010%25%20off%20up%20to%20Rs%20200.',
    );
    expect(tester.getSize(whatsApp).height, greaterThanOrEqualTo(48));
  });

  testWidgets('Home hides the Offers row when there are no offers', (tester) async {
    final app = TestApp();
    await app.pump(tester, size: const Size(400, 2400));
    expect(find.byType(OfferCard), findsNothing);
    expect(find.text('Offers'), findsNothing);
  });

  test('an offer without a date has no "valid till" text', () {
    final bare = HomeOffer.fromJson(<String, Object?>{'code': 'X', 'title': 'T', 'validTill': 'not a date'});
    expect(bare.validTillText('en'), '');
    expect(bare.terms, isEmpty);
  });
}
