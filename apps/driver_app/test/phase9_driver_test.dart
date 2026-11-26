import 'package:dio/dio.dart';
import 'package:driver_app/app/providers.dart';
import 'package:driver_app/features/driver_reports/driver_reports_driver_screen.dart';
import 'package:driver_app/features/driver_rules/driver_rules_driver_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/signed_in_driver.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';
import 'test_localizations.dart';

class _SignedIn implements AuthTokenSource {
  @override
  Future<String?> accessToken() async => 'test-driver-token';
  @override
  Future<bool> refreshAccessToken() async => false;
  @override
  Future<void> onSessionRejected() async {}
}

String _path(RecordedRequest r) => r.path.replaceFirst(RegExp(r'^/'), '');

(FakeHttpAdapter, Widget) _app(Future<FakeResponse> Function(RecordedRequest) handler, Widget screen) {
  final adapter = FakeHttpAdapter(handler);
  final client = ApiClient(
    config: AppConfig(
      environment: AppEnvironment.test,
      appKind: AppKind.driver,
      apiBaseUrl: Uri.parse('http://localhost:4000'),
      clientType: ClientType.mobile,
    ),
    dio: Dio()..httpClientAdapter = adapter,
    logger: DeveloperLogger(),
  )..attachTokenSource(_SignedIn());
  final router = GoRouter(
    initialLocation: '/screen',
    routes: [
      GoRoute(path: '/screen', builder: (_, _) => screen),
      GoRoute(path: '/home', builder: (_, _) => const Scaffold(body: Text('HOME'))),
    ],
  );
  return (
    adapter,
    ProviderScope(
      overrides: [driverApiClientProvider.overrideWithValue(client), signedInDriverOverride],
      child: MaterialApp.router(
        localizationsDelegates: driverTestLocalizationsDelegates,
        routerConfig: router,
      ),
    ),
  );
}

Map<String, Object?> _checklist() => <String, Object?>{
      'tripCode': 'T1',
      'route': 'Hyderabad to Bengaluru',
      'busRegistration': 'TS 09 AB 1234',
      'items': <Object?>[
        <String, Object?>{'id': 'licence_valid', 'label': 'Your driving licence is valid', 'type': 'auto', 'level': 'BLOCK', 'locked': true, 'autoResult': {'ok': true, 'msg': 'Valid till 1 Jan 2030'}},
        <String, Object?>{'id': 'rest', 'label': 'Enough rest', 'type': 'auto', 'level': 'BLOCK', 'autoResult': {'ok': true, 'msg': '12 hours since the last trip'}},
        <String, Object?>{'id': 'tyres', 'label': 'Tyres checked', 'type': 'yesno', 'bad': 'No', 'level': 'BLOCK'},
        <String, Object?>{'id': 'clean', 'label': 'Bus is clean', 'type': 'yesno', 'bad': 'No', 'level': 'WARN'},
      ],
    };

void _tall(WidgetTester tester) {
  tester.view.physicalSize = const Size(800, 3000);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
}

/// Opens [form] on top of a launcher page, the way the reports tab does, so Navigator.pop works.
class _Launcher extends StatelessWidget {
  const _Launcher(this.form);
  final Widget form;

  @override
  Widget build(BuildContext context) => Scaffold(
        body: Center(
          child: ElevatedButton(
            key: const Key('open-form'),
            onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => form)),
            child: const Text('Open'),
          ),
        ),
      );
}

void main() {
  group('Before you start', () {
    testWidgets('shows automatic checks and answer items; Start trip waits for the blocking item', (tester) async {
      _tall(tester);
      final (adapter, app) = _app((r) async {
        if (_path(r) == 'driver/trips/t1/checklist' && r.method == 'GET') return FakeResponse.ok(_checklist());
        return FakeResponse.error(404, 'NOT_FOUND');
      }, const DriverPreTripChecklistScreen(tripId: 't1'));
      await tester.pumpWidget(app);
      await tester.pumpAndSettle();

      expect(find.text('Automatic checks'), findsOneWidget);
      expect(find.text('Valid till 1 Jan 2030'), findsOneWidget);
      expect(find.text('Tyres checked'), findsOneWidget);
      FilledButton start() => tester.widget<FilledButton>(find.byKey(const Key('start-trip')));
      expect(start().onPressed, isNull);

      await tester.tap(find.byKey(const Key('answer-tyres-Yes')));
      await tester.pump();
      expect(start().onPressed, isNotNull);
      expect(adapter.requests.where((r) => r.method == 'POST'), isEmpty);
    });

    testWidgets('round 3: missing licence data shows the plain message and blocks; location is a question the driver answers', (tester) async {
      _tall(tester);
      final (adapter, app) = _app((r) async {
        final p = _path(r);
        if (p == 'driver/trips/t1/checklist' && r.method == 'GET') {
          return FakeResponse.ok(<String, Object?>{
            'tripCode': 'T1',
            'route': 'Hyderabad to Bengaluru',
            'busRegistration': 'TS 09 AB 1234',
            'items': <Object?>[
              <String, Object?>{'id': 'licence_valid', 'label': 'Your driving licence is valid', 'type': 'auto', 'level': 'BLOCK', 'locked': true, 'autoResult': {'ok': false, 'msg': 'No licence expiry date on file. Ask your operator to add it.'}},
              <String, Object?>{'id': 'bus_docs_valid', 'label': 'Bus papers are valid', 'type': 'auto', 'level': 'BLOCK', 'locked': true, 'autoResult': {'ok': false, 'msg': 'No bus papers on file for this bus. Ask your operator to add them.'}},
              <String, Object?>{'id': 'location_on', 'label': 'Location sharing is on', 'type': 'yesno', 'bad': 'No', 'level': 'BLOCK', 'locked': true, 'hint': 'Is location sharing on? Switch it on in your phone settings, then answer Yes.'},
            ],
          });
        }
        return FakeResponse.error(404, 'NOT_FOUND');
      }, const DriverPreTripChecklistScreen(tripId: 't1'));
      await tester.pumpWidget(app);
      await tester.pumpAndSettle();

      expect(find.text('No licence expiry date on file. Ask your operator to add it.'), findsOneWidget);
      expect(find.text('No bus papers on file for this bus. Ask your operator to add them.'), findsOneWidget);
      expect(find.byKey(const Key('hint-location_on')), findsOneWidget);
      expect(find.text('Is location sharing on? Switch it on in your phone settings, then answer Yes.'), findsOneWidget);
      await tester.tap(find.byKey(const Key('answer-location_on-Yes')));
      await tester.pump();
      // a failed locked automatic check still blocks the start
      expect(tester.widget<FilledButton>(find.byKey(const Key('start-trip'))).onPressed, isNull);
      expect(adapter.requests.where((r) => r.method == 'POST'), isEmpty);
    });

    testWidgets('sends the answers, starts the trip and goes home', (tester) async {
      _tall(tester);
      final (adapter, app) = _app((r) async {
        final p = _path(r);
        if (p == 'driver/trips/t1/checklist' && r.method == 'GET') return FakeResponse.ok(_checklist());
        if (p == 'driver/trips/t1/checklist' && r.method == 'POST') return FakeResponse.ok(<String, Object?>{'result': 'PASSED'});
        if (p == 'driver/trips/t1/start') return FakeResponse.ok(<String, Object?>{'status': 'IN_TRANSIT'});
        if (p == 'driver/trips') return FakeResponse.ok(<Object?>[]);
        return FakeResponse.error(404, 'NOT_FOUND');
      }, const DriverPreTripChecklistScreen(tripId: 't1'));
      await tester.pumpWidget(app);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('answer-tyres-Yes')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('start-trip')));
      await tester.pumpAndSettle();

      final posts = adapter.requests.where((r) => r.method == 'POST').toList();
      expect(_path(posts[0]), 'driver/trips/t1/checklist');
      expect((posts[0].body as Map)['items'], [
        {'id': 'tyres', 'label': 'Tyres checked', 'value': 'Yes', 'files': <Object?>[]},
      ]);
      expect(_path(posts[1]), 'driver/trips/t1/start');
      expect(find.text('HOME'), findsOneWidget);
    });

    testWidgets('shows the server reason in plain words when the start is refused', (tester) async {
      _tall(tester);
      final (_, app) = _app((r) async {
        final p = _path(r);
        if (p == 'driver/trips/t1/checklist' && r.method == 'GET') return FakeResponse.ok(_checklist());
        if (p == 'driver/trips/t1/checklist') return FakeResponse.ok(<String, Object?>{});
        if (p == 'driver/trips/t1/start') {
          return FakeResponse.error(400, 'VALIDATION_FAILED', message: 'You cannot start yet: "Tyres checked" is not OK.');
        }
        return FakeResponse.error(404, 'NOT_FOUND');
      }, const DriverPreTripChecklistScreen(tripId: 't1'));
      await tester.pumpWidget(app);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('answer-tyres-Yes')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('start-trip')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('checklist-error')), findsOneWidget);
      expect(find.textContaining('You cannot start yet'), findsOneWidget);
      expect(find.text('HOME'), findsNothing);
    });

    testWidgets('a bad answer to a must-pass item asks for a written reason', (tester) async {
      _tall(tester);
      final (_, app) = _app((r) async => FakeResponse.ok(_checklist()), const DriverPreTripChecklistScreen(tripId: 't1'));
      await tester.pumpWidget(app);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('answer-tyres-No')));
      await tester.pump();
      expect(find.byKey(const Key('override-reason')), findsOneWidget);
      expect(tester.widget<FilledButton>(find.byKey(const Key('start-trip'))).onPressed, isNull);
      await tester.enterText(find.byKey(const Key('override-reason')), 'Pressure topped up at the garage');
      await tester.pump();
      expect(tester.widget<FilledButton>(find.byKey(const Key('start-trip'))).onPressed, isNotNull);
    });
  });

  group('End of trip', () {
    testWidgets('End trip sends the answers and goes home', (tester) async {
      _tall(tester);
      final (adapter, app) = _app((r) async {
        final p = _path(r);
        if (p == 'driver/trips/t1/end-checklist' && r.method == 'GET') {
          return FakeResponse.ok(<String, Object?>{
            'route': 'Hyderabad to Bengaluru',
            'busRegistration': 'TS 09 AB 1234',
            'items': <Object?>[
              <String, Object?>{'id': 'clean', 'label': 'Bus left clean', 'type': 'yesno', 'bad': 'No', 'level': 'WARN'},
            ],
          });
        }
        if (p == 'driver/trips/t1/end-checklist') return FakeResponse.ok(<String, Object?>{'check': {}, 'trip': {}});
        if (p == 'driver/trips') return FakeResponse.ok(<Object?>[]);
        return FakeResponse.error(404, 'NOT_FOUND');
      }, const DriverEndTripChecklistScreen(tripId: 't1'));
      await tester.pumpWidget(app);
      await tester.pumpAndSettle();
      expect(find.text('Bus left clean'), findsOneWidget);
      await tester.tap(find.byKey(const Key('answer-clean-Yes')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('end-trip')));
      await tester.pumpAndSettle();
      final post = adapter.requests.firstWhere((r) => r.method == 'POST');
      expect(_path(post), 'driver/trips/t1/end-checklist');
      expect(find.text('HOME'), findsOneWidget);
    });
  });

  group('Reports', () {
    Future<FakeResponse> api(RecordedRequest r) async {
      switch (_path(r)) {
        case 'driver/reports/due':
          return FakeResponse.ok(<String, Object?>{
            'dueCount': 1,
            'overdueCount': 0,
            'dueList': [
              {
                'key': 'daily|2026-11-09',
                'type': {'id': 'daily', 'name': 'Daily report', 'freq': 'DAILY'},
                'period': '2026-11-09',
                'label': 'Mon, 9 Nov',
                'state': 'DUE',
                'report': null,
              },
            ],
          });
        case 'driver/reports/types':
          return FakeResponse.ok([
            {'id': 'incident', 'name': 'Incident report', 'freq': 'EVENT'},
            {'id': 'daily', 'name': 'Daily report', 'freq': 'DAILY'},
          ]);
        case 'driver/reports':
          if (r.method == 'POST') return FakeResponse.ok(<String, Object?>{'status': 'SUBMITTED'});
          return FakeResponse.ok([
            {'id': 'r1', 'typeId': 'daily', 'typeName': 'Daily report', 'period': '2026-11-08', 'status': 'RETURNED', 'reviewComment': 'Add the fuel bill'},
          ]);
        case 'driver/reports/preview':
          return FakeResponse.ok(<String, Object?>{
            'period': '2026-11-09',
            'snapshot': <String, Object?>{},
            'questions': [
              {'id': 'trips', 'label': 'Trips today', 'type': 'auto', 'computedValue': '2 of 2 trips completed'},
              {'id': 'fuel_l', 'label': 'Fuel filled (litres)', 'type': 'number'},
              {'id': 'incident', 'label': 'Any incident today?', 'type': 'yesno', 'required': true},
            ],
          });
      }
      return FakeResponse.error(404, 'NOT_FOUND');
    }

    testWidgets('lists due reports, event reports and the sent-back note from the real API', (tester) async {
      _tall(tester);
      final (_, app) = _app(api, const Scaffold(body: DriverReportsScreen()));
      await tester.pumpWidget(app);
      await tester.pumpAndSettle();
      expect(find.textContaining('Daily report · Mon, 9 Nov'), findsOneWidget);
      expect(find.byKey(const Key('event-incident')), findsOneWidget);
      expect(find.byKey(const Key('event-daily')), findsNothing);
      expect(find.textContaining('Add the fuel bill'), findsOneWidget);
    });

    testWidgets('Reports tab shows AbraTopBar with "Reports" exactly once', (tester) async {
      _tall(tester);
      final (_, app) = _app(api, const Scaffold(body: DriverReportsScreen()));
      await tester.pumpWidget(app);
      await tester.pumpAndSettle();

      expect(find.byType(AbraTopBar), findsOneWidget);
      expect(find.text('Reports'), findsOneWidget);
    });

    testWidgets('the report form shows frozen system numbers and sends the answers', (tester) async {
      _tall(tester);
      final (adapter, app) = _app(api, const _Launcher(DriverReportFormScreen(typeId: 'daily', typeName: 'Daily report', period: '2026-11-09')));
      await tester.pumpWidget(app);
      await tester.tap(find.byKey(const Key('open-form')));
      await tester.pumpAndSettle();
      expect(find.text('2 of 2 trips completed'), findsOneWidget);
      await tester.enterText(find.byKey(const Key('q-fuel_l')), '45');
      await tester.tap(find.byKey(const Key('q-incident-No')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('send-report')));
      await tester.pumpAndSettle();
      final post = adapter.requests.firstWhere((r) => r.method == 'POST');
      final body = post.body as Map;
      expect(body['submit'], true);
      expect(body['answers'], {'fuel_l': 45, 'incident': 'No'});
    });

    testWidgets('a refused report shows the server reason', (tester) async {
      _tall(tester);
      final (_, app) = _app((r) async {
        if (_path(r) == 'driver/reports' && r.method == 'POST') {
          return FakeResponse.error(400, 'VALIDATION_FAILED', message: 'Please answer: Any incident today?');
        }
        return api(r);
      }, const _Launcher(DriverReportFormScreen(typeId: 'daily', typeName: 'Daily report', period: '2026-11-09')));
      await tester.pumpWidget(app);
      await tester.tap(find.byKey(const Key('open-form')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('send-report')));
      await tester.pumpAndSettle();
      expect(find.text('Please answer: Any incident today?'), findsOneWidget);
    });
  });
}
