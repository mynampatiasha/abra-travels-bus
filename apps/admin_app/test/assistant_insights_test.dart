import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_admin.dart';

/// The admin "Assistant insights" page shows the backend's numbers (counted
/// from the turn log); nothing is computed or invented on the device.
void main() {
  testWidgets('shows the numbers of GET /admin/assistant/insights and switches to 30 days', (tester) async {
    final backend = FakeBackend(Persona.superAdmin);
    final app = TestAdmin.signedIn(backend);
    final asked = <String>[];
    final real = app.adapter.handler;
    app.adapter.handler = (request) async {
      if (request.path != 'admin/assistant/insights') return real(request);
      final days = request.options.queryParameters['days'];
      asked.add('$days');
      return FakeResponse.ok(<String, Object?>{
        'days': days,
        'questions': days == 30 ? 412 : 96,
        'failed': 3,
        'errorRatePercent': 3,
        'averageMs': 1450,
        'slowestMs': 6100,
        'promptTokens': 52000,
        'completionTokens': 9000,
        'streamed': 40,
        'thumbsUp': 18,
        'thumbsDown': 2,
        'thumbsUpPercent': 90,
        'perApp': <Object?>[
          <String, Object?>{'app': 'customer', 'questions': 70, 'failed': 2},
          <String, Object?>{'app': 'driver', 'questions': 26, 'failed': 1},
        ],
        'topTools': <Object?>[
          <String, Object?>{'tool': 'where_is_my_bus', 'uses': 31},
        ],
        'latestFailures': <Object?>[
          <String, Object?>{'at': '2026-11-21T10:00:00.000Z', 'app': 'customer', 'error': 'The assistant is busy. Try again in a moment.'},
        ],
      });
    };
    await app.pump(tester, size: const Size(1600, 1000));
    await open(tester, AdminRoutes.assistantInsights);
    expect(find.text('Assistant insights'), findsWidgets);
    expect(find.text('96'), findsOneWidget);
    expect(find.text('90% of 20'), findsOneWidget);
    expect(find.text('where_is_my_bus'), findsOneWidget);
    expect(find.text('70 questions, 2 failed'), findsOneWidget);
    expect(find.text('The assistant is busy. Try again in a moment.'), findsOneWidget);
    await tester.tap(find.text('30 days'));
    await settle(tester);
    expect(find.text('412'), findsOneWidget);
    expect(asked, <String>['7', '30']);
  });
}
