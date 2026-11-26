import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'admin_app_test.dart' show seeded;
import 'support/test_admin.dart';

Finder inDialog(Finder finder) =>
    find.descendant(of: find.byType(AlertDialog), matching: finder);

String _day(int offset) =>
    DateTime.now().add(Duration(days: offset)).toIso8601String().substring(0, 10);

String _shown(String iso) {
  final p = iso.split('-');
  return '${p[2]}/${p[1]}/${p[0]}';
}

Future<TestAdmin> _openBuses(WidgetTester tester) async {
  final backend = seeded(Persona.superAdmin);
  final app = TestAdmin.signedIn(backend);
  await app.pump(tester);
  await open(tester, AdminRoutes.buses);
  return app;
}

Future<void> _openDetails(WidgetTester tester, String registration) async {
  // The details open from the row's name or its eye button, whichever view is shown
  final button = find.byTooltip('View details');
  if (button.evaluate().isNotEmpty) {
    await tester.tap(button.first);
  } else {
    await tester.tap(find.text(registration).first);
  }
  await settle(tester);
}

void main() {
  testWidgets("bus details show the bus's real documents: missing, expired, expiring", (tester) async {
    final app = await _openBuses(tester);
    final bus = app.backend.of('buses').first;
    final id = '${bus['id']}';
    app.backend.busLayouts[id] = <String, Object?>{
      'saved': true,
      'layoutType': '2+1 Sleeper',
      'map': ['SL_B'],
      'seats': [
        {'seatNumber': '1', 'deck': 1, 'row': 0, 'col': 0, 'type': 'SEAT'},
        {'seatNumber': '2', 'deck': 1, 'row': 0, 'col': 1, 'type': 'SEAT', 'isLadies': true},
        {'seatNumber': '3', 'deck': 1, 'row': 0, 'col': 3, 'type': 'SLEEPER'},
      ],
    };
    app.backend.busDocuments[id] = <Map<String, Object?>>[
      {'id': 'd1', 'docType': 'INSURANCE', 'docName': 'Insurance', 'validTill': _day(10), 'daysLeft': 10, 'status': 'EXPIRING', 'files': [{'id': 'f1', 'originalName': 'policy.pdf'}]},
      {'id': 'd2', 'docType': 'FITNESS', 'docName': 'Fitness', 'validTill': _day(-3), 'daysLeft': -3, 'status': 'EXPIRED', 'files': [{'id': 'f2', 'originalName': 'fit.pdf'}]},
      {'id': 'd3', 'docType': 'RC', 'docName': 'RC', 'validTill': _day(300), 'daysLeft': 300, 'status': 'VALID', 'files': [{'id': 'f3', 'originalName': 'rc.pdf'}]},
    ];
    await _openDetails(tester, '${bus['registrationNumber']}');

    expect(inDialog(find.text('Compliance and documents')), findsOneWidget);
    expect(inDialog(find.textContaining('Expires on ${_shown(_day(10))}: 10 days left')), findsOneWidget);
    expect(inDialog(find.textContaining('Expired on ${_shown(_day(-3))}')), findsOneWidget);
    expect(inDialog(find.textContaining('Valid until ${_shown(_day(300))}')), findsOneWidget);
    // The permit was never uploaded: shown as missing, not as a green tick
    expect(inDialog(find.text('Permit')), findsOneWidget);
    expect(inDialog(find.text('Missing: not uploaded yet')), findsOneWidget);
    // No made-up texts any more
    expect(find.textContaining('Verified on file'), findsNothing);
    expect(find.textContaining('National Route Permit active'), findsNothing);

    // The exact seat map the operator drew: seat 1, ladies seat 2, a gap, sleeper 3
    expect(inDialog(find.text('Seat map')), findsOneWidget);
    expect(find.byKey(const ValueKey<String>('seat-S-1')), findsOneWidget);
    expect(find.byKey(const ValueKey<String>('seat-L-2')), findsOneWidget);
    expect(find.byKey(const ValueKey<String>('seat-B-3')), findsOneWidget);
    expect(find.textContaining('No custom seat map drawn yet'), findsNothing);
    expect(app.requestsTo('catalogue/buses/$id/layout'), hasLength(1));
    expect(app.requestsTo('client/buses/$id/layout'), isEmpty);
  });

  testWidgets('a bus whose operator drew no seat map says so', (tester) async {
    final app = await _openBuses(tester);
    final bus = app.backend.of('buses').first;
    app.backend.busLayouts['${bus['id']}'] = <String, Object?>{
      'saved': false,
      'layoutType': '2+2 Seater',
      'map': ['SS_SS'],
      'seats': <Object?>[],
    };
    await _openDetails(tester, '${bus['registrationNumber']}');
    expect(
      inDialog(find.textContaining('The operator has not drawn a seat map for this bus yet. The standard 2+2 Seater map is shown.')),
      findsOneWidget,
    );
    // With no documents, every required one is listed as missing
    expect(inDialog(find.text('Missing: not uploaded yet')), findsNWidgets(4));
  });

  testWidgets('the buses table has exactly one selection checkbox per row and one select-all', (tester) async {
    tester.view.physicalSize = const Size(1800, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final app = await _openBuses(tester);
    final table = find.byType(DataTable);
    if (table.evaluate().isEmpty) {
      // Switch to the table view
      await tester.tap(find.text('Table'));
      await settle(tester);
    }
    final rows = app.backend.of('buses').length;
    final boxes = find.descendant(of: find.byType(DataTable), matching: find.byType(Checkbox));
    expect(boxes, findsNWidgets(rows + 1));
  });
}
