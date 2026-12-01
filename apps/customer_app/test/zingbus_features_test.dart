import 'package:customer_app/app/providers.dart';
import 'package:customer_app/features/authentication/otp_code_boxes.dart';
import 'package:customer_app/features/authentication/welcome_offer_banner.dart';
import 'package:customer_app/features/discovery/controllers/trip_search_controller.dart';
import 'package:customer_app/features/discovery/models/discovery_models.dart';
import 'package:customer_app/features/discovery/widgets/filter_sheet.dart';
import 'package:customer_app/features/ratings/rating_form_screen.dart';
import 'package:customer_app/features/ratings/rating_repository.dart';
import 'package:customer_app/routing/app_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_app.dart';

void main() {
  group('Customer Zingbus features', () {
    testWidgets('WelcomeOfferBanner shows active offer and hides when null', (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          child: MaterialApp(
            localizationsDelegates: [
              AbraLocalizationsDelegate(
                config: AbraLocaleConfig(),
                source: englishTranslations,
              ),
              ...GlobalMaterialLocalizations.delegates,
            ],
            home: const Scaffold(
              body: Column(
                children: [
                  WelcomeOfferBanner(
                    overrideOffer: WelcomeOffer(
                      couponId: 'c1',
                      code: 'WELCOME100',
                      title: 'First ride special',
                      description: 'Flat ₹100 off',
                      offerText: 'Flat ₹100 off',
                      discountType: 'FLAT',
                      value: 10000,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('welcome-offer-banner')), findsOneWidget);
      expect(find.text('Flat ₹100 off'), findsOneWidget);
      expect(find.text('WELCOME100'), findsOneWidget);

      await tester.pumpWidget(
        ProviderScope(
          key: UniqueKey(),
          overrides: [
            welcomeOfferProvider.overrideWith((_) async => null),
          ],
          child: const MaterialApp(
            home: Scaffold(body: WelcomeOfferBanner()),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('welcome-offer-banner')), findsNothing);
    });

    testWidgets('OtpCodeBoxes auto-advances on typing and supports pasting 6 digits', (tester) async {
      var latest = '';
      var completed = '';
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: OtpCodeBoxes(
              onChanged: (v) => latest = v,
              onCompleted: (v) => completed = v,
            ),
          ),
        ),
      );

      for (var i = 0; i < 6; i++) {
        expect(find.byKey(Key('otp-digit-$i')), findsOneWidget);
      }

      // Single digit auto-advances to digit 1
      await tester.enterText(find.byKey(const Key('otp-digit-0')), '4');
      await tester.pump();
      expect(latest, '4');

      // Pasting 6 digits distributes into all 6 boxes and triggers onCompleted
      await tester.enterText(find.byKey(const Key('otp-digit-0')), '123456');
      await tester.pump();
      expect(completed, '123456');
      for (var i = 0; i < 6; i++) {
        final field = tester.widget<TextField>(find.byKey(Key('otp-digit-$i')));
        expect(field.controller?.text, '${i + 1}');
      }
    });

    testWidgets('Login screen displays welcome offer banner, +91 prefix, Get OTP and 00:30 resend countdown', (tester) async {
      final app = TestApp(
        stubWelcomeOffer: false,
        handler: (request) async {
          if (request.path == 'offers/welcome') {
            return FakeResponse.ok(<String, Object?>{
              'couponId': 'c1',
              'code': 'FIRST100',
              'title': 'New customer offer',
              'description': 'Flat ₹100 off',
              'offerText': 'Flat ₹100 off',
              'discountType': 'FLAT',
              'value': 10000,
            });
          }
          if (request.path == 'auth/otp/send') {
            return otpSentResponse(resendAfterSeconds: 30);
          }
          return FakeResponse.error(404, 'NOT_FOUND');
        },
      );

      await app.pump(tester);
      final element = tester.element(find.byType(Navigator).first);
      GoRouter.of(element).go(AppRoutes.login);
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('welcome-offer-banner')), findsOneWidget);
      expect(find.text('Log in or sign up'), findsWidgets);
      expect(find.text('+91 '), findsOneWidget);
      expect(find.text('Get OTP'), findsOneWidget);

      await tester.enterText(find.byType(TextField).first, '9876543210');
      await tester.ensureVisible(find.text('Get OTP'));
      await tester.tap(find.text('Get OTP'));
      await tester.pumpAndSettle();

      expect(find.text('Resend OTP in 00:30'), findsOneWidget);
      for (var i = 0; i < 6; i++) {
        expect(find.byKey(Key('otp-digit-$i')), findsOneWidget);
      }

      await tester.pump(const Duration(seconds: 30));
      expect(find.text('Resend code'), findsOneWidget);

      await tester.ensureVisible(find.text('Change number'));
      await tester.tap(find.text('Change number'));
      await tester.pumpAndSettle();
      expect(find.text('Get OTP'), findsOneWidget);
    });

    testWidgets('Filter & Sorting sheet shows sort, seat types, single seats, boarding View N more and returns selection', (tester) async {
      final app = TestApp();
      const criteria = TripSearchCriteria(
        fromCityId: 'c1',
        toCityId: 'c2',
        date: '2026-12-01',
      );
      final options = SearchFilterOptions(
        total: 5,
        busTypes: const [FilterOption(key: 'AC_SLEEPER', label: 'AC Sleeper', count: 3)],
        seatTypes: const [
          FilterOption(key: 'SEATER', label: 'SEATER', count: 2),
          FilterOption(key: 'SLEEPER', label: 'SLEEPER', count: 3),
        ],
        operators: const [],
        boardingPoints: const [
          FilterOption(key: 'bp1', label: 'Ameerpet', count: 2),
          FilterOption(key: 'bp2', label: 'Kukatpally', count: 2),
          FilterOption(key: 'bp3', label: 'Miyapur', count: 1),
          FilterOption(key: 'bp4', label: 'Madhapur', count: 1),
          FilterOption(key: 'bp5', label: 'Gachibowli', count: 1),
        ],
        droppingPoints: const [
          FilterOption(key: 'dp1', label: 'Majestic', count: 3),
        ],
        amenities: const [],
        departureWindows: const [
          FilterOption(key: '18-24', label: '18-24', count: 3),
        ],
        arrivalWindows: const [
          FilterOption(key: '06-12', label: '06-12', count: 3),
        ],
      );

      TripFilterResult? result;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            appDependenciesProvider.overrideWithValue(app.dependencies),
            searchFilterOptionsProvider(criteria).overrideWith((_) async => options),
          ],
          child: MaterialApp(
            localizationsDelegates: [
              AbraLocalizationsDelegate(
                config: AbraLocaleConfig(),
                source: englishTranslations,
              ),
              ...GlobalMaterialLocalizations.delegates,
            ],
            supportedLocales: const [Locale('en')],
            home: Builder(
              builder: (context) => Scaffold(
                body: Center(
                  child: ElevatedButton(
                    onPressed: () async {
                      result = await showTripFilterSheet(
                        context,
                        criteria: criteria,
                        current: TripFilters.none,
                      );
                    },
                    child: const Text('Open'),
                  ),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Open'));
      await tester.pumpAndSettle();

      expect(find.text('Filter & Sorting'), findsOneWidget);
      expect(find.text('Cheapest first'), findsOneWidget);
      expect(find.text('Fastest first'), findsOneWidget);
      expect(find.text('Early departure'), findsOneWidget);
      expect(find.text('Late departure'), findsOneWidget);
      expect(find.text('Show me single seats'), findsOneWidget);

      await tester.scrollUntilVisible(
        find.byKey(const Key('boarding-view-more')),
        180,
        scrollable: find.byType(Scrollable).last,
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('View 1 more'), findsOneWidget);

      await tester.tap(find.byKey(const Key('boarding-view-more')));
      await tester.pumpAndSettle();
      expect(find.textContaining('Gachibowli'), findsOneWidget);

      await tester.scrollUntilVisible(
        find.byKey(const Key('sort-option-FARE_LOWEST')),
        -200,
        scrollable: find.byType(Scrollable).last,
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('sort-option-FARE_LOWEST')));
      await tester.tap(find.byKey(const Key('seat-type-SLEEPER')));
      await tester.ensureVisible(find.byKey(const Key('filter-single-seats')));
      await tester.tap(find.byKey(const Key('filter-single-seats')));
      await tester.pumpAndSettle();

      expect(find.text('Apply (2)'), findsOneWidget);
      await tester.tap(find.byKey(const Key('filter-apply-button')));
      await tester.pumpAndSettle();

      expect(result, isNotNull);
      expect(result!.sort, TripSort.fareLowest);
      expect(result!.filters.seatTypes, {'SLEEPER'});
      expect(result!.filters.singleSeatsOnly, isTrue);
    });

    testWidgets('RatingFormBody validates stars, submits tags and comment, and supports editing', (tester) async {
      Map<String, Object?>? postedBody;
      final app = TestApp(
        stored: storedSession,
        handler: (request) async {
          if (request.method == 'POST' && request.path == 'bookings/b1/rating') {
            postedBody = request.body as Map<String, Object?>?;
            return FakeResponse.ok(<String, Object?>{
              'id': 'rat1',
              'bookingId': 'b1',
              'pnr': 'ABR9Z4K1PQ',
              'routeName': 'Hyderabad to Bengaluru',
              'operatorName': 'Sunrise Coaches',
              'stars': 5,
              'tags': <String>['CLEANLINESS', 'PUNCTUALITY'],
              'comment': 'Smooth journey',
              'canEdit': true,
            });
          }
          return FakeResponse.error(404, 'NOT_FOUND');
        },
      );

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            appDependenciesProvider.overrideWithValue(app.dependencies),
          ],
          child: MaterialApp(
            localizationsDelegates: [
              AbraLocalizationsDelegate(
                config: AbraLocaleConfig(),
                source: englishTranslations,
              ),
              ...GlobalMaterialLocalizations.delegates,
            ],
            supportedLocales: const [Locale('en')],
            home: const Scaffold(
              body: RatingFormBody(
                bookingId: 'b1',
                state: CustomerBookingRatingState(
                  canRate: true,
                  canEdit: false,
                  routeName: 'Hyderabad to Bengaluru',
                  operatorName: 'Sunrise Coaches',
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Submitting without stars shows validation
      await tester.ensureVisible(find.byKey(const Key('rating-submit-button')));
      await tester.tap(find.byKey(const Key('rating-submit-button')));
      await tester.pumpAndSettle();
      expect(find.text('Select a star rating from 1 to 5'), findsOneWidget);

      await tester.ensureVisible(find.byKey(const Key('rating-star-5')));
      await tester.tap(find.byKey(const Key('rating-star-5')));
      await tester.ensureVisible(find.byKey(const Key('rating-tag-CLEANLINESS')));
      await tester.tap(find.byKey(const Key('rating-tag-CLEANLINESS')));
      await tester.ensureVisible(find.byKey(const Key('rating-tag-PUNCTUALITY')));
      await tester.tap(find.byKey(const Key('rating-tag-PUNCTUALITY')));
      await tester.ensureVisible(find.byKey(const Key('rating-comment-field')));
      await tester.enterText(
        find.byKey(const Key('rating-comment-field')),
        'Smooth journey',
      );
      await tester.ensureVisible(find.byKey(const Key('rating-submit-button')));
      await tester.tap(find.byKey(const Key('rating-submit-button')));
      await tester.pumpAndSettle();

      expect(postedBody, <String, Object?>{
        'stars': 5,
        'tags': <String>['CLEANLINESS', 'PUNCTUALITY'],
        'comment': 'Smooth journey',
      });
    });
  });
}
