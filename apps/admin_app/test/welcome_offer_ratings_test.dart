import 'package:admin_app/features/dashboard/insights_api.dart';
import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_admin.dart';

void main() {
  group('Admin Welcome Offer & Ratings', () {
    testWidgets('admin selects and saves a welcome offer coupon', (tester) async {
      final backend = FakeBackend(Persona.superAdmin);
      Object? savedBody;
      backend.overrides['GET admin/coupons'] = (_) => FakeResponse.ok(<Object?>[
            <String, Object?>{
              'id': 'c1',
              'code': 'WELCOME100',
              'title': 'Flat ₹100 welcome discount',
              'description': 'First ride',
              'discountType': 'FLAT',
              'value': 10000,
              'maxDiscountPaise': null,
              'minBookingPaise': 50000,
              'usageLimit': 0,
              'perCustomerLimit': 1,
              'usedCount': 0,
              'fundedBy': 'ABRA',
              'newUsersOnly': true,
              'startsAt': '2026-10-01T00:00:00.000Z',
              'endsAt': '2026-12-31T00:00:00.000Z',
              'status': 'ACTIVE',
            },
          ]);
      backend.overrides['GET admin/welcome-offer'] = (_) => FakeResponse.ok(<String, Object?>{
            'couponId': null,
            'coupon': null,
            'isActive': false,
          });
      backend.overrides['PUT admin/welcome-offer'] = (req) {
        savedBody = req.body;
        return FakeResponse.ok(<String, Object?>{
          'couponId': 'c1',
          'coupon': null,
          'isActive': true,
        });
      };

      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1000));
      await open(tester, AdminRoutes.offers);

      expect(find.byKey(const Key('admin-welcome-offer-card')), findsOneWidget);
      await tester.tap(find.byKey(const Key('welcome-offer-dropdown')));
      await settle(tester);
      await tester.tap(find.textContaining('WELCOME100').last);
      await settle(tester);

      await tester.tap(find.byKey(const Key('welcome-offer-save')));
      await settle(tester);

      expect(savedBody, <String, Object?>{'couponId': 'c1'});
    });

    testWidgets('admin ratings shows average, breakdown, View and Mark complete', (tester) async {
      final backend = FakeBackend(Persona.superAdmin);
      var followUpStatus = 'PENDING';
      Object? completedBody;
      backend.overrides['GET admin/ratings'] = (_) => FakeResponse.ok(<String, Object?>{
            'summary': <String, Object?>{
              'average': 4.3,
              'total': 3,
              'breakdown': <String, Object?>{
                '5': 2,
                '4': 0,
                '3': 1,
                '2': 0,
                '1': 0,
              },
            },
            'items': <Object?>[
              <String, Object?>{
                'id': 'rat1',
                'bookingId': 'b1',
                'pnr': 'ABR9Z4K1PQ',
                'operatorId': 'op1',
                'operatorName': 'Sunrise Coaches',
                'tripId': 't1',
                'routeName': 'Hyderabad to Bengaluru',
                'tripDepartureAt': '2026-11-20T16:30:00.000Z',
                'customerName': 'Ananya',
                'customerPhone': '+919876543210',
                'stars': 3,
                'tags': <String>['PUNCTUALITY'],
                'comment': 'Late arrival at drop point',
                'followUpStatus': followUpStatus,
                'followUpNote': null,
                'editableUntil': '2026-11-22T00:00:00.000Z',
                'canEdit': false,
                'createdAt': '2026-11-21T02:00:00.000Z',
                'updatedAt': '2026-11-21T02:00:00.000Z',
              },
            ],
            'page': 1,
            'pageSize': 50,
            'total': 1,
          });
      backend.overrides['PATCH admin/ratings/rat1/complete'] = (req) {
        completedBody = req.body;
        followUpStatus = 'COMPLETED';
        return FakeResponse.ok(<String, Object?>{
          'id': 'rat1',
          'followUpStatus': 'COMPLETED',
        });
      };

      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1000));
      await open(tester, AdminRoutes.ratings);

      expect(find.text('4.3 / 5'), findsOneWidget);
      expect(find.text('Hyderabad to Bengaluru'), findsOneWidget);
      expect(find.text('Punctuality'), findsOneWidget);

      await tester.tap(find.byKey(const Key('rating-view-rat1')));
      await settle(tester);
      expect(find.text('Late arrival at drop point'), findsWidgets);
      await tester.tap(find.text('Close'));
      await settle(tester);

      await tester.tap(find.byKey(const Key('rating-complete-rat1')));
      await settle(tester);
      await tester.enterText(find.byType(TextField).last, 'Called customer');
      await tester.tap(find.byKey(const Key('rating-confirm-complete')));
      await settle(tester);

      expect(completedBody, <String, Object?>{'note': 'Called customer'});
    });

    test('NumberCard formats rating values and dash when null', () {
      final emptyCard = NumberCard.fromJson(<String, Object?>{
        'key': 'rating',
        'label': 'Customer rating',
        'value': null,
        'unit': 'rating',
        'note': '',
        'goTo': '/ratings',
      });
      final ratedCard = NumberCard.fromJson(<String, Object?>{
        'key': 'rating',
        'label': 'Customer rating',
        'value': 4.4,
        'unit': 'rating',
        'note': '12 ratings',
        'goTo': '/ratings',
      });
      expect(emptyCard.valueText, '—');
      expect(ratedCard.valueText, '4.4 / 5');
    });
  });
}
