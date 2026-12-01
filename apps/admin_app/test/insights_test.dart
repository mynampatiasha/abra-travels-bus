// Phase 7B: Dashboard (D.1), Reports (D.32) and Popular routes (D.28) read everything from the
// backend; these tests answer with a fake server shaped like the real one.
import 'package:admin_app/features/dashboard/dashboard_detail_overlay.dart';
import 'package:admin_app/features/dashboard/insights_api.dart';
import 'package:admin_app/features/sales/admin_bookings_page.dart';
import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_admin.dart';

const viewer = Persona(
  name: 'Vik Viewer',
  userType: 'STAFF',
  roleKey: 'SUPPORT',
  permissions: {'bookings.read', 'content.read'},
);

Map<String, Object?> card(
  String key,
  String label,
  num value,
  String unit, {
  num? change,
}) => <String, Object?>{
  'key': key,
  'label': label,
  'value': value,
  'unit': unit,
  'changePercent': change,
  'note': 'note $key',
  'goTo': '/bookings',
};

FakeBackend withInsights(Persona persona) {
  final backend = FakeBackend(persona);
  final o = backend.overrides;
  o['GET admin/dashboard'] = (request) => FakeResponse.ok(<String, Object?>{
    'cards': <Object?>[
      card(
        'bookings',
        'Bookings',
        request.options.queryParameters['range'] == '30d' ? 5 : 4,
        'count',
        change: 25,
      ),
      card('gross', 'Gross sales', 110001, 'paise'),
      card('occupancy', 'Average occupancy', 50, 'percent'),
    ],
    'attention': <Object?>[
      <String, Object?>{
        'key': 'kyc',
        'title': 'KYC waiting for review',
        'count': 2,
        'goTo': '/reviews',
      },
    ],
    'bookingsByDay': <Object?>[
      <String, Object?>{
        'day': '2026-11-18',
        'bookings': 3,
        'grossPaise': 100000,
        'commissionPaise': 10000,
      },
      <String, Object?>{
        'day': '2026-11-19',
        'bookings': 1,
        'grossPaise': 10001,
        'commissionPaise': 999,
      },
    ],
    'bookingStatus': <Object?>[
      <String, Object?>{'status': 'CONFIRMED', 'count': 2},
    ],
    'topRoutes': <Object?>[
      <String, Object?>{
        'route': 'Vijayawada to Guntur',
        'bookings': 3,
        'grossPaise': 90001,
      },
    ],
    'topOperators': <Object?>[
      <String, Object?>{
        'operator': 'Krishna Coaches',
        'bookings': 3,
        'grossPaise': 100000,
      },
    ],
    'latestActivity': <Object?>[
      <String, Object?>{
        'at': '2026-11-19T04:00:00.000Z',
        'label': 'Approved a settlement',
        'actor': 'Asha Admin',
      },
    ],
  });
  o['GET admin/reports/sales'] = (request) => FakeResponse.ok(<String, Object?>{
    'type': 'sales',
    'rows': <Object?>[
      <String, Object?>{
        'pnr': 'A1',
        'passenger': 'Ravi',
        'route': 'Vijayawada to Guntur',
        'operator': 'Krishna Coaches',
        'amountPaise': 50000,
        'commissionPaise': 5000,
        'status': 'CONFIRMED',
      },
    ],
    'byDay': <Object?>[
      <String, Object?>{
        'day': '2026-11-18',
        'bookings': 1,
        'grossPaise': 50000,
        'commissionPaise': 5000,
      },
    ],
    'totals': <String, Object?>{
      'bookings': 1,
      'grossPaise': 50000,
      'commissionPaise': 5000,
    },
  });
  o['GET admin/reports/operators'] = (_) => FakeResponse.ok(<String, Object?>{
    'type': 'operators',
    'rows': <Object?>[
      <String, Object?>{
        'key': 'op1',
        'operator': 'Krishna Coaches',
        'bookings': 4,
        'salesPaise': 140000,
        'cancelled': 1,
        'commissionPaise': 14000,
      },
    ],
    'totals': <String, Object?>{'bookings': 4, 'salesPaise': 140000},
  });
  o['GET admin/reports/operators/rows'] = (_) => FakeResponse.ok(<Object?>[
    <String, Object?>{
      'pnr': 'A1',
      'route': 'Vijayawada to Guntur',
      'operator': 'Krishna Coaches',
      'status': 'CONFIRMED',
      'amountPaise': 50000,
    },
  ]);
  var shown = true;
  o['GET admin/popular-routes'] = (_) => FakeResponse.ok(<Object?>[
    <String, Object?>{
      'id': 'p1',
      'order': 1,
      'route': 'Vijayawada to Guntur',
      'shown': shown,
      'bookings30d': 1,
      'searches30d': null,
      'live': <String, Object?>{'busesThisWeek': 3, 'minFarePaise': 24000},
    },
    <String, Object?>{
      'id': 'p2',
      'order': 2,
      'route': 'Vijayawada to Nellore',
      'shown': true,
      'bookings30d': 0,
      'searches30d': null,
      'live': null,
    },
  ]);
  o['GET admin/popular-routes/candidates'] = (_) => FakeResponse.ok(<Object?>[
    <String, Object?>{
      'slug': 'guntur-to-nellore',
      'route': 'Guntur to Nellore',
      'busesThisWeek': 2,
    },
  ]);
  o['POST admin/popular-routes'] = (_) =>
      FakeResponse.ok(<String, Object?>{'id': 'p3'});
  o['PATCH admin/popular-routes/order'] = (_) => FakeResponse.ok(<Object?>[]);
  o['PATCH admin/popular-routes/p1/active'] = (_) {
    shown = !shown;
    return FakeResponse.ok(<String, Object?>{'id': 'p1'});
  };
  o['DELETE admin/popular-routes/p2'] = (_) =>
      FakeResponse.ok(<String, Object?>{'id': 'p2', 'deleted': true});
  o['POST admin/popular-routes/p2/restore'] = (_) =>
      FakeResponse.ok(<String, Object?>{'id': 'p2'});
  return backend;
}

Future<TestAdmin> openAt(
  WidgetTester tester,
  Persona persona,
  String location,
) async {
  final app = TestAdmin.signedIn(withInsights(persona));
  await app.pump(tester, size: const Size(1440, 1400));
  await open(tester, location);
  return app;
}

void main() {
  test('rupees are grouped the Indian way, from paise', () {
    expect(rupeesText(110001), '₹1,100.01');
    expect(rupeesText(1234567800), '₹1,23,45,678');
    expect(rupeesText(0), '₹0');
  });

  group('Dashboard', () {
    testWidgets(
      'shows the server numbers; the range buttons ask the server again',
      (tester) async {
        final app = await openAt(
          tester,
          Persona.superAdmin,
          AdminRoutes.dashboard,
        );
        expect(find.text('₹1,100.01'), findsOneWidget);
        expect(find.text('50%'), findsOneWidget);
        expect(find.textContaining('+25%'), findsOneWidget);
        expect(find.text('KYC waiting for review'), findsOneWidget);
        expect(find.text('Vijayawada to Guntur'), findsOneWidget);
        expect(find.text('Approved a settlement'), findsOneWidget);
        expect(find.text('1,428'), findsNothing);

        await tester.tap(find.byKey(const Key('range-30d')));
        await settle(tester);
        expect(
          app
              .requestsTo('admin/dashboard', 'GET')
              .last
              .options
              .queryParameters['range'],
          '30d',
        );
        expect(find.text('5'), findsWidgets);
      },
    );

    testWidgets('a number card opens the records behind it', (tester) async {
      await openAt(tester, Persona.superAdmin, AdminRoutes.dashboard);
      await tester.tap(find.byKey(const Key('card-bookings')));
      await settle(tester);
      // The records open in a pop-up over the dashboard...
      expect(find.byType(DashboardDetailOverlay), findsOneWidget);
      expect(find.byType(AdminBookingsPage), findsOneWidget);
      expect(locationOf(tester), AdminRoutes.dashboard);

      // ...and "Open full page" goes to the page itself.
      await tester.tap(find.byKey(const Key('overlay-open-full')));
      await settle(tester);
      expect(find.byType(DashboardDetailOverlay), findsNothing);
      expect(locationOf(tester), AdminRoutes.bookings);
    });
  });

  group('Reports', () {
    testWidgets('sales tab: totals, rows, and the day chart from the server', (
      tester,
    ) async {
      await openAt(tester, Persona.superAdmin, AdminRoutes.reports);
      expect(find.textContaining('Gross sales: ₹500'), findsOneWidget);
      expect(find.text('A1'), findsOneWidget);
      expect(find.text('Gross sales by day'), findsOneWidget);
    });

    testWidgets(
      'operators tab: a row opens the bookings behind it inline, and closes',
      (tester) async {
        final app = await openAt(
          tester,
          Persona.superAdmin,
          AdminRoutes.reports,
        );
        await tester.tap(find.byKey(const Key('tab-operators')));
        await settle(tester);
        await tester.tap(find.text('Krishna Coaches'));
        await settle(tester);
        expect(find.byKey(const Key('detail-panel')), findsOneWidget);
        expect(
          app
              .requestsTo('admin/reports/operators/rows', 'GET')
              .single
              .options
              .queryParameters['key'],
          'op1',
        );
        expect(find.text('A1 · Vijayawada to Guntur'), findsOneWidget);
        await tester.tap(find.byKey(const Key('close-details')));
        await settle(tester);
        expect(find.byKey(const Key('detail-panel')), findsNothing);
      },
    );
  });

  group('Popular routes', () {
    testWidgets(
      'lists the routes in order with live numbers; Super Admin moves, hides, adds and deletes',
      (tester) async {
        final app = await openAt(
          tester,
          Persona.superAdmin,
          AdminRoutes.popularRoutes,
        );
        expect(find.text('Vijayawada to Guntur'), findsOneWidget);
        expect(
          find.textContaining('3 buses this week · from ₹240'),
          findsOneWidget,
        );

        await tester.tap(find.byTooltip('Move up').last);
        await settle(tester);
        expect(
          app.requestsTo('admin/popular-routes/order', 'PATCH').single.body,
          <String, Object?>{
            'ids': <Object?>['p2', 'p1'],
          },
        );

        await tester.tap(find.byKey(const Key('shown-p1')));
        await settle(tester);
        expect(
          app.requestsTo('admin/popular-routes/p1/active', 'PATCH'),
          hasLength(1),
        );

        await tester.tap(find.byKey(const Key('popular-add')));
        await settle(tester);
        await tester.tap(find.byKey(const Key('popular-add-confirm')));
        await settle(tester);
        expect(
          app.requestsTo('admin/popular-routes', 'POST').single.body,
          <String, Object?>{'slug': 'guntur-to-nellore'},
        );

        await tester.tap(find.byKey(const Key('delete-p2')));
        await settle(tester);
        await tester.tap(find.byKey(const Key('confirm-delete')));
        await settle(tester);
        expect(
          app.requestsTo('admin/popular-routes/p2', 'DELETE'),
          hasLength(1),
        );
        // Undo (POST .../restore) is proven by the backend e2e; the snackbar queue is not checked here
      },
    );

    testWidgets(
      'a view-only role sees the list but no buttons that change it',
      (tester) async {
        await openAt(tester, viewer, AdminRoutes.popularRoutes);
        expect(find.text('Vijayawada to Guntur'), findsOneWidget);
        expect(find.byKey(const Key('popular-add')), findsNothing);
        expect(find.byTooltip('Move up'), findsNothing);
        expect(find.byKey(const Key('shown-p1')), findsNothing);
      },
    );
  });
}
