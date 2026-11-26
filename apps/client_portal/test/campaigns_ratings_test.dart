import 'package:client_portal/features/dashboard/operator_dashboard_api.dart';
import 'package:client_portal/routing/portal_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_permissions/shared_permissions.dart';

import 'support/test_portal.dart';

final ownerWithCampaignsAndRatings = Persona(
  name: Persona.owner.name,
  userType: Persona.owner.userType,
  roleKey: Persona.owner.roleKey,
  operatorId: Persona.owner.operatorId,
  permissions: <String>{
    ...Persona.owner.permissions,
    PermissionKeys.offersRead,
    PermissionKeys.offersRequest,
    PermissionKeys.ratingsRead,
    PermissionKeys.ratingsManage,
  },
);

void main() {
  group('Operator Portal Campaigns & Ratings', () {
    testWidgets('My campaigns lists tabs All, Active, On hold, Expired and pauses active campaign', (tester) async {
      final backend = FakeBackend(ownerWithCampaignsAndRatings);
      Object? toggledBody;
      backend.overrides['GET client/campaigns'] = (_) => FakeResponse.ok(<Object?>[
            <String, Object?>{
              'id': 'camp1',
              'source': 'COUPON',
              'couponId': 'camp1',
              'requestId': 'req1',
              'code': 'MONSOON150',
              'title': 'Monsoon Saver',
              'discountType': 'FLAT',
              'value': 15000,
              'fundedBy': 'OPERATOR',
              'routeNames': <String>[],
              'startsAt': '2026-10-01T00:00:00.000Z',
              'endsAt': '2026-12-31T00:00:00.000Z',
              'usedCount': 2,
              'usageLimit': 50,
              'couponStatus': 'ACTIVE',
              'state': 'ACTIVE',
              'canPauseResume': true,
            },
            <String, Object?>{
              'id': 'camp2',
              'source': 'COUPON',
              'couponId': 'camp2',
              'code': 'ABRA20',
              'title': 'Platform Flash',
              'discountType': 'PERCENT',
              'value': 20,
              'fundedBy': 'ABRA',
              'routeNames': <String>['Hyderabad to Bengaluru'],
              'startsAt': '2026-10-01T00:00:00.000Z',
              'endsAt': '2026-12-31T00:00:00.000Z',
              'usedCount': 0,
              'usageLimit': 0,
              'couponStatus': 'PAUSED',
              'state': 'ON_HOLD',
              'canPauseResume': false,
            },
            <String, Object?>{
              'id': 'camp3',
              'source': 'REQUEST',
              'code': 'PAST50',
              'title': 'Old Promo',
              'discountType': 'FLAT',
              'value': 5000,
              'fundedBy': 'OPERATOR',
              'routeNames': <String>[],
              'startsAt': '2026-01-01T00:00:00.000Z',
              'endsAt': '2026-02-01T00:00:00.000Z',
              'usedCount': 0,
              'usageLimit': 10,
              'requestStatus': 'REJECTED',
              'state': 'EXPIRED',
              'canPauseResume': false,
            },
          ]);
      backend.overrides['PATCH client/campaigns/camp1/status'] = (req) {
        toggledBody = req.body;
        return FakeResponse.ok(<String, Object?>{'id': 'camp1', 'status': 'PAUSED'});
      };

      final app = TestPortal.signedIn(backend);
      await app.pump(tester, size: const Size(1400, 900));
      await open(tester, PortalRoutes.campaigns);

      expect(find.text('Monsoon Saver'), findsOneWidget);
      expect(find.text('Platform Flash'), findsOneWidget);
      expect(find.text('Old Promo'), findsOneWidget);
      expect(find.text('Flat ₹150'), findsOneWidget);
      expect(find.text('20% OFF'), findsOneWidget);
      expect(find.textContaining('All services'), findsWidgets);
      expect(find.textContaining('Hyderabad to Bengaluru'), findsOneWidget);

      await tester.tap(find.byKey(const Key('campaign-tab-onHold')));
      await settle(tester);
      expect(find.text('Platform Flash'), findsOneWidget);
      expect(find.text('Monsoon Saver'), findsNothing);

      await tester.tap(find.byKey(const Key('campaign-tab-expired')));
      await settle(tester);
      expect(find.text('Old Promo'), findsOneWidget);
      expect(find.text('Platform Flash'), findsNothing);

      await tester.tap(find.byKey(const Key('campaign-tab-active')));
      await settle(tester);
      expect(find.text('Monsoon Saver'), findsOneWidget);

      await tester.tap(find.byKey(const Key('campaign-toggle-camp1')));
      await settle(tester);
      expect(toggledBody, <String, Object?>{'status': 'PAUSED'});
    });

    testWidgets('Operator ratings renders tenant ratings and marks follow-up complete', (tester) async {
      final backend = FakeBackend(ownerWithCampaignsAndRatings);
      Object? completedBody;
      backend.overrides['GET client/ratings'] = (_) => FakeResponse.ok(<String, Object?>{
            'summary': <String, Object?>{
              'average': 4.8,
              'total': 1,
              'breakdown': <String, Object?>{
                '5': 1,
                '4': 0,
                '3': 0,
                '2': 0,
                '1': 0,
              },
            },
            'items': <Object?>[
              <String, Object?>{
                'id': 'r1',
                'bookingId': 'b1',
                'pnr': 'ABR9Z4K1PQ',
                'operatorId': 'op1',
                'operatorName': 'Sunrise Coaches',
                'tripId': 't1',
                'routeName': 'Hyderabad to Bengaluru',
                'customerName': 'Ananya',
                'customerPhone': '+919876543210',
                'stars': 5,
                'tags': <String>['CLEANLINESS'],
                'comment': 'Very clean sleeper',
                'followUpStatus': 'PENDING',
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
      backend.overrides['PATCH client/ratings/r1/complete'] = (req) {
        completedBody = req.body;
        return FakeResponse.ok(<String, Object?>{'id': 'r1', 'followUpStatus': 'COMPLETED'});
      };

      final app = TestPortal.signedIn(backend);
      await app.pump(tester, size: const Size(1400, 900));
      await open(tester, PortalRoutes.ratings);

      expect(find.text('4.8 / 5'), findsOneWidget);
      expect(find.text('Cleanliness'), findsOneWidget);

      await tester.tap(find.byKey(const Key('rating-complete-r1')));
      await settle(tester);
      await tester.tap(find.byKey(const Key('rating-confirm-complete')));
      await settle(tester);
      expect(completedBody, isA<Map<String, Object?>>());
    });

    test('cardText formats rating unit or dash when null', () {
      expect(
        cardText(<String, Object?>{
          'cards': <Object?>[
            <String, Object?>{'key': 'rating', 'value': null, 'unit': 'rating'},
          ],
        }, 'rating'),
        '—',
      );
      expect(
        cardText(<String, Object?>{
          'cards': <Object?>[
            <String, Object?>{'key': 'rating', 'value': 4.6, 'unit': 'rating'},
          ],
        }, 'rating'),
        '4.6 / 5',
      );
    });
  });
}
