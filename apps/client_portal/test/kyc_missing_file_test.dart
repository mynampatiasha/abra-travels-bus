import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_portal.dart';

void main() {
  testWidgets('a company with no verification file is told, with "Try again", not left spinning', (tester) async {
    final backend = FakeBackend(Persona.owner);
    backend.clientKyc = <String, Object?>{'approved': false};
    backend.overrides['GET client/kyc'] = (_) => FakeResponse.error(404, 'RESOURCE_NOT_FOUND');

    final app = TestPortal.signedIn(backend);
    await app.pump(tester);

    expect(find.text('Try again'), findsOneWidget);
    expect(find.byType(CircularProgressIndicator), findsNothing);
  });
}
