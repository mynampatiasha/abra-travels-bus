import 'package:client_portal/features/earnings/client_earnings_screen.dart';
import 'package:client_portal/routing/portal_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_portal.dart';

const _full = Persona(
  name: 'Omar Operator',
  userType: 'OPERATOR_STAFF',
  roleKey: 'OPERATOR_ADMIN',
  operatorId: operatorAId,
  permissions: <String>{'settlements.read', 'settlements.export', 'settlements.query'},
);
const _readOnly = Persona(
  name: 'Vera Viewer',
  userType: 'OPERATOR_STAFF',
  roleKey: 'ACCOUNT_STAFF',
  operatorId: operatorAId,
  permissions: <String>{'settlements.read'},
);

Map<String, Object?> settlementJson({String id = 's1', String no = 'ST-6001', String status = 'PAID'}) => <String, Object?>{
  'id': id,
  'settlementNo': no,
  'cycleKey': '2026-10-01..2026-10-07',
  'status': status,
  'grossPaise': 500000,
  'commissionPaise': 42500,
  'refundsPaise': 75000,
  'adjustmentsPaise': 0,
  'carriedForwardPaise': 0,
  'netPaise': 382500,
  'paymentReference': status == 'PAID' ? 'UTR998877' : null,
  'queryOpen': false,
};

FakeResponse paged(List<Object?> items) => FakeResponse.ok(
  items,
  meta: <String, Object?>{'page': 1, 'pageSize': 20, 'total': items.length},
);

FakeBackend withSettlements(Persona who, {List<Object?>? items}) {
  final backend = FakeBackend(who);
  backend.overrides['GET client/settlements/summary'] = (_) => FakeResponse.ok(<String, Object?>{
    'grossPaise': 3445335,
    'commissionPaise': 344534,
    'refundsBorePaise': 274297,
    'netPaise': 2826504,
  });
  backend.overrides['GET client/settlements'] = (_) => paged(items ?? <Object?>[settlementJson(), settlementJson(id: 's2', no: 'ST-6002', status: 'APPROVED')]);
  backend.overrides['GET client/settlements/s1'] = (_) => FakeResponse.ok(<String, Object?>{
    ...settlementJson(),
    'operatorNote': 'Seen',
    'hold': null,
    'lines': <Object?>[
      <String, Object?>{'kind': 'BOOKING', 'pnr': 'ABRP60001', 'route': 'Hyderabad to Bengaluru', 'farePaise': 100000, 'commissionPaise': 10000, 'refundPaise': 0, 'operatorGetsPaise': 90000},
    ],
    'queries': <Object?>[
      <String, Object?>{'queryId': 'q1', 'text': 'Earlier question', 'reply': 'Answered by Abra'},
    ],
  });
  return backend;
}

Future<void> tapOn(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder);
  await settle(tester);
}

void main() {
  group('Client earnings and settlements (live, Phase 6)', () {
    testWidgets('shows the four number cards and the settlements from the server, no placeholder', (tester) async {
      final app = TestPortal.signedIn(withSettlements(_full));
      await app.pump(tester, size: const Size(1600, 1000));
      await open(tester, PortalRoutes.earnings);

      expect(find.text('Gross sales, 30 days'), findsOneWidget);
      expect(find.text('Abra commission'), findsOneWidget);
      expect(find.text('Refunds you bore'), findsOneWidget);
      expect(find.text('Your net, 30 days'), findsOneWidget);
      expect(find.text('₹34,453.35'), findsOneWidget);
      expect(find.text('₹28,265.04'), findsOneWidget);
      expect(find.text('ST-6001'), findsOneWidget);
      expect(find.text('ST-6002'), findsOneWidget);
      expect(find.text('₹3,825'), findsNWidgets(2));
      expect(find.textContaining('Not connected'), findsNothing);
    });

    testWidgets('search goes to the server', (tester) async {
      final backend = withSettlements(_full);
      final asked = <Map<String, dynamic>>[];
      backend.overrides['GET client/settlements'] = (request) {
        asked.add(Map<String, dynamic>.of(request.options.queryParameters));
        return paged(<Object?>[settlementJson()]);
      };
      final app = TestPortal.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1000));
      await open(tester, PortalRoutes.earnings);

      await tester.enterText(find.byType(TextField).first, 'UTR998877');
      await tapOn(tester, find.text('Search'));
      expect(asked.last['search'], 'UTR998877');
    });

    testWidgets('View shows the lines and the answers; a query and a note are sent', (tester) async {
      final backend = withSettlements(_full);
      final app = TestPortal.signedIn(backend);
      Object? query;
      Object? note;
      backend.overrides['POST client/settlements/s1/queries'] = (request) {
        query = request.options.data;
        return FakeResponse.ok(settlementJson());
      };
      backend.overrides['PATCH client/settlements/s1'] = (request) {
        note = request.options.data;
        return FakeResponse.ok(settlementJson());
      };
      await app.pump(tester, size: const Size(1600, 1000));
      await open(tester, PortalRoutes.earnings);

      await tapOn(tester, find.text('View').first);
      expect(find.text('ABRP60001'), findsOneWidget);
      expect(find.text('Abra: Answered by Abra'), findsOneWidget);
      expect(find.textContaining('GST and the convenience fee are collected by Abra'), findsOneWidget);
      expect(find.text('Download statement'), findsOneWidget);

      await tester.enterText(find.widgetWithText(TextField, 'Raise a query'), 'Why is the refund 750?');
      await tapOn(tester, find.text('Send query'));
      expect(query, <String, Object?>{'text': 'Why is the refund 750?'});

      await tester.enterText(find.widgetWithText(TextField, 'Your note on this settlement'), 'Checked');
      await tapOn(tester, find.text('Save changes').last);
      expect(note, <String, Object?>{'operatorNote': 'Checked'});
    });

    testWidgets('a view-only role sees the settlements but no export, query or save', (tester) async {
      final app = TestPortal.signedIn(withSettlements(_readOnly));
      await app.pump(tester, size: const Size(1600, 1000));
      await open(tester, PortalRoutes.earnings);

      expect(find.text('ST-6001'), findsOneWidget);
      expect(find.text('Export CSV'), findsNothing);
      expect(find.text('Save changes'), findsNothing);
      await tapOn(tester, find.text('View').first);
      expect(find.text('Send query'), findsNothing);
      expect(find.text('Download statement'), findsNothing);
    });

    testWidgets('says so when there are none yet', (tester) async {
      final app = TestPortal.signedIn(withSettlements(_full, items: <Object?>[]));
      await app.pump(tester, size: const Size(1600, 1000));
      await open(tester, PortalRoutes.earnings);
      expect(find.textContaining('No settlements yet'), findsOneWidget);
    });

    test('the amounts the server sends are read as whole paise', () {
      final row = EarningRow.fromJson(settlementJson());
      expect(row.netPaise, 382500);
      expect(row.grossPaise - row.commissionPaise - row.refundsPaise + row.adjustmentsPaise + row.carriedForwardPaise, row.netPaise);
    });
  });
}
