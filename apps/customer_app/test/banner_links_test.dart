// Every kind of Home banner link opens a real screen: no tap ever shows the
// "Not available yet" screen.
import 'package:customer_app/features/home/home_banner_carousel.dart';
import 'package:customer_app/features/home/home_banners_repository.dart';
import 'package:customer_app/features/notifications/models/notification_models.dart';
import 'package:customer_app/features/notifications/notifications_offers_screen.dart';
import 'package:customer_app/features/notifications/repositories/notifications_repositories.dart';
import 'package:customer_app/features/unavailable/feature_unavailable_screen.dart';
import 'package:customer_app/routing/app_routes.dart';
import 'package:customer_app/routing/customer_router.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import 'support/fake_home_banners.dart';
import 'support/test_app.dart';

const bengaluruId = '66f0c0ffee00000000000001';
const mysuruId = '66f0c0ffee00000000000002';

class _Offers implements OffersRepository {
  const _Offers(this._offers);

  final List<Offer> _offers;

  @override
  Future<List<Offer>> offers() async => _offers;

  @override
  Future<List<OfferBanner>> banners() async => const <OfferBanner>[];
}

final _monsoon = Offer(
  code: 'MONSOON',
  id: '66f0c0ffee0000000000c001',
  description: 'Rs 100 off',
  validTill: DateTime(2099, 12, 31),
  terms: const <String>['One use for each customer.'],
);
final _summer = Offer(
  code: 'SUMMER',
  id: '66f0c0ffee0000000000c002',
  description: 'Rs 50 off',
  validTill: DateTime(2099, 12, 31),
  terms: const <String>[],
);
final _ended = Offer(
  code: 'OLDDEAL',
  description: 'Rs 10 off',
  validTill: DateTime(2001),
  terms: const <String>[],
);

HomeBanner _banner(BannerLinkType type, String value) => HomeBanner(
  id: 'banner-1',
  title: 'Banner title',
  subtitle: 'Banner subtitle',
  buttonText: 'Open it',
  linkType: type,
  linkValue: value,
);

/// The location of the page on top, including pages opened with `push`.
Uri _locationOf(WidgetTester tester) {
  final configuration = ProviderScope.containerOf(
    tester.element(find.byType(MaterialApp)),
  ).read(customerRouterProvider).routerDelegate.currentConfiguration;
  final top = configuration.matches.last;
  return top is ImperativeRouteMatch ? top.matches.uri : configuration.uri;
}

/// Starts the app with one banner on Home and taps its button.
Future<TestApp> _tapBanner(
  WidgetTester tester,
  BannerLinkType type,
  String value, {
  Map<String, String> stored = const <String, String>{},
  Size size = const Size(400, 800),
}) async {
  final app = TestApp(
    stored: stored,
    banners: FakeHomeBannersRepository(<HomeBanner>[_banner(type, value)]),
    extraOverrides: <Override>[
      offersRepositoryProvider.overrideWithValue(
        _Offers(<Offer>[_summer, _monsoon, _ended]),
      ),
    ],
  );
  await app.pump(tester, size: size);
  final button = find.widgetWithText(FilledButton, 'Open it');
  await tester.scrollUntilVisible(
    button,
    300,
    scrollable: find.byType(Scrollable).first,
  );
  // To the top of the view: the bottom navigation bar covers its foot.
  await tester.ensureVisible(button);
  await tester.pumpAndSettle();
  await tester.tap(button);
  await tester.pumpAndSettle();
  return app;
}

void main() {
  group('offer banners', () {
    testWidgets('open the Offers page at the offer named by its code', (
      tester,
    ) async {
      await _tapBanner(tester, BannerLinkType.offer, 'monsoon');
      expect(find.byType(FeatureUnavailableScreen), findsNothing);
      expect(find.byType(OffersScreen), findsOneWidget);
      expect(_locationOf(tester).path, AppRoutes.offers);
      final highlighted = find.byKey(const Key('offer-highlighted'));
      expect(highlighted, findsOneWidget);
      expect(
        find.descendant(of: highlighted, matching: find.text('MONSOON')),
        findsOneWidget,
      );
      expect(find.text('This offer has ended'), findsNothing);
    });

    testWidgets('find the offer by its id too', (tester) async {
      await _tapBanner(
        tester,
        BannerLinkType.offer,
        '66f0c0ffee0000000000c002',
      );
      final highlighted = find.byKey(const Key('offer-highlighted'));
      expect(
        find.descendant(of: highlighted, matching: find.text('SUMMER')),
        findsOneWidget,
      );
    });

    testWidgets('an offer that has ended or is gone opens the Offers page and '
        'says so', (tester) async {
      for (final value in <String>['OLDDEAL', 'NOSUCHCODE']) {
        await _tapBanner(tester, BannerLinkType.offer, value);
        expect(find.byType(FeatureUnavailableScreen), findsNothing);
        expect(find.byType(OffersScreen), findsOneWidget, reason: value);
        expect(find.text('This offer has ended'), findsOneWidget);
        expect(find.byKey(const Key('offer-highlighted')), findsNothing);
      }
    });

    testWidgets('no offer named: just the Offers page', (tester) async {
      await _tapBanner(tester, BannerLinkType.offer, '');
      expect(find.byType(OffersScreen), findsOneWidget);
      expect(_locationOf(tester).toString(), AppRoutes.offers);
      expect(find.text('This offer has ended'), findsNothing);
      expect(find.byKey(const Key('offer-highlighted')), findsNothing);
    });
  });

  group('screen banners', () {
    testWidgets('open each screen the admin can choose', (tester) async {
      for (final (value, path) in const <(String, String)>[
        ('home', AppRoutes.home),
        ('search', AppRoutes.search),
        ('offers', AppRoutes.offers),
        ('my-trips', AppRoutes.myTrips),
        ('notifications', AppRoutes.notifications),
        ('support', AppRoutes.support),
        ('profile', AppRoutes.profile),
        ('language', AppRoutes.language),
      ]) {
        await _tapBanner(
          tester,
          BannerLinkType.screen,
          value,
          stored: storedSession,
        );
        expect(_locationOf(tester).path, path, reason: value);
        expect(find.byType(FeatureUnavailableScreen), findsNothing);
      }
    });

    testWidgets('a screen that is not built, or unknown, opens nothing', (
      tester,
    ) async {
      for (final value in const <String>[
        'settings',
        'women-safety',
        'liveTracking',
        'payment',
        'no-such-screen',
      ]) {
        await _tapBanner(tester, BannerLinkType.screen, value);
        expect(_locationOf(tester).path, AppRoutes.home, reason: value);
        expect(find.byType(FeatureUnavailableScreen), findsNothing);
      }
    });

    test('the list holds only built screens', () {
      expect(
        bannerScreens.values.toSet(),
        <String>{
          AppRoutes.home,
          AppRoutes.myTrips,
          AppRoutes.support,
          AppRoutes.profile,
          AppRoutes.search,
          AppRoutes.language,
          AppRoutes.offers,
          AppRoutes.notifications,
        },
      );
    });
  });

  group('other banners', () {
    testWidgets('a route banner runs the search', (tester) async {
      await _tapBanner(
        tester,
        BannerLinkType.routeSearch,
        '$bengaluruId:$mysuruId',
      );
      expect(_locationOf(tester).path, AppRoutes.searchResults);
      expect(find.byType(FeatureUnavailableScreen), findsNothing);
    });

    testWidgets('a web banner no browser can open says so in place', (
      tester,
    ) async {
      await _tapBanner(tester, BannerLinkType.url, 'https://abra.example/x');
      expect(find.byType(FeatureUnavailableScreen), findsNothing);
      expect(find.text('Could not open the link'), findsOneWidget);
      expect(_locationOf(tester).path, AppRoutes.home);
    });

    testWidgets('an operator banner (no longer offered) opens nothing', (
      tester,
    ) async {
      final app = TestApp(
        banners: FakeHomeBannersRepository(<HomeBanner>[
          HomeBanner(
            id: 'b',
            title: 'Banner title',
            linkType: BannerLinkType.fromWire('OPERATOR'),
            linkValue: '66f0c0ffee0000000000aaaa',
          ),
        ]),
      );
      await app.pump(tester);
      expect(find.byType(FeatureUnavailableScreen), findsNothing);
      expect(BannerLinkType.fromWire('OPERATOR'), BannerLinkType.none);
    });
  });

  testWidgets('wide screens open offer banners the same way', (tester) async {
    await _tapBanner(
      tester,
      BannerLinkType.offer,
      'MONSOON',
      size: const Size(1280, 900),
    );
    expect(find.byType(FeatureUnavailableScreen), findsNothing);
    expect(find.byKey(const Key('offer-highlighted')), findsOneWidget);
  });
}
