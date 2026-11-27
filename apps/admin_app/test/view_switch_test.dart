// Every "Table | List" switch of the admin app: it starts in the right view for the
// window width, Table -> List and List -> Table both change what is shown, at a
// narrow (half screen) and a wide window, and the choice stays while filtering.
import 'package:admin_app/features/customers/admin_customers.dart'
    show resetRememberedCustomersView;
import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

import 'admin_app_test.dart' as main_tests;
import 'audit_test.dart' as audit;
import 'commission_test.dart' as commission;
import 'customers_test.dart' as customers;
import 'insights_test.dart' as insights;
import 'payout_test.dart' as payout;
import 'sales_test.dart' as sales;
import 'settlements_test.dart' as settlements;
import 'support/test_admin.dart';

const narrow = Size(650, 1400);
const wide = Size(1440, 1400);

/// A screen with a switch: how to open it and how its table looks on screen.
class Screen {
  const Screen(
    this.name,
    this.route,
    this.backend, {
    this.startsInListWhenWide = false,
    Finder Function()? table,
  }) : _table = table;

  final String name;
  final String route;
  final FakeBackend Function() backend;

  /// Customers opens in List at every width (the view last used is remembered).
  final bool startsInListWhenWide;
  final Finder Function()? _table;

  Finder table() => _table?.call() ?? find.byType(DataTable);
}

Finder privateType(String name) =>
    find.byWidgetPredicate((w) => w.runtimeType.toString() == name);

AbraView selected(WidgetTester tester) =>
    tester
        .widget<SegmentedButton<AbraView>>(
          find.descendant(
            of: find.byType(AbraViewSwitch),
            matching: find.byType(SegmentedButton<AbraView>),
          ),
        )
        .selected
        .single;

Future<void> pick(WidgetTester tester, String key) async {
  final segment = find.descendant(
    of: find.byType(AbraViewSwitch),
    matching: find.byKey(ValueKey<String>(key)),
  );
  await tester.ensureVisible(segment);
  await tester.pump();
  await tester.tap(segment);
  await settle(tester);
}

void expectView(WidgetTester tester, Screen s, AbraView view) {
  expect(selected(tester), view, reason: '${s.name}: highlighted segment');
  expect(
    s.table(),
    view == AbraView.table ? findsWidgets : findsNothing,
    reason: '${s.name}: ${view.name} on screen',
  );
}

final screens = <Screen>[
  Screen(
    'Commission',
    AdminRoutes.commission,
    () => commission.withCommission(Persona.superAdmin),
  ),
  Screen(
    'Audit log',
    AdminRoutes.audit,
    () => audit.withAudit(Persona.superAdmin),
    table: () => privateType('_AuditTable'),
  ),
  Screen(
    'Customers',
    AdminRoutes.customers,
    () => customers.withCustomers(Persona.superAdmin),
    startsInListWhenWide: true,
  ),
  Screen(
    'Reports',
    AdminRoutes.reports,
    () => insights.withInsights(Persona.superAdmin),
  ),
  Screen(
    'Refunds',
    AdminRoutes.refunds,
    () {
      final backend = FakeBackend(Persona.superAdmin);
      backend.overrides['GET admin/refunds/summary'] = (_) => FakeResponse.ok(
        <String, Object?>{'waiting': 1, 'processing': 0, 'completed': 0, 'failed': 1},
      );
      backend.overrides['GET admin/refunds'] = (_) => sales.paged(<Object?>[
        sales.refundJson(),
        sales.refundJson(id: 'r2', status: 'FAILED'),
      ]);
      return backend;
    },
  ),
  Screen(
    'Settlements',
    AdminRoutes.settlements,
    () => settlements.backendWith(Persona.superAdmin),
  ),
  Screen(
    'Buses',
    AdminRoutes.buses,
    () => main_tests.seeded(Persona.superAdmin),
  ),
  Screen(
    'Cities (catalogue lists)',
    AdminRoutes.cities,
    () => main_tests.seeded(Persona.superAdmin),
  ),
];

void main() {
  for (final s in screens) {
    group('${s.name} Table | List', () {
      for (final size in <Size>[narrow, wide]) {
        final label = size == narrow ? 'narrow' : 'wide';
        testWidgets('$label: starts right and switches both ways', (
          tester,
        ) async {
          // Customers remembers the view last used while the app runs
          resetRememberedCustomersView();
          final app = TestAdmin.signedIn(s.backend());
          await app.pump(tester, size: size);
          await open(tester, s.route);
          expect(find.byType(AbraViewSwitch), findsOneWidget, reason: s.name);

          final start = s.startsInListWhenWide || size == narrow
              ? AbraView.list
              : AbraView.table;
          expectView(tester, s, start);

          if (start == AbraView.list) {
            await pick(tester, 'abraViewTable');
            expectView(tester, s, AbraView.table);
            await pick(tester, 'abraViewList');
            expectView(tester, s, AbraView.list);
          } else {
            await pick(tester, 'abraViewList');
            expectView(tester, s, AbraView.list);
            await pick(tester, 'abraViewTable');
            expectView(tester, s, AbraView.table);
          }
        });
      }

      testWidgets('the chosen view stays when the window is resized', (
        tester,
      ) async {
        resetRememberedCustomersView();
        final app = TestAdmin.signedIn(s.backend());
        await app.pump(tester, size: wide);
        await open(tester, s.route);
        final other = s.startsInListWhenWide ? AbraView.table : AbraView.list;
        await pick(
          tester,
          other == AbraView.table ? 'abraViewTable' : 'abraViewList',
        );
        expectView(tester, s, other);
        tester.view.physicalSize = narrow;
        await settle(tester);
        expectView(tester, s, other);
        tester.view.physicalSize = wide;
        await settle(tester);
        expectView(tester, s, other);
      });
    });
  }

  group('Payout and fees Table | List', () {
    for (final key in <String>['viewSwitch', 'slabsView']) {
      for (final size in <Size>[narrow, wide]) {
        final label = size == narrow ? 'narrow' : 'wide';
        testWidgets('$key, $label: starts right and switches both ways', (
          t,
        ) async {
          await payout.pump(t, payout.FakeServer(), size: Size(size.width, 3000));
          final box = find.byKey(Key(key));
          Finder table() => key == 'viewSwitch'
              ? find.byType(DataTable)
              // the slab table (a Table that is not inside the operators' DataTable)
              : find.byWidgetPredicate(
                  (w) => w is Table && w.children.first.children.length == 3,
                );
          AbraView shown() => t.widget<AbraViewSwitch>(box).view;
          Future<void> tap(String segment) async {
            final f = find.descendant(
              of: box,
              matching: find.byKey(ValueKey<String>(segment)),
            );
            await t.ensureVisible(f);
            await t.tap(f);
            await t.pumpAndSettle();
          }

          final start = size == narrow ? AbraView.list : AbraView.table;
          expect(shown(), start);
          expect(table(), start == AbraView.table ? findsWidgets : findsNothing);
          final first = start == AbraView.table ? 'abraViewList' : 'abraViewTable';
          final back = start == AbraView.table ? 'abraViewTable' : 'abraViewList';
          await tap(first);
          expect(shown(), isNot(start));
          expect(table(), start == AbraView.table ? findsNothing : findsWidgets);
          await tap(back);
          expect(shown(), start);
          expect(table(), start == AbraView.table ? findsWidgets : findsNothing);
        });
      }
    }

    testWidgets('the operators view stays while searching and filtering', (
      t,
    ) async {
      await payout.pump(t, payout.FakeServer(), size: const Size(1200, 3000));
      final box = find.byKey(const Key('viewSwitch'));
      await t.ensureVisible(box);
      await t.tap(
        find.descendant(of: box, matching: find.byKey(const ValueKey('abraViewList'))),
      );
      await t.pumpAndSettle();
      await t.enterText(find.byKey(const Key('operatorSearch')), 'Kaveri');
      await t.pumpAndSettle();
      expect(t.widget<AbraViewSwitch>(box).view, AbraView.list);
      expect(find.byType(DataTable), findsNothing);
      await t.tap(find.byKey(const Key('operatorsClear')));
      await t.pumpAndSettle();
      expect(t.widget<AbraViewSwitch>(box).view, AbraView.list);
      expect(find.byType(DataTable), findsNothing);
    });
  });
}
