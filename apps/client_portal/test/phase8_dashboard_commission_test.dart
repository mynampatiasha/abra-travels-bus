// Phase 8: the operator dashboard and commission page show the backend's numbers; nothing is a
// placeholder or computed on the device.
import 'package:client_portal/routing/portal_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_portal.dart';

const _owner = Persona(
  name: 'Omar Operator',
  userType: 'OPERATOR_STAFF',
  roleKey: 'OPERATOR_ADMIN',
  operatorId: operatorAId,
  permissions: <String>{'bookings.read', 'fares.read', 'documents.view', 'buses.read', 'trips.read'},
);

Map<String, Object?> card(String key, num? value, String unit) => <String, Object?>{'key': key, 'label': key, 'value': value, 'unit': unit, 'note': '', 'goTo': '/bookings'};

FakeBackend withDashboard() {
  final backend = FakeBackend(_owner);
  backend.overrides['GET client/dashboard'] = (_) => FakeResponse.ok(<String, Object?>{
    'cards': <Object?>[
      card('bookingsToday', 7, 'count'),
      card('earnings7d', 1234500, 'paise'),
      card('occupancy', 64, 'percent'),
      card('upcomingTrips', 12, 'count'),
      card('activeBuses', 5, 'count'),
      card('liveNow', 2, 'count'),
      card('driversOnDuty', 3, 'count'),
      card('rating', null, 'count'),
    ],
    'attention': <Object?>[
      <String, Object?>{'key': 'noDriver', 'title': 'Trips in the next 48 hours without a driver', 'count': 2, 'goTo': '/trips'},
    ],
    'bookingsByDay': <Object?>[<String, Object?>{'day': '2026-11-19', 'bookings': 7}],
    'earningsByDay': <Object?>[<String, Object?>{'day': '2026-11-19', 'earningsPaise': 1234500}],
    'bookingStatus': <Object?>[<String, Object?>{'status': 'CONFIRMED', 'count': 6}, <String, Object?>{'status': 'CANCELLED', 'count': 1}],
    'occupancyByRoute': <Object?>[<String, Object?>{'route': 'Vijayawada to Guntur', 'trips': 4, 'occupancyPercent': 64}],
  });
  backend.overrides['GET client/commission'] = (_) => FakeResponse.ok(<String, Object?>{
    'rules': <Object?>[<String, Object?>{'id': 'r1', 'scope': 'OPERATOR', 'targetName': 'Krishna Coaches', 'commission': '8%', 'effectiveFrom': '2026-10-01T00:00:00.000Z'}],
    'default': <String, Object?>{'commission': '10%'},
    'routes': <Object?>[<String, Object?>{'id': 'route1', 'name': 'Vijayawada to Guntur'}],
    'busTypes': <Object?>[],
  });
  backend.overrides['POST client/commission/calculate'] = (_) => FakeResponse.ok(<String, Object?>{
    'rule': <String, Object?>{'commission': '8%'},
    'amounts': <String, Object?>{'operatorFare': 50000, 'commission': 4000, 'fareShown': 54000, 'gst': 2700, 'convenienceFee': 1000, 'customerPays': 57700, 'operatorReceives': 50000},
    'gstPct': 5,
  });
  return backend;
}

void main() {
  testWidgets('dashboard: every number card comes from GET client/dashboard; attention items show', (tester) async {
    final app = TestPortal.signedIn(withDashboard());
    await app.pump(tester, size: const Size(1600, 1400));
    await open(tester, PortalRoutes.dashboard);
    expect(find.text('7'), findsWidgets);
    expect(find.text('₹12,345'), findsOneWidget);
    expect(find.text('64%'), findsOneWidget);
    expect(find.text('12'), findsWidgets);
    expect(find.textContaining('Trips in the next 48 hours without a driver: 2'), findsOneWidget);
    expect(find.text('Not connected yet'), findsNothing);
  });

  testWidgets('commission: shows the rules that apply and the server calculation', (tester) async {
    final app = TestPortal.signedIn(withDashboard());
    await app.pump(tester, size: const Size(1600, 1400));
    await open(tester, PortalRoutes.commission);
    expect(find.text('Your company: Krishna Coaches'), findsOneWidget);
    expect(find.text('8%'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('fare')), '500');
    await tester.tap(find.byKey(const Key('calculate')));
    await settle(tester);
    final sent = app.requestsTo('client/commission/calculate', 'POST').single.body! as Map;
    expect(sent['farePerSeatPaise'], 50000);
    expect(find.byKey(const Key('amount-customerPays')), findsOneWidget);
    expect(find.text('₹577'), findsOneWidget);
    expect(find.text('Not connected yet'), findsNothing);
  });
}
