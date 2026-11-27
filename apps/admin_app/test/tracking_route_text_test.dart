// The tracking list as the backend sends it (route {from, to}, no operator)
// never shows a Dart map such as "{from: …, to: …}" on screen.
import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_admin.dart';

void main() {
  testWidgets('Live tracking shows the route as "from → to"', (tester) async {
    final backend = FakeBackend(Persona.superAdmin);
    backend.overrides['GET admin/tracking/trips'] = (_) => FakeResponse.ok(<Object?>[
      <String, Object?>{
        'tripId': 'trip-1',
        'busRegistration': 'TS 08 UB 9999',
        'route': <String, Object?>{'from': 'Hyderabad', 'to': 'Vijayawada'},
        'operator': <String, Object?>{'id': 'op-1', 'name': null},
        'driverName': 'Praveen',
        'speed': 72,
        'state': 'LIVE',
      },
    ]);
    final app = TestAdmin.signedIn(backend);
    await app.pump(tester, size: const Size(1600, 1000));
    await open(tester, AdminRoutes.tracking);

    expect(find.textContaining('Hyderabad → Vijayawada'), findsWidgets);
    expect(find.textContaining('{'), findsNothing);
    expect(find.textContaining('null'), findsNothing);
  });
}
