// Every "Table | List" switch of the client portal: it starts in the right view for the
// window width, Table -> List and List -> Table both change what is shown, at a
// narrow (half screen) and a wide window, and the choice stays when the window is resized.
import 'package:client_portal/routing/portal_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

import 'client_staff_test.dart' as staff;
import 'support/test_portal.dart';

const narrow = Size(650, 1400);
const wide = Size(1440, 1400);

Finder privateType(String name) =>
    find.byWidgetPredicate((w) => w.runtimeType.toString() == name);

class Screen {
  const Screen(this.name, this.route, this.backend, this.table, {this.index = 0});

  final String name;
  final String route;
  final FakeBackend Function() backend;

  /// The table of the list this switch drives.
  final Finder Function() table;

  /// Which switch on the page (Places has one per list).
  final int index;
}

FakeBackend withCrew() {
  final backend = FakeBackend(Persona.owner);
  backend.overrides['GET client/crew'] = (_) => FakeResponse.ok(<String, Object?>{
    'items': <Object?>[
      <String, Object?>{
        'id': '65f000000000000000000001',
        'operatorId': '65f0000000000000000000aa',
        'name': 'Sagar',
        'role': 'DRIVER',
        'phone': '8907654321',
        'status': 'ACTIVE',
        'licenseExpiryDate': '2027-03-31',
        'documentsCount': 0,
        'documentsExpiring': 0,
        'documentsExpired': 0,
        'tripsCount7Days': 0,
      },
    ],
    'kpis': <String, Object?>{
      'totalDrivers': 1,
      'totalActive': 1,
      'totalOnLeave': 0,
      'expiringLicences30Days': 0,
    },
  });
  return backend;
}

FakeBackend withPlaces() {
  final backend = FakeBackend(Persona.owner);
  FakeResponse page(List<Object?> rows) => FakeResponse.ok(
    rows,
    meta: <String, Object?>{'page': 1, 'pageSize': 10, 'total': rows.length},
  );
  backend.overrides['GET client/place-requests'] = (_) => page(<Object?>[
    <String, Object?>{
      'id': 'r1',
      'name': 'Bus stand gate 2',
      'cityName': 'Tirupati',
      'status': 'PENDING',
      'requestedAt': '2026-11-01T10:00:00.000Z',
    },
  ]);
  backend.overrides['GET catalogue/locations'] = (_) => page(<Object?>[
    <String, Object?>{
      'id': 'l1',
      'name': 'Central bus stand',
      'cityId': 'c1',
      'type': 'BUS_STAND',
      'isActive': true,
    },
  ]);
  return backend;
}

final screens = <Screen>[
  Screen('Crew', PortalRoutes.crew, withCrew, () => privateType('_CrewGrid')),
  Screen(
    'Staff and roles',
    PortalRoutes.staffRoles,
    () => staff.withPortalUsers(Persona.owner),
    () => find.byType(DataTable),
  ),
];

Finder switchAt(int index) => find.byType(AbraViewSwitch).at(index);

AbraView shown(WidgetTester tester, int index) =>
    tester.widget<AbraViewSwitch>(switchAt(index)).view;

Future<void> pick(WidgetTester tester, int index, AbraView view) async {
  final segment = find.descendant(
    of: switchAt(index),
    matching: find.byKey(
      ValueKey<String>(view == AbraView.table ? 'abraViewTable' : 'abraViewList'),
    ),
  );
  await tester.ensureVisible(segment);
  await tester.pump();
  await tester.tap(segment);
  await settle(tester);
}

void main() {
  for (final s in screens) {
    group('${s.name} Table | List', () {
      for (final size in <Size>[narrow, wide]) {
        final label = size == narrow ? 'narrow' : 'wide';
        testWidgets('$label: starts right and switches both ways', (tester) async {
          final app = TestPortal.signedIn(s.backend());
          await app.pump(tester, size: size);
          await open(tester, s.route);
          final start = size == narrow ? AbraView.list : AbraView.table;
          final other = start == AbraView.table ? AbraView.list : AbraView.table;
          expect(shown(tester, s.index), start);
          expect(s.table(), start == AbraView.table ? findsWidgets : findsNothing);
          await pick(tester, s.index, other);
          expect(shown(tester, s.index), other);
          expect(s.table(), other == AbraView.table ? findsWidgets : findsNothing);
          await pick(tester, s.index, start);
          expect(shown(tester, s.index), start);
          expect(s.table(), start == AbraView.table ? findsWidgets : findsNothing);
        });
      }

      testWidgets('the chosen view stays when the window is resized', (tester) async {
        final app = TestPortal.signedIn(s.backend());
        await app.pump(tester, size: wide);
        await open(tester, s.route);
        await pick(tester, s.index, AbraView.list);
        tester.view.physicalSize = narrow;
        await settle(tester);
        expect(shown(tester, s.index), AbraView.list);
        expect(s.table(), findsNothing);
        await pick(tester, s.index, AbraView.table);
        tester.view.physicalSize = wide;
        await settle(tester);
        expect(shown(tester, s.index), AbraView.table);
        expect(s.table(), findsWidgets);
      });
    });
  }

  group('Places Table | List (two lists, two switches)', () {
    for (final size in <Size>[narrow, wide]) {
      final label = size == narrow ? 'narrow' : 'wide';
      testWidgets('$label: each switch changes only its own list, both ways', (
        tester,
      ) async {
        final app = TestPortal.signedIn(withPlaces());
        await app.pump(tester, size: size);
        await open(tester, PortalRoutes.places);
        expect(find.byType(AbraViewSwitch), findsNWidgets(2));
        final start = size == narrow ? AbraView.list : AbraView.table;
        final other = start == AbraView.table ? AbraView.list : AbraView.table;
        int tables() => find.byType(DataTable).evaluate().length;
        expect(tables(), start == AbraView.table ? 2 : 0);

        for (final index in <int>[0, 1]) {
          await pick(tester, index, other);
          expect(shown(tester, index), other);
          expect(shown(tester, 1 - index), start, reason: 'the other list keeps its view');
          expect(tables(), 1);
          await pick(tester, index, start);
          expect(shown(tester, index), start);
          expect(tables(), start == AbraView.table ? 2 : 0);
        }
      });
    }
  });
}
