import 'package:client_portal/core/browser_files.dart' as files;
import 'package:client_portal/routing/portal_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_portal.dart';

Map<String, Object?> _item(String id, String label, {bool locked = false, String level = 'BLOCK', String type = 'yesno'}) =>
    <String, Object?>{'id': id, 'label': label, 'type': type, 'level': level, 'scope': 'ALL', 'active': true, 'locked': locked, 'photo': false};

Map<String, Object?> _rules({List<Map<String, Object?>>? pre}) => <String, Object?>{
      'pre': pre ?? [_item('licence_valid', 'Your driving licence is valid', locked: true, type: 'auto'), _item('tyres', 'Tyres checked')],
      'end': [_item('clean', 'Bus left clean', level: 'WARN')],
      'reports': [
        {
          'id': 'daily',
          'name': 'Daily report',
          'freq': 'DAILY',
          'active': true,
          'fields': [
            {'id': 'trips', 'label': 'Trips today', 'type': 'auto'},
          ],
        },
      ],
    };

const _owner = Persona(
  name: 'Omar Operator',
  userType: 'OPERATOR_STAFF',
  roleKey: 'OPERATOR_ADMIN',
  operatorId: operatorAId,
  permissions: {
    'driver-rules.read', 'driver-rules.manage', 'driver-rules.export',
    'driver-reports.read', 'driver-reports.manage', 'driver-reports.export',
    'trips.read', 'operators.read',
  },
);

const _viewOnly = Persona(
  name: 'View Only',
  userType: 'OPERATOR_STAFF',
  roleKey: 'OPERATOR_VIEWER',
  operatorId: operatorAId,
  permissions: {'driver-rules.read', 'driver-reports.read', 'trips.read', 'operators.read'},
);

Map<String, Object?> _report(String id, String status, {String driver = 'Ravi'}) => <String, Object?>{
      'id': id,
      'driver': driver,
      'driverId': 'd-$id',
      'typeId': 'daily',
      'typeName': 'Daily report',
      'period': '2026-11-09',
      'status': status,
      'late': false,
      'submittedAt': '2026-11-09T18:00:00.000Z',
      'snapshot': {
        'totals': {'trips': 2, 'km': 640, 'pax': 55, 'noshow': 3},
      },
      'answers': {'notes': 'All fine'},
    };

FakeBackend _backend(Persona persona) {
  final backend = FakeBackend(persona);
  backend.overrides['GET client/driver-rules'] = (_) => FakeResponse.ok(_rules());
  backend.overrides['GET client/driver-rules/export'] = (_) => FakeResponse.ok('csv');
  backend.overrides['GET client/driver-reports'] = (req) {
    final status = req.options.queryParameters['status'];
    final all = [_report('r1', 'SUBMITTED'), _report('r2', 'RETURNED', driver: 'Sita')];
    return FakeResponse.ok(<String, Object?>{'items': status == null ? all : all.where((r) => r['status'] == status).toList(), 'total': 2});
  };
  backend.overrides['GET client/driver-reports/stats'] = (_) =>
      FakeResponse.ok(<String, Object?>{'dueOrLate': 1, 'waitingReview': 1, 'sentBack': 1, 'tripsPastFailedCheck': 0});
  backend.overrides['GET client/driver-reports/missing'] = (_) => FakeResponse.ok([
        {'driverId': 'd9', 'driver': 'Kiran', 'reportType': 'Daily report', 'typeId': 'daily', 'period': '2026-11-10', 'due': '2026-11-10 22:00', 'state': 'OVERDUE'},
      ]);
  backend.overrides['GET client/driver-reports/r1'] = (_) => FakeResponse.ok(_report('r1', 'SUBMITTED'));
  backend.overrides['GET client/trip-checks'] = (_) => FakeResponse.ok(<String, Object?>{'items': <Object?>[], 'total': 0});
  return backend;
}

void main() {
  group('Client portal Driver rules', () {
    testWidgets('loads the operator copy; Reset to Abra defaults asks first, then resets', (tester) async {
      final backend = _backend(_owner);
      var reset = false;
      backend.overrides['POST client/driver-rules/reset'] = (_) {
        reset = true;
        return FakeResponse.ok(_rules());
      };
      final app = TestPortal.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1200));
      await open(tester, PortalRoutes.driverRules);

      expect(find.text('Tyres checked'), findsOneWidget);
      expect(find.byIcon(Icons.lock), findsOneWidget);
      await tester.tap(find.byKey(const Key('bulk-action')));
      await settle(tester);
      expect(reset, isFalse);
      await tester.tap(find.byKey(const Key('confirm-bulk')));
      await settle(tester);
      expect(reset, isTrue);
    });

    testWidgets('Add and Remove an item, Export CSV downloads', (tester) async {
      final backend = _backend(_owner);
      Object? added;
      var removed = false;
      backend.overrides['POST client/driver-rules/items'] = (req) {
        added = req.body;
        return FakeResponse.ok(_rules(pre: [_item('tyres', 'Tyres checked'), _item('c1', 'Mirrors adjusted')]));
      };
      backend.overrides['DELETE client/driver-rules/items/tyres?kind=pre'] = (_) {
        removed = true;
        return FakeResponse.ok(_rules(pre: [_item('licence_valid', 'Your driving licence is valid', locked: true, type: 'auto')]));
      };
      final app = TestPortal.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1200));
      await open(tester, PortalRoutes.driverRules);

      await tester.tap(find.byKey(const Key('add-pre')));
      await settle(tester);
      await tester.enterText(find.byKey(const Key('new-item-label')), 'Mirrors adjusted');
      await tester.tap(find.byKey(const Key('save-new-item')));
      await settle(tester);
      expect((added as Map)['label'], 'Mirrors adjusted');
      expect(find.text('Mirrors adjusted'), findsOneWidget);

      await tester.tap(find.byKey(const Key('remove-pre-tyres')));
      await settle(tester);
      expect(removed, isTrue);

      await tester.tap(find.byKey(const Key('export-csv')));
      await settle(tester);
      expect(files.lastDownloadBytesName, 'driver-rules.csv');
    });

    testWidgets('a view-only role sees the list but no buttons', (tester) async {
      final app = TestPortal.signedIn(_backend(_viewOnly));
      await app.pump(tester, size: const Size(1600, 1200));
      await open(tester, PortalRoutes.driverRules);
      expect(find.text('Tyres checked'), findsOneWidget);
      expect(find.byKey(const Key('add-pre')), findsNothing);
      expect(find.byKey(const Key('bulk-action')), findsNothing);
      expect(find.byKey(const Key('export-csv')), findsNothing);
      expect(find.byKey(const Key('remove-pre-tyres')), findsNothing);
    });
  });

  group('Client portal Driver reports', () {
    testWidgets('Approve a waiting report', (tester) async {
      final backend = _backend(_owner);
      var approved = false;
      backend.overrides['POST client/driver-reports/r1/approve'] = (_) {
        approved = true;
        return FakeResponse.ok(_report('r1', 'APPROVED'));
      };
      final app = TestPortal.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1200));
      await open(tester, PortalRoutes.driverReports);

      await tester.tap(find.byKey(const Key('report-r1')));
      await settle(tester);
      expect(find.text('Distance (km): 640'), findsOneWidget);
      await tester.tap(find.byKey(const Key('approve')));
      await settle(tester);
      expect(approved, isTrue);
    });

    testWidgets('Send back needs a reason and sends it', (tester) async {
      final backend = _backend(_owner);
      Object? body;
      backend.overrides['POST client/driver-reports/r1/return'] = (req) {
        body = req.body;
        return FakeResponse.ok(_report('r1', 'RETURNED'));
      };
      final app = TestPortal.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1200));
      await open(tester, PortalRoutes.driverReports);

      await tester.tap(find.byKey(const Key('report-r1')));
      await settle(tester);
      await tester.tap(find.byKey(const Key('send-back')));
      await settle(tester);
      await tester.tap(find.byKey(const Key('confirm-send-back'))); // empty reason: nothing is sent
      await settle(tester);
      expect(body, isNull);
      await tester.tap(find.byKey(const Key('send-back')));
      await settle(tester);
      await tester.enterText(find.byKey(const Key('send-back-reason')), 'Add the fuel bill');
      await tester.tap(find.byKey(const Key('confirm-send-back')));
      await settle(tester);
      expect(body, {'comment': 'Add the fuel bill'});
    });

    testWidgets('number cards, filters, Remind the driver and Export CSV', (tester) async {
      final backend = _backend(_owner);
      Object? reminder;
      backend.overrides['POST client/driver-reports/remind'] = (req) {
        reminder = req.body;
        return FakeResponse.ok(<String, Object?>{'sent': true});
      };
      // the export follows the filters on screen (the Sent back card set status=RETURNED)
      backend.overrides['GET client/driver-reports/export?status=RETURNED'] = (_) => FakeResponse.ok('csv');
      final app = TestPortal.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1200));
      await open(tester, PortalRoutes.driverReports);

      expect(find.byKey(const Key('filter-search')), findsOneWidget);
      expect(find.byKey(const Key('filter-status')), findsOneWidget);
      expect(find.byKey(const Key('filter-report')), findsOneWidget);
      expect(find.byKey(const Key('filter-driver')), findsOneWidget);

      await tester.tap(find.byKey(const Key('card-returned')));
      await settle(tester);
      expect(find.textContaining('Sita'), findsOneWidget);
      expect(find.textContaining('Ravi'), findsNothing);

      await tester.tap(find.byKey(const Key('card-late')));
      await settle(tester);
      await tester.tap(find.byKey(const Key('remind-d9')));
      await settle(tester);
      expect(reminder, {'driverId': 'd9', 'driverName': 'Kiran', 'reportType': 'Daily report', 'period': '2026-11-10'});

      await tester.tap(find.byKey(const Key('export-csv')));
      await settle(tester);
      expect(files.lastDownloadBytesName, 'driver-reports.csv');
    });

    testWidgets('a view-only role cannot approve, remind or export', (tester) async {
      final app = TestPortal.signedIn(_backend(_viewOnly));
      await app.pump(tester, size: const Size(1600, 1200));
      await open(tester, PortalRoutes.driverReports);
      expect(find.byKey(const Key('export-csv')), findsNothing);
      await tester.tap(find.byKey(const Key('report-r1')));
      await settle(tester);
      expect(find.byKey(const Key('approve')), findsNothing);
      expect(find.byKey(const Key('send-back')), findsNothing);
    });
  });
}
