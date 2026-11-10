import 'package:admin_app/core/browser_files.dart' as browser;
import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_admin.dart';

Map<String, Object?> settlementJson({
  String id = 's1',
  String no = 'ST-6001',
  String status = 'DRAFT',
  String operator = 'Kaveri Express',
  int net = 382500,
  String mode = 'MANUAL',
}) => <String, Object?>{
  'id': id,
  'settlementNo': no,
  'operatorId': 'op1',
  'operator': operator,
  'cycleKey': '2026-10-01..2026-10-07',
  'cycleFrom': '2026-10-01',
  'cycleTo': '2026-10-07',
  'mode': mode,
  'status': status,
  'grossPaise': 500000,
  'commissionPaise': 42500,
  'refundsPaise': 75000,
  'adjustmentsPaise': 0,
  'carriedForwardPaise': 0,
  'netPaise': net,
  'lineCount': 5,
  'paidAt': null,
  'paymentReference': null,
  'queryOpen': false,
};

FakeResponse paged(List<Object?> items, {int total = -1}) => FakeResponse.ok(
  items,
  meta: <String, Object?>{'page': 1, 'pageSize': 20, 'total': total < 0 ? items.length : total},
);

Map<String, Object?> cards() => <String, Object?>{
  'stillToPay': <String, Object?>{'count': 2, 'paise': 462501},
  'paidThisCycle': <String, Object?>{'count': 3, 'paise': 100000},
  'waitingForApproval': <String, Object?>{'count': 1, 'paise': 382500},
  'onHold': <String, Object?>{'count': 0, 'paise': 0},
};

Future<void> tapOn(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder);
  await settle(tester);
}

FakeBackend backendWith(Persona who, {List<Object?>? rows}) {
  final backend = FakeBackend(who);
  backend.overrides['GET admin/settlements'] = (_) => paged(
    rows ?? <Object?>[settlementJson(), settlementJson(id: 's2', no: 'ST-6002', status: 'PAID', operator: 'Godavari Lines', net: 80001)],
  );
  backend.overrides['GET admin/settlements/summary'] = (_) => FakeResponse.ok(cards());
  return backend;
}

void main() {
  group('Admin settlements (live, Phase 6)', () {
    testWidgets('lists the real settlements with the server amounts and no placeholder', (tester) async {
      final backend = backendWith(Persona.superAdmin);
      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1000));
      await open(tester, AdminRoutes.settlements);

      expect(find.text('ST-6001'), findsOneWidget);
      expect(find.text('Kaveri Express'), findsOneWidget);
      expect(find.text('₹5,000'), findsNWidgets(2)); // gross
      expect(find.text('₹3,825'), findsNWidgets(2)); // net payable (and the waiting card)
      expect(find.text('₹425'), findsNWidgets(2)); // commission
      expect(find.textContaining('Not connected'), findsNothing);
      // the four number cards
      expect(find.text('Still to pay'), findsOneWidget);
      expect(find.text('Paid this cycle'), findsOneWidget);
      expect(find.text('Waiting for approval'), findsOneWidget);
      expect(find.text('On hold'), findsOneWidget);
      expect(find.text('₹4,625.01'), findsOneWidget);
    });

    testWidgets('a number card opens its records and the filters go to the server', (tester) async {
      final backend = backendWith(Persona.superAdmin);
      final asked = <Map<String, dynamic>>[];
      backend.overrides['GET admin/settlements'] = (request) {
        asked.add(Map<String, dynamic>.of(request.options.queryParameters));
        return paged(<Object?>[settlementJson()]);
      };
      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1000));
      await open(tester, AdminRoutes.settlements);
      expect(asked.first.containsKey('card'), isFalse);

      await tapOn(tester, find.text('Waiting for approval'));
      expect(asked.last['card'], 'WAITING');
      await tapOn(tester, find.text('Still to pay'));
      expect(asked.last['card'], 'STILL_TO_PAY');

      await tester.enterText(find.byType(TextField).first, 'kaveri');
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await settle(tester);
      expect(asked.last['search'], 'kaveri');
      expect(asked.last['page'], 1);
    });

    testWidgets('says so when there is nothing', (tester) async {
      final backend = backendWith(Persona.superAdmin, rows: <Object?>[]);
      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1000));
      await open(tester, AdminRoutes.settlements);
      expect(find.text('No settlements match these filters.'), findsOneWidget);
    });

    testWidgets('Generate asks the server for the cycle chosen', (tester) async {
      final backend = backendWith(Persona.superAdmin);
      Object? sent;
      backend.overrides['POST admin/settlements/generate'] = (request) {
        sent = request.options.data;
        return FakeResponse.ok(<String, Object?>{
          'cycleKey': '2026-10-01..2026-10-07',
          'operators': <Object?>[<String, Object?>{'outcome': 'CREATED'}],
        });
      };
      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1000));
      await open(tester, AdminRoutes.settlements);

      await tapOn(tester, find.text('Generate').first);
      expect(find.text('Generate settlements'), findsOneWidget);
      await tapOn(tester, find.text('Generate').last);
      expect(sent, <String, Object?>{'cycle': 'LAST_7_DAYS'});
      expect(find.text('1 settlement generated or refreshed.'), findsOneWidget);
    });

    testWidgets('Approve, Hold needs a reason, Release hold, and Mark paid needs a reference', (tester) async {
      final backend = backendWith(
        Persona.superAdmin,
        rows: <Object?>[
          settlementJson(),
          settlementJson(id: 's3', no: 'ST-6003', status: 'ON_HOLD'),
          settlementJson(id: 's4', no: 'ST-6004', status: 'APPROVED'),
        ],
      );
      var approved = 0;
      Object? held;
      Object? paid;
      var released = 0;
      backend.overrides['POST admin/settlements/s1/approve'] = (_) {
        approved++;
        return FakeResponse.ok(settlementJson(status: 'APPROVED'));
      };
      backend.overrides['POST admin/settlements/s1/hold'] = (request) {
        held = request.options.data;
        return FakeResponse.ok(settlementJson(status: 'ON_HOLD'));
      };
      backend.overrides['POST admin/settlements/s3/release-hold'] = (_) {
        released++;
        return FakeResponse.ok(settlementJson(id: 's3', status: 'APPROVED'));
      };
      backend.overrides['POST admin/settlements/s4/mark-paid'] = (request) {
        paid = request.options.data;
        return FakeResponse.ok(settlementJson(id: 's4', status: 'PAID'));
      };
      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(2000, 1000));
      await open(tester, AdminRoutes.settlements);

      await tapOn(tester, find.text('Approve').first);
      expect(approved, 1);

      await tapOn(tester, find.text('Hold').first);
      await tapOn(tester, find.widgetWithText(FilledButton, 'Hold'));
      expect(find.text('Write why the settlement is on hold'), findsOneWidget);
      expect(held, isNull);
      await tester.enterText(find.byType(TextField).last, 'Dispute over seat 12');
      await tapOn(tester, find.widgetWithText(FilledButton, 'Hold'));
      expect(held, <String, Object?>{'reason': 'Dispute over seat 12'});

      await tapOn(tester, find.text('Release hold'));
      expect(released, 1);

      await tapOn(tester, find.text('Mark paid'));
      await tapOn(tester, find.text('Confirm payment'));
      expect(find.text('Enter the bank reference'), findsOneWidget);
      expect(paid, isNull);
      await tester.enterText(find.byType(TextField).last, 'UTR123456');
      await tapOn(tester, find.text('Confirm payment'));
      expect(paid, <String, Object?>{'reference': 'UTR123456'});
    });

    testWidgets('View shows the lines and the rule', (tester) async {
      final backend = backendWith(Persona.superAdmin);
      backend.overrides['GET admin/settlements/s1'] = (_) => FakeResponse.ok(<String, Object?>{
        ...settlementJson(),
        'lines': <Object?>[
          <String, Object?>{'kind': 'BOOKING', 'pnr': 'ABRP60001', 'route': 'Hyderabad to Bengaluru', 'farePaise': 100000, 'commissionPaise': 10000, 'refundPaise': 0, 'operatorGetsPaise': 90000},
          <String, Object?>{'kind': 'REFUND', 'pnr': 'ABRP60002', 'route': 'Hyderabad to Bengaluru', 'farePaise': 0, 'commissionPaise': -7500, 'refundPaise': 75000, 'operatorGetsPaise': -67500},
        ],
        'queries': <Object?>[
          <String, Object?>{'queryId': 'q1', 'text': 'Why is b3 included?', 'reply': null},
        ],
        'hold': null,
      });
      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(2000, 1000));
      await open(tester, AdminRoutes.settlements);

      await tapOn(tester, find.text('View').first);
      expect(find.text('ABRP60001'), findsOneWidget);
      expect(find.text('Refund · ABRP60002'), findsOneWidget);
      expect(find.textContaining('net = gross - commission - refunds + adjustments + carried forward'), findsOneWidget);
      expect(find.text('Why is b3 included?'), findsOneWidget);
      expect(find.text('Reply'), findsOneWidget);
      expect(find.text('Download statement'), findsOneWidget);
    });

    testWidgets('the GST statement button says draft and the download says so too', (tester) async {
      final backend = backendWith(Persona.superAdmin);
      backend.overrides['GET admin/settlements/gst-statement'] = (_) => const FakeResponse(200, 'DRAFT - NOT ACCOUNTANT-APPROVED');
      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(2000, 1000));
      await open(tester, AdminRoutes.settlements);
      browser.lastDownloadName = null;

      await tapOn(tester, find.text('GST statement (draft)'));
      expect(browser.lastDownloadName, startsWith('gst-statement-DRAFT-'));
      expect(find.textContaining('DRAFT - NOT ACCOUNTANT-APPROVED'), findsOneWidget);
    });

    testWidgets('Payout file and Export CSV download what the server makes', (tester) async {
      final backend = backendWith(Persona.superAdmin);
      backend.overrides['GET admin/settlements/payout-file'] = (_) => const FakeResponse(200, 'Settlement,Operator');
      backend.overrides['GET admin/settlements/export?format=csv'] = (_) => const FakeResponse(200, 'Settlement,Operator');
      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(2000, 1000));
      await open(tester, AdminRoutes.settlements);

      browser.lastDownloadName = null;
      await tapOn(tester, find.text('Payout file'));
      expect(browser.lastDownloadName, startsWith('payout-file-'));
      browser.lastDownloadName = null;
      await tapOn(tester, find.text('Export CSV'));
      expect(browser.lastDownloadName, startsWith('settlements-'));
    });

    testWidgets('a view-only role sees the list but none of the buttons', (tester) async {
      final backend = backendWith(
        const Persona(name: 'Viewer', userType: 'STAFF', roleKey: 'VIEWER', permissions: <String>{'settlements.read'}),
      );
      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(2000, 1000));
      await open(tester, AdminRoutes.settlements);

      expect(find.text('ST-6001'), findsOneWidget);
      for (final label in <String>['Generate', 'Payout file', 'GST statement (draft)', 'Export CSV', 'Approve', 'Hold', 'Mark paid']) {
        expect(find.text(label), findsNothing, reason: label);
      }
      expect(find.text('View'), findsWidgets);
    });
  });
}
