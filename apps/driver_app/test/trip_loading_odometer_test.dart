import 'dart:async';

import 'package:dio/dio.dart';
import 'package:driver_app/app/providers.dart';
import 'package:driver_app/features/driver_core/driver_core_driver_screen.dart';
import 'package:driver_app/features/driver_rules/driver_rules_driver_screen.dart';
import 'package:driver_app/routing/driver_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_network/shared_network.dart';

import 'support/signed_in_driver.dart';
import 'test_localizations.dart';

class _SignedIn implements AuthTokenSource {
  @override
  Future<String?> accessToken() async => 'test-driver-token';

  @override
  Future<bool> refreshAccessToken() async => false;

  @override
  Future<void> onSessionRejected() async {}
}

Widget _app(Future<FakeResponse> Function(String path, RecordedRequest request) handler, Widget screen) {
  final client = ApiClient(
    config: AppConfig(
      environment: AppEnvironment.test,
      appKind: AppKind.driver,
      apiBaseUrl: Uri.parse('http://localhost:4000'),
      clientType: ClientType.mobile,
    ),
    dio: Dio()
      ..httpClientAdapter = FakeHttpAdapter((req) => handler(req.path.replaceFirst(RegExp(r'^/'), ''), req)),
    logger: DeveloperLogger(),
  )..attachTokenSource(_SignedIn());
  return ProviderScope(
    overrides: [driverApiClientProvider.overrideWithValue(client), signedInDriverOverride],
    child: MaterialApp.router(
      localizationsDelegates: driverTestLocalizationsDelegates,
      routerConfig: GoRouter(
        initialLocation: '/under-test',
        routes: [
          GoRoute(path: '/under-test', builder: (_, _) => Scaffold(body: screen)),
          GoRoute(path: DriverRoutes.home, builder: (_, _) => const Scaffold(body: Text('home'))),
        ],
      ),
    ),
  );
}

Future<void> _settle(WidgetTester tester) async {
  for (var i = 0; i < 8; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}

void main() {
  group('Your Trip while the trips are not here', () {
    testWidgets('loading shows a spinner, not "No active trip"', (tester) async {
      final gate = Completer<FakeResponse>();
      await tester.pumpWidget(_app((_, _) => gate.future, const DriverTripScreen()));
      await _settle(tester);
      expect(find.byType(CircularProgressIndicator), findsOneWidget);
      expect(find.text('No active trip assigned for today.'), findsNothing);

      gate.complete(FakeResponse.ok(<Object?>[]));
      await _settle(tester);
      expect(find.text('No active trip assigned for today.'), findsOneWidget);
    });

    testWidgets('a failed load says why and can be retried', (tester) async {
      var fail = true;
      await tester.pumpWidget(_app((_, _) async {
        return fail
            ? FakeResponse.error(503, 'SERVICE_UNAVAILABLE', message: 'The service is busy.')
            : FakeResponse.ok(<Object?>[]);
      }, const DriverTripScreen()));
      await _settle(tester);
      expect(find.text('The service is busy.'), findsOneWidget);
      expect(find.text('No active trip assigned for today.'), findsNothing);

      fail = false;
      await tester.tap(find.text('Retry'));
      await _settle(tester);
      expect(find.text('No active trip assigned for today.'), findsOneWidget);
    });
  });

  group('the odometer is asked once', () {
    Map<String, Object?> item(String id, String label, String type) => <String, Object?>{
      'id': id,
      'label': label,
      'type': type,
      'level': 'BLOCK',
    };

    Future<List<Object?>> endTrip(WidgetTester tester, List<Object?> items, Key field) async {
      tester.view.physicalSize = const Size(800, 1600);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);
      final sent = <Object?>[];
      await tester.pumpWidget(_app((path, req) async {
        if (path == 'driver/trips/t1/end-checklist') {
          if (req.method == 'POST') {
            sent.add(req.body);
            return FakeResponse.ok(<String, Object?>{'success': true});
          }
          return FakeResponse.ok(<String, Object?>{'route': 'A to B', 'bus': 'X', 'items': items});
        }
        return FakeResponse.ok(<Object?>[]);
      }, const DriverEndTripChecklistScreen(tripId: 't1')));
      await _settle(tester);
      expect(find.byType(TextField), findsOneWidget);
      await tester.enterText(find.byKey(field), '1560');
      await tester.tap(find.byKey(const Key('end-trip')));
      await _settle(tester);
      return sent;
    }

    testWidgets('the checklist question is the only box and feeds the reports', (tester) async {
      final sent = await endTrip(
        tester,
        <Object?>[item('odo_end', 'End odometer reading (km)', 'number')],
        const Key('answer-odo_end'),
      );
      final body = sent.single! as Map;
      expect(body['odometer'], 1560);
      expect((body['items'] as List).single, containsPair('value', '1560'));
      expect(find.byKey(const Key('odometer')), findsNothing);
    });

    testWidgets('without such a question the separate box stays', (tester) async {
      final sent = await endTrip(tester, <Object?>[], const Key('odometer'));
      expect((sent.single! as Map)['odometer'], 1560);
    });
  });
}
