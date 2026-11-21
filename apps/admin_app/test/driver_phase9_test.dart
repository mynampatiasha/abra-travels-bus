import 'package:admin_app/core/browser_files.dart' as files;
import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_admin.dart';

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
            {'id': 'notes', 'label': 'Notes for the team', 'type': 'text'},
          ],
        },
      ],
    };

const _viewOnly = Persona(
  name: 'View Only',
  userType: 'STAFF',
  roleKey: 'AUDITOR',
  permissions: {'driver-rules.read', 'driver-reports.read'},
);

Map<String, Object?> _report(String id, String status, {String driver = 'Ravi', String type = 'daily'}) => <String, Object?>{
      'id': id,
      'driver': driver,
      'driverId': 'd-$id',
      'typeId': type,
      'typeName': 'Daily report',
      'period': '2026-11-09',
      'status': status,
      'late': false,
      'operatorName': 'Phase 9 Express',
      'submittedAt': '2026-11-09T18:00:00.000Z',
      'snapshot': {
        'totals': {'trips': 2, 'done': 2, 'km': 640, 'pax': 55, 'noshow': 3, 'sos': 1, 'onTime': 100},
      },
      'answers': {'notes': 'All fine'},
    };

FakeBackend _backend(Persona persona, {List<Map<String, Object?>>? reports}) {
  final backend = FakeBackend(persona);
  backend.overrides['GET admin/driver-rules'] = (_) => FakeResponse.ok(_rules());
  backend.overrides['GET admin/driver-rules/export'] = (_) => FakeResponse.ok('csv');
  backend.overrides['GET admin/driver-reports'] = (req) {
    final status = req.options.queryParameters['status'];
    final all = reports ?? [_report('r1', 'SUBMITTED'), _report('r2', 'RETURNED', driver: 'Sita'), _report('r3', 'APPROVED', driver: 'Mohan')];
    return FakeResponse.ok(<String, Object?>{'items': status == null ? all : all.where((r) => r['status'] == status).toList(), 'total': all.length});
  };
  backend.overrides['GET admin/driver-reports/stats'] = (_) =>
      FakeResponse.ok(<String, Object?>{'dueOrLate': 1, 'waitingReview': 1, 'sentBack': 1, 'tripsPastFailedCheck': 2});
  backend.overrides['GET admin/driver-reports/missing'] = (_) => FakeResponse.ok([
        {'driverId': 'd9', 'driver': 'Kiran', 'operatorId': 'op1', 'operator': 'Phase 9 Express', 'reportType': 'Daily report', 'typeId': 'daily', 'period': '2026-11-10', 'due': '2026-11-10 22:00', 'state': 'OVERDUE'},
      ]);
  backend.overrides['GET admin/driver-reports/r1'] = (_) => FakeResponse.ok(_report('r1', 'SUBMITTED'));
  backend.overrides['GET admin/trip-checks'] = (_) => FakeResponse.ok(<String, Object?>{
        'items': [
          {'id': 'c1', 'driver': 'Ravi', 'route': 'HYD to BLR', 'kind': 'PRE', 'result': 'OVERRIDDEN', 'at': '2026-11-09T06:00:00.000Z', 'warnings': ['Tyres: No'], 'override': {'reason': 'Topped up'}},
        ],
        'total': 1,
      });
  return backend;
}

void main() {
  group('Admin Driver rules (defaults)', () {
    testWidgets('loads the defaults, shows the lock and every action', (tester) async {
      final app = TestAdmin.signedIn(_backend(Persona.superAdmin));
      await app.pump(tester, size: const Size(1600, 1200));
      await open(tester, AdminRoutes.driverRules);

      expect(find.text('Driver rules'), findsWidgets);
      expect(find.text('Your driving licence is valid'), findsOneWidget);
      expect(find.byIcon(Icons.lock), findsOneWidget);
      expect(find.text('Tyres checked'), findsOneWidget);
      expect(find.byKey(const Key('add-pre')), findsOneWidget);
      expect(find.byKey(const Key('export-csv')), findsOneWidget);
      expect(find.text('Push the minimum to every operator'), findsOneWidget);
      // the locked item cannot be removed
      expect(tester.widget<IconButton>(find.byKey(const Key('remove-pre-licence_valid'))).onPressed, isNull);
      expect(tester.widget<IconButton>(find.byKey(const Key('remove-pre-tyres'))).onPressed, isNotNull);
    });

    testWidgets('Add, Remove and Push send the right calls', (tester) async {
      final backend = _backend(Persona.superAdmin);
      final calls = <String>[];
      backend.overrides['POST admin/driver-rules/defaults/items'] = (req) {
        calls.add('POST items ${req.body}');
        return FakeResponse.ok(_rules(pre: [_item('tyres', 'Tyres checked'), _item('c1', 'Mirrors adjusted')]));
      };
      backend.overrides['DELETE admin/driver-rules/defaults/items/tyres?kind=pre'] = (_) {
        calls.add('DELETE tyres');
        return FakeResponse.ok(_rules(pre: [_item('licence_valid', 'Your driving licence is valid', locked: true, type: 'auto')]));
      };
      backend.overrides['POST admin/driver-rules/push-minimum'] = (_) {
        calls.add('POST push');
        return FakeResponse.ok(<String, Object?>{'added': 2, 'message': 'ok'});
      };
      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1200));
      await open(tester, AdminRoutes.driverRules);

      await tester.tap(find.byKey(const Key('add-pre')));
      await settle(tester);
      await tester.enterText(find.byKey(const Key('new-item-label')), 'Mirrors adjusted');
      await tester.tap(find.byKey(const Key('save-new-item')));
      await settle(tester);
      expect(find.text('Mirrors adjusted'), findsOneWidget);
      expect(calls.first, contains('Mirrors adjusted'));

      await tester.tap(find.byKey(const Key('remove-pre-tyres')));
      await settle(tester);
      expect(calls, contains('DELETE tyres'));

      await tester.tap(find.byKey(const Key('bulk-action')));
      await settle(tester);
      await tester.tap(find.byKey(const Key('confirm-bulk')));
      await settle(tester);
      expect(calls, contains('POST push'));
    });

    testWidgets('Add this question on a report, and Export CSV downloads', (tester) async {
      final backend = _backend(Persona.superAdmin);
      var asked = '';
      backend.overrides['POST admin/driver-rules/defaults/reports/daily/questions'] = (req) {
        asked = '${(req.body as Map)['label']}';
        return FakeResponse.ok(_rules());
      };
      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1200));
      await open(tester, AdminRoutes.driverRules);

      await tester.tap(find.text('Reports'));
      await settle(tester);
      await tester.tap(find.text('Daily report'));
      await settle(tester);
      await tester.tap(find.byKey(const Key('add-question-daily')));
      await settle(tester);
      await tester.enterText(find.byKey(const Key('new-question-label')), 'Fuel receipt number');
      await tester.tap(find.byKey(const Key('save-new-question')));
      await settle(tester);
      expect(asked, 'Fuel receipt number');

      await tester.tap(find.byKey(const Key('export-csv')));
      await settle(tester);
      expect(files.lastDownloadName, 'driver-rules.csv');
    });

    testWidgets('a view-only role sees no buttons', (tester) async {
      final app = TestAdmin.signedIn(_backend(_viewOnly));
      await app.pump(tester, size: const Size(1600, 1200));
      await open(tester, AdminRoutes.driverRules);
      expect(find.text('Tyres checked'), findsOneWidget);
      expect(find.byKey(const Key('add-pre')), findsNothing);
      expect(find.byKey(const Key('export-csv')), findsNothing);
      expect(find.byKey(const Key('bulk-action')), findsNothing);
      expect(find.byKey(const Key('remove-pre-tyres')), findsNothing);
    });
  });

  group('Admin Driver reports', () {
    testWidgets('loads the list and the four number cards', (tester) async {
      final app = TestAdmin.signedIn(_backend(Persona.superAdmin));
      await app.pump(tester, size: const Size(1600, 1200));
      await open(tester, AdminRoutes.driverReports);

      expect(find.textContaining('Ravi · Daily report · 2026-11-09'), findsOneWidget);
      expect(find.textContaining('Sita'), findsOneWidget);
      expect(find.text('Due or late'), findsOneWidget);
      expect(find.text('Waiting for review'), findsWidgets);
      expect(find.text('Sent back'), findsWidgets);
      expect(find.text('Trips past a failed check'), findsOneWidget);
      expect(find.byKey(const Key('filter-search')), findsOneWidget);
      expect(find.byKey(const Key('filter-status')), findsOneWidget);
      expect(find.byKey(const Key('filter-report')), findsOneWidget);
      expect(find.byKey(const Key('filter-driver')), findsOneWidget);
    });

    testWidgets('number cards open their records: waiting, due or late, failed checks', (tester) async {
      final app = TestAdmin.signedIn(_backend(Persona.superAdmin));
      await app.pump(tester, size: const Size(1600, 1200));
      await open(tester, AdminRoutes.driverReports);

      await tester.tap(find.byKey(const Key('card-waiting')));
      await settle(tester);
      expect(find.textContaining('Ravi · Daily report'), findsOneWidget);
      expect(find.textContaining('Sita'), findsNothing);

      await tester.tap(find.byKey(const Key('card-late')));
      await settle(tester);
      expect(find.textContaining('Kiran · Daily report'), findsOneWidget);
      expect(find.byKey(const Key('remind-d9')), findsOneWidget);

      await tester.tap(find.byKey(const Key('card-checks')));
      await settle(tester);
      expect(find.textContaining('HYD to BLR'), findsOneWidget);
      expect(find.textContaining('Reason: Topped up'), findsOneWidget);
    });

    testWidgets('Tell the operator sends the reminder; Export CSV downloads; a report opens with frozen numbers', (tester) async {
      final backend = _backend(Persona.superAdmin);
      Object? reminder;
      backend.overrides['POST admin/driver-reports/remind'] = (req) {
        reminder = req.body;
        return FakeResponse.ok(<String, Object?>{'sent': true});
      };
      backend.overrides['GET admin/driver-reports/export'] = (_) => FakeResponse.ok('csv');
      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1200));
      await open(tester, AdminRoutes.driverReports);

      await tester.tap(find.byKey(const Key('card-late')));
      await settle(tester);
      await tester.tap(find.byKey(const Key('remind-d9')));
      await settle(tester);
      expect(reminder, {'operatorId': 'op1', 'driverName': 'Kiran', 'reportType': 'Daily report', 'period': '2026-11-10'});

      await tester.tap(find.byKey(const Key('export-csv')));
      await settle(tester);
      expect(files.lastDownloadName, 'driver-reports.csv');

      await tester.tap(find.byKey(const Key('card-waiting')));
      await settle(tester);
      await tester.tap(find.byKey(const Key('report-r1')));
      await settle(tester);
      expect(find.text('Distance (km): 640'), findsOneWidget);
      expect(find.text('SOS alerts: 1'), findsOneWidget);
      expect(find.byKey(const Key('approve')), findsNothing); // approving is the owner's job
    });

    testWidgets('a view-only role gets no Export and no Tell the operator button', (tester) async {
      final app = TestAdmin.signedIn(_backend(_viewOnly));
      await app.pump(tester, size: const Size(1600, 1200));
      await open(tester, AdminRoutes.driverReports);
      expect(find.byKey(const Key('export-csv')), findsNothing);
      await tester.tap(find.byKey(const Key('card-late')));
      await settle(tester);
      expect(find.textContaining('Kiran'), findsOneWidget);
      expect(find.byKey(const Key('remind-d9')), findsNothing);
    });
  });
}
