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
}
