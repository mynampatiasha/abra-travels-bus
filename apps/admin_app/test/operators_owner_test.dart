import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/test_admin.dart';

void main() {
  testWidgets('operators list shows "No owner yet" instead of raw map or null', (tester) async {
    final backend = FakeBackend(Persona.superAdmin)
      ..add('operators', <String, Object?>{
        'id': 'op-with-owner',
        'name': 'Kavita Travels',
        'city': 'Hyderabad',
        'owner': <String, Object?>{
          'name': 'Kavita Rao',
          'email': 'kavita@example.com',
          'phone': '9876543210',
        },
        'status': 'ACTIVE',
        'joinedAt': '2026-01-01T00:00:00.000Z',
      })
      ..add('operators', <String, Object?>{
        'id': 'op-without-owner',
        'name': 'Sunrise Coaches',
        'city': 'Vijayawada',
        'owner': <String, Object?>{
          'name': null,
          'email': null,
          'phone': null,
        },
        'status': 'ACTIVE',
        'joinedAt': '2026-02-01T00:00:00.000Z',
      });

    final admin = TestAdmin.signedIn(backend);
    await admin.pump(tester, size: const Size(1440, 900));

    await open(tester, AdminRoutes.operators);

    // Operator with owner shows the owner's real name
    expect(find.textContaining('Kavita Rao'), findsAtLeastNWidgets(1));

    // Operator without owner shows "No owner yet"
    expect(find.textContaining('No owner yet'), findsAtLeastNWidgets(1));

    // Must never show raw map or null string representations
    expect(find.textContaining('{name: null'), findsNothing);
    expect(find.textContaining('Instance of'), findsNothing);
  });
}
