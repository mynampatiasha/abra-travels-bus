import 'package:dio/dio.dart';
import 'package:driver_app/app/providers.dart';
import 'package:driver_app/features/driver_core/driver_core_driver_screen.dart';
import 'package:driver_app/features/driver_core/ticket_scanner.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_network/shared_network.dart';

import 'support/signed_in_driver.dart';
import 'test_localizations.dart';

/// "Ticket check-in" on the driver's trip screen: a PNR, a ticket code, and
/// what the driver is told when it does not work.
class _SignedIn implements AuthTokenSource {
  @override
  Future<String?> accessToken() async => 'test-driver-token';

  @override
  Future<bool> refreshAccessToken() async => false;

  @override
  Future<void> onSessionRejected() async {}
}

void main() {
  /// The bodies sent to the check-in route.
  late List<Object?> sent;
  FakeResponse Function()? checkInReply;

  Map<String, Object?> passenger(String seat, {bool checkedIn = false}) => <String, Object?>{
    'bookingId': 'b-1',
    'pnr': 'ABRTEST123',
    'seatId': seat,
    'name': 'Passenger $seat',
    'checkedIn': checkedIn,
    'boardingPointName': 'Ameerpet',
  };

  Future<void> openSheet(
    WidgetTester tester, {
    List<Object?>? manifest,
    bool camera = true,
    String? scanned,
  }) async {
    sent = <Object?>[];
    final adapter = FakeHttpAdapter((req) async {
      final path = req.path.replaceFirst(RegExp(r'^/'), '');
      if (path == 'driver/trips') {
        return FakeResponse.ok(<Object?>[
          <String, Object?>{'id': 't1', 'routeName': 'A → B', 'status': 'BOARDING', 'tripCode': 'T-1'},
        ]);
      }
      if (path == 'driver/trips/t1/manifest') {
        return FakeResponse.ok(manifest ?? <Object?>[passenger('1', checkedIn: true), passenger('2'), passenger('3')]);
      }
      if (path == 'driver/trips/t1/check-in') {
        sent.add(req.body);
        return checkInReply?.call() ?? FakeResponse.ok(<String, Object?>{'success': true, 'passengersCheckedIn': 1});
      }
      return FakeResponse.error(404, 'NOT_FOUND');
    });
    final client = ApiClient(
      config: AppConfig(
        environment: AppEnvironment.test,
        appKind: AppKind.driver,
        apiBaseUrl: Uri.parse('http://localhost:4000'),
        clientType: ClientType.mobile,
      ),
      dio: Dio()..httpClientAdapter = adapter,
      logger: DeveloperLogger(),
    )..attachTokenSource(_SignedIn());
    tester.view.physicalSize = const Size(800, 1600);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          driverApiClientProvider.overrideWithValue(client),
          signedInDriverOverride,
          ticketScannerSupportedProvider.overrideWithValue(camera),
          ticketScannerProvider.overrideWithValue((_) async => scanned),
        ],
        child: MaterialApp(
          localizationsDelegates: driverTestLocalizationsDelegates,
          home: const Scaffold(body: DriverTripScreen()),
        ),
      ),
    );
    await _settle(tester);
    await tester.tap(find.text('Ticket check-in'));
    await _settle(tester);
  }

  Future<void> verify(WidgetTester tester, String text) async {
    await tester.enterText(find.byKey(const Key('ticket-input')), text);
    await tester.tap(find.text('Verify & Check In'));
    await _settle(tester);
  }

  setUp(() => checkInReply = null);

  testWidgets('a PNR checks in each seat that is still waiting', (tester) async {
    await openSheet(tester);
    await verify(tester, 'abrtest123');
    expect(sent, <Object?>[
      <String, Object?>{'bookingId': 'b-1', 'seatId': '2'},
      <String, Object?>{'bookingId': 'b-1', 'seatId': '3'},
    ]);
    expect(find.text('Check-in done for 2 passenger(s).'), findsOneWidget);
    expect(find.byKey(const Key('ticket-input')), findsNothing);
  });

  testWidgets('a ticket code is sent as qrData and the server count is shown', (tester) async {
    checkInReply = () => FakeResponse.ok(<String, Object?>{'success': true, 'passengersCheckedIn': 2});
    await openSheet(tester);
    await verify(tester, 'ABR1.booking.ABRTEST123.signature');
    expect(sent, <Object?>[
      <String, Object?>{'qrData': 'ABR1.booking.ABRTEST123.signature'},
    ]);
    expect(find.text('Check-in done for 2 passenger(s).'), findsOneWidget);
  });

  testWidgets('an unknown PNR is explained in the form and nothing is sent', (tester) async {
    await openSheet(tester);
    await verify(tester, 'WRONGPNR');
    expect(sent, isEmpty);
    expect(find.text('No passenger on this trip has that PNR.'), findsOneWidget);
    expect(find.byKey(const Key('ticket-input')), findsOneWidget);
  });

  testWidgets('a PNR with everyone aboard says so', (tester) async {
    await openSheet(tester, manifest: <Object?>[passenger('1', checkedIn: true)]);
    await verify(tester, 'ABRTEST123');
    expect(sent, isEmpty);
    expect(find.text('Everyone on this PNR is already checked in.'), findsOneWidget);
  });

  testWidgets("the server's refusal is shown in the form", (tester) async {
    checkInReply = () => FakeResponse.error(400, 'VALIDATION_FAILED', message: 'Invalid or tampered ticket QR code.');
    await openSheet(tester);
    await verify(tester, 'ABR1.forged.code.x');
    expect(find.text('Invalid or tampered ticket QR code.'), findsOneWidget);
    expect(find.byKey(const Key('ticket-input')), findsOneWidget);
  });

  testWidgets('where there is no camera scanning, the form offers none', (tester) async {
    await openSheet(tester, camera: false);
    expect(find.byKey(const Key('scan-qr')), findsNothing);
    expect(find.textContaining('Camera scanning works in the phone app'), findsOneWidget);
  });

  testWidgets('a scanned ticket is checked in at once', (tester) async {
    checkInReply = () => FakeResponse.ok(<String, Object?>{'success': true, 'passengersCheckedIn': 2});
    await openSheet(tester, scanned: 'ABR1.booking.ABRTEST123.signature');
    await tester.tap(find.byKey(const Key('scan-qr')));
    await _settle(tester);
    expect(sent, <Object?>[
      <String, Object?>{'qrData': 'ABR1.booking.ABRTEST123.signature'},
    ]);
    expect(find.text('Check-in done for 2 passenger(s).'), findsOneWidget);
  });

  testWidgets('closing the camera without a ticket sends nothing', (tester) async {
    await openSheet(tester);
    await tester.tap(find.byKey(const Key('scan-qr')));
    await _settle(tester);
    expect(sent, isEmpty);
    expect(find.byKey(const Key('ticket-input')), findsOneWidget);
  });

  test('only the first Abra ticket in view is used; other codes are ignored', () {
    final gate = TicketScanGate();
    expect(gate.take(<String?>[null, 'https://example.com']), isNull);
    expect(gate.take(<String?>[' ABR1.a.b.c ']), 'ABR1.a.b.c');
    expect(gate.take(<String?>['ABR1.a.b.c']), isNull);
  });

  test('every camera problem tells the driver to type the PNR or what to allow', () {
    for (final code in MobileScannerErrorCode.values) {
      expect(cameraProblemMessage(code), contains('PNR'));
    }
    expect(cameraProblemMessage(MobileScannerErrorCode.permissionDenied), contains('app settings'));
  });
}

Future<void> _settle(WidgetTester tester) async {
  for (var i = 0; i < 8; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}
