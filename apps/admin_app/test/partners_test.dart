// Phase 10: the admin Partners page reads partners, wallet, keys, webhooks and API calls from the
// backend (/admin/partners ...). A key's secret is shown once, from the answer that made it.
import 'package:admin_app/features/sales/partners_api.dart' show webhookEvents;
import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_admin.dart';

const viewer = Persona(
  name: 'Vik Viewer',
  userType: 'STAFF',
  roleKey: 'SUPPORT',
  permissions: {'partners.read'},
);

FakeBackend withPartners(Persona persona) {
  final backend = FakeBackend(persona);
  final o = backend.overrides;
  o['GET admin/partners'] = (_) => FakeResponse.ok(<Object?>[
    <String, Object?>{
      'id': 'p1',
      'companyName': 'Yatra Agents Pvt Ltd',
      'contactName': 'Ravi Kumar',
      'email': 'ops@yatra.example',
      'phone': '9876500000',
      'useCase': 'Travel agency',
      'status': 'ACTIVE',
      'walletBalancePaise': 250000,
      'activeKeys': 1,
      'bookings': 3,
      'createdAt': '2026-11-01T00:00:00.000Z',
    },
  ]);
  o['GET admin/partners/p1/api-clients'] = (_) => FakeResponse.ok(<Object?>[
    <String, Object?>{
      'id': 'k1',
      'name': 'Booking server',
      'keyId': 'abk_0123456789abcdef01234567',
      'secretHint': 'x9Qz',
      'scopes': <Object?>['trip:read', 'booking:create'],
      'status': 'ACTIVE',
    },
  ]);
  o['GET admin/partners/p1/webhooks'] = (_) => FakeResponse.ok(<Object?>[]);
  o['GET admin/webhook-deliveries'] = (_) => FakeResponse.ok(<Object?>[
    <String, Object?>{'id': 'd1', 'eventType': 'booking.confirmed', 'status': 'FAILED', 'attempts': 7, 'lastError': 'The partner answered 503'},
  ]);
  o['GET admin/partners/p1/wallet'] = (_) => FakeResponse.ok(<Object?>[
    <String, Object?>{'id': 'w1', 'type': 'CREDIT', 'amountPaise': 300000, 'balanceAfterPaise': 300000, 'reference': 'NEFT-1', 'createdAt': '2026-11-02T00:00:00.000Z'},
  ]);
  o['GET admin/api-monitoring'] = (_) => FakeResponse.ok(<String, Object?>{
    'total': 12,
    'byStatus': <Object?>[
      <String, Object?>{'statusCode': 200, 'count': 11},
      <String, Object?>{'statusCode': 401, 'count': 1},
    ],
    'recent': <Object?>[],
  });
  o['POST admin/partners/p1/api-clients'] = (_) => FakeResponse.ok(<String, Object?>{
    'id': 'k2',
    'keyId': 'abk_new',
    'secret': 'abs_only-shown-once',
  });
  o['POST admin/webhook-deliveries/d1/retry'] = (_) => FakeResponse.ok(<String, Object?>{'id': 'd1', 'status': 'PENDING'});
  return backend;
}

Future<TestAdmin> openPartners(WidgetTester tester, Persona persona) async {
  final app = TestAdmin.signedIn(withPartners(persona));
  await app.pump(tester, size: const Size(1600, 1400));
  await open(tester, AdminRoutes.partners);
  return app;
}

void main() {
  testWidgets('lists partners with the wallet and keys from the server; a new key shows its secret once', (tester) async {
    final app = await openPartners(tester, Persona.superAdmin);
    expect(find.text('Yatra Agents Pvt Ltd'), findsOneWidget);
    expect(find.textContaining('Wallet ₹2,500 · 1 keys · 3 bookings'), findsOneWidget);

    await tester.tap(find.byKey(const Key('partner-p1')));
    await settle(tester);
    expect(find.text('Wallet: ₹2,500'), findsOneWidget);
    expect(find.textContaining('abk_0123456789abcdef01234567'), findsOneWidget);
    expect(find.text('API calls, last 24 hours: 12'), findsOneWidget);
    expect(find.text('401: 1'), findsOneWidget);

    await tester.tap(find.byKey(const Key('new-key')));
    await settle(tester);
    await tester.enterText(find.byKey(const Key('dialog-text')), 'Second server');
    await tester.tap(find.byKey(const Key('dialog-ok')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('pick-ok')));
    await settle(tester);
    final sent = app.requestsTo('admin/partners/p1/api-clients', 'POST').single.body! as Map;
    expect(sent['name'], 'Second server');
    expect((sent['scopes'] as List).length, 6);
    expect(find.text('abs_only-shown-once'), findsOneWidget);

    await tester.tap(find.text('Done'));
    await settle(tester);
    await tester.tap(find.text('Send again'));
    await settle(tester);
    expect(app.requestsTo('admin/webhook-deliveries/d1/retry', 'POST'), hasLength(1));
  });

  testWidgets('a read-only role sees the partners but no buttons that change them', (tester) async {
    await openPartners(tester, viewer);
    expect(find.text('Yatra Agents Pvt Ltd'), findsOneWidget);
    expect(find.byKey(const Key('add-partner')), findsNothing);
    await tester.tap(find.byKey(const Key('partner-p1')));
    await settle(tester);
    expect(find.byKey(const Key('new-key')), findsNothing);
    expect(find.byKey(const Key('add-money')), findsNothing);
    expect(find.text('Send again'), findsNothing);
    expect(find.text('Revoke'), findsNothing);
  });

  test('the webhook event list offers the trip events the backend sends', () {
    expect(
      webhookEvents,
      containsAll(<String>['trip.delayed', 'trip.cancelled', 'trip.departed', 'trip.arrived']),
    );
    // The first three stay first, in their order (the list is only appended to)
    expect(webhookEvents.take(3), ['booking.confirmed', 'booking.cancelled', 'refund.updated']);
  });
}
