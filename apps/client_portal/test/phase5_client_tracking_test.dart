import 'package:client_portal/routing/portal_routes.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_portal.dart';

void main() {
  testWidgets('ClientLiveTrackingScreen displays section title and running fleet', (WidgetTester tester) async {
    final backend = FakeBackend(Persona.owner);
    backend.overrides['GET client/live'] = (req) => FakeResponse.ok(<String, dynamic>{
      'buses': [
        {
          'busRegistration': 'AP 09 TA 1234',
          'route': {'from': 'Hyderabad', 'to': 'Bangalore'},
          'driverName': 'Ramesh Kumar',
          'speed': 65,
          'state': 'LIVE',
          'progress': 40,
        }
      ],
      'sos': [
        {
          'customer': 'Ananya',
          'trip': 'HYD-BLR-01',
          'route': 'Hyderabad to Bangalore',
          'note': 'Medical emergency',
          'status': 'NEW',
          'at': '2026-11-05T08:00:00.000Z',
        }
      ],
    });

    final app = TestPortal.signedIn(backend);
    await app.pump(tester);
    await open(tester, PortalRoutes.liveTracking);

    expect(find.text('Live buses and safety'), findsOneWidget);
    expect(find.text('Where your running buses are, and any SOS from passengers.'), findsOneWidget);
    expect(find.textContaining('AP 09 TA 1234'), findsWidgets);
    expect(find.textContaining('Medical emergency'), findsWidgets);
  });

  testWidgets('ClientLiveTrackingScreen displays empty state when no buses running', (WidgetTester tester) async {
    final backend = FakeBackend(Persona.owner);
    backend.overrides['GET client/live'] = (req) => FakeResponse.ok(<String, dynamic>{
      'buses': <Map<String, dynamic>>[],
      'sos': <Map<String, dynamic>>[],
    });

    final app = TestPortal.signedIn(backend);
    await app.pump(tester);
    await open(tester, PortalRoutes.liveTracking);

    expect(find.text('Live buses and safety'), findsOneWidget);
    expect(find.text('No active live buses right now.'), findsOneWidget);
  });

  testWidgets('ClientLiveTrackingScreen displays active SOS banner with emergency notice', (WidgetTester tester) async {
    final backend = FakeBackend(Persona.owner);
    backend.overrides['GET client/live'] = (req) => FakeResponse.ok(<String, dynamic>{
      'buses': [
        {
          'busRegistration': 'TS 09 AB 8888',
          'route': {'from': 'Hyderabad', 'to': 'Vijayawada'},
          'driverName': 'Driver Suresh',
          'speed': 70,
          'state': 'LIVE',
          'progress': 60,
        }
      ],
      'sos': [
        {
          'customer': 'Kavita Devi',
          'trip': 'HYD-VIJ-02',
          'route': 'Hyderabad to Vijayawada',
          'note': 'Vehicle breakdown on highway',
          'status': 'ESCALATED',
          'at': '2026-11-05T09:30:00.000Z',
        }
      ],
    });

    final app = TestPortal.signedIn(backend);
    await app.pump(tester);
    await open(tester, PortalRoutes.liveTracking);

    expect(find.textContaining('SOS from'), findsWidgets);
    expect(find.textContaining('Kavita Devi'), findsWidgets);
    expect(find.textContaining('Vehicle breakdown on highway'), findsWidgets);
  });
}
