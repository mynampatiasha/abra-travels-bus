import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_admin.dart';

void main() {
  testWidgets('Super Admin sees SOS alert and can acknowledge it', (WidgetTester tester) async {
    final backend = FakeBackend(Persona.superAdmin);
    backend.overrides['GET admin/sos'] = (req) => FakeResponse.ok(<String, dynamic>{
      'alerts': [
        {
          'id': 'alert-1',
          'customerName': 'Meera Rao',
          'phone': '9876543210',
          'tripId': 'TRIP-HYD-01',
          'busRegistration': 'AP 09 TA 1234',
          'driverName': 'Suresh',
          'operatorName': 'Alpha Lines',
          'status': 'NEW',
          'note': 'Medical emergency',
          'reportedAt': '2026-11-05T08:00:00.000Z',
        }
      ],
    });
    backend.overrides['POST admin/sos/alert-1/acknowledge'] = (req) => FakeResponse.ok(<String, dynamic>{
      'success': true,
      'status': 'ACKNOWLEDGED',
    });

    final app = TestAdmin.signedIn(backend);
    await app.pump(tester);
    await open(tester, AdminRoutes.sos);

    expect(find.text('SOS board'), findsWidgets);
    expect(find.text('Meera Rao'), findsWidgets);
    expect(find.text('Acknowledge'), findsOneWidget);

    await tester.tap(find.text('Acknowledge'));
    await settle(tester);

    expect(app.requestsTo('admin/sos/alert-1/acknowledge', 'POST').length, 1);
  });

  testWidgets('View-only Support user cannot see SOS action buttons', (WidgetTester tester) async {
    final backend = FakeBackend(Persona.support);
    backend.overrides['GET admin/sos'] = (req) => FakeResponse.ok(<String, dynamic>{
      'alerts': [
        {
          'id': 'alert-2',
          'customerName': 'Kiran Varma',
          'phone': '9876543211',
          'tripId': 'TRIP-BLR-02',
          'busRegistration': 'KA 01 MG 5678',
          'driverName': 'Ramesh',
          'operatorName': 'Beta Travels',
          'status': 'NEW',
          'note': 'Engine smoke',
          'reportedAt': '2026-11-05T09:00:00.000Z',
        }
      ],
    });

    final app = TestAdmin.signedIn(backend);
    await app.pump(tester);
    await open(tester, AdminRoutes.sos);

    expect(find.text('SOS board'), findsWidgets);
    expect(find.text('Kiran Varma'), findsWidgets);
    // View-only support should NOT see manage actions
    expect(find.text('Acknowledge'), findsNothing);
    expect(find.text('Escalate'), findsNothing);
    expect(find.text('Resolve'), findsNothing);
    expect(find.text('False alarm'), findsNothing);
  });

  testWidgets('Live Tracking page displays fleet telemetry', (WidgetTester tester) async {
    final backend = FakeBackend(Persona.superAdmin);
    backend.overrides['GET admin/tracking/trips'] = (req) => FakeResponse.ok(<String, dynamic>{
      'trips': [
        {
          'tripId': 'TRIP-101',
          'busRegistration': 'TS 08 UB 9999',
          'route': 'Hyderabad to Vijayawada',
          'operator': 'Delta Tours',
          'driverName': 'Praveen',
          'speed': 72,
          'progress': 55,
          'state': 'LIVE',
          'checkedIn': 24,
          'totalPax': 32,
        }
      ],
    });

    final app = TestAdmin.signedIn(backend);
    await app.pump(tester);
    await open(tester, AdminRoutes.tracking);

    expect(find.text('Live tracking'), findsWidgets);
    expect(find.text('TS 08 UB 9999'), findsWidgets);
    expect(find.text('72 km/h'), findsWidgets);
    expect(find.text('Replay route'), findsOneWidget);
  });
}
