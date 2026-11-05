import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_admin.dart';

Map<String, Object?> globalSearchOutput({
  String query = 'Hyderabad',
}) => <String, Object?>{
  'query': query,
  'groups': <Object?>[
    <String, Object?>{
      'group': 'Bookings',
      'type': 'Booking',
      'total': 1,
      'seeAllRoute': '/bookings?search=Hyderabad',
      'items': <Object?>[
        <String, Object?>{
          'id': 'b_1',
          'type': 'Booking',
          'title': 'PNR-8832 - Divya Iyer - Hyderabad to Bengaluru',
          'subtitle': '+91 98450 11223',
          'route': '/bookings/b_1',
          'icon': 'ticket',
        },
      ],
    },
    <String, Object?>{
      'group': 'Operators',
      'type': 'Operator',
      'total': 1,
      'seeAllRoute': '/operators?search=Hyderabad',
      'items': <Object?>[
        <String, Object?>{
          'id': 'op_1',
          'type': 'Operator',
          'title': 'Hyderabad Super Express',
          'subtitle': 'Hyderabad, Telangana',
          'route': '/operators/op_1',
          'icon': 'business',
        },
      ],
    },
  ],
  'items': <Object?>[],
};

void main() {
  group('Global Search dialog widget tests', () {
    testWidgets('opens search dialog and shows instruction when query < 2 chars', (tester) async {
      final backend = FakeBackend(Persona.superAdmin);
      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1000));
      await open(tester, AdminRoutes.dashboard);

      // Tap global search bar in top app bar
      final searchButton = find.widgetWithText(InkWell, 'Search PNR, operator, bus...');
      expect(searchButton, findsOneWidget);
      await tester.tap(searchButton);
      await settle(tester);

      expect(find.text('Search everything'), findsOneWidget);
      expect(
        find.text('Type at least 2 characters to search across bookings, buses and operators.'),
        findsOneWidget,
      );
    });

    testWidgets('queries backend and displays grouped search results with See all', (tester) async {
      final backend = FakeBackend(Persona.superAdmin);
      backend.overrides['GET admin/search'] = (req) {
        final q = req.options.queryParameters['q'];
        if (q == 'Hyderabad') {
          return FakeResponse.ok(globalSearchOutput(query: 'Hyderabad'));
        }
        return FakeResponse.ok(<String, Object?>{
          'query': q,
          'groups': <Object?>[],
          'items': <Object?>[],
        });
      };

      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1000));
      await open(tester, AdminRoutes.dashboard);

      // Open dialog
      await tester.tap(find.widgetWithText(InkWell, 'Search PNR, operator, bus...'));
      await settle(tester);

      // Enter search query
      final input = find.byType(TextField);
      expect(input, findsOneWidget);
      await tester.enterText(input, 'Hyderabad');
      await tester.pump(const Duration(milliseconds: 300));
      await settle(tester);

      // Results displayed
      expect(find.text('Bookings (1)'), findsOneWidget);
      expect(find.text('Operators (1)'), findsOneWidget);
      expect(find.text('PNR-8832 - Divya Iyer - Hyderabad to Bengaluru'), findsOneWidget);
      expect(find.text('Hyderabad Super Express'), findsOneWidget);
      expect(find.text('See all'), findsNWidgets(2));
    });

    testWidgets('shows No match when query produces no items', (tester) async {
      final backend = FakeBackend(Persona.superAdmin);
      backend.overrides['GET admin/search'] = (_) => FakeResponse.ok(<String, Object?>{
        'query': 'Unknown',
        'groups': <Object?>[],
        'items': <Object?>[],
      });

      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1000));
      await open(tester, AdminRoutes.dashboard);

      await tester.tap(find.widgetWithText(InkWell, 'Search PNR, operator, bus...'));
      await settle(tester);

      await tester.enterText(find.byType(TextField), 'Unknown');
      await tester.pump(const Duration(milliseconds: 300));
      await settle(tester);

      expect(find.text('No match'), findsOneWidget);
      expect(find.text('Check the spelling or search by phone or PNR.'), findsOneWidget);
    });
  });
}
