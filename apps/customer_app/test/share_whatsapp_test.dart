import 'package:customer_app/features/booking/controllers/url_launcher_provider.dart';
import 'package:customer_app/routing/customer_router.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

import 'support/test_app.dart';

/// WhatsApp (and Email) next to every Share and Copy of the customer app:
/// each opens the exact wa.me / mailto address with the message written.

const _ticket = <String, Object?>{
  'bookingId': 'test-booking-1',
  'tripId': 'trip-1',
  'pnr': 'ABRK1234A',
  'operatorName': 'Kaveri Express',
  'busTypeName': 'AC Sleeper',
  'originName': 'Bengaluru',
  'destinationName': 'Hyderabad',
  'travelDate': '2026-12-01',
  'timezone': 'Asia/Kolkata',
  'departureAt': '2026-12-01T16:30:00.000Z',
  'arrivalAt': '2026-12-02T01:30:00.000Z',
  'durationMinutes': 540,
  'passengers': <Object?>[
    <String, Object?>{'name': 'Priya Nair', 'seatId': 'L4'},
  ],
  'paidPaise': 120000,
  'currency': 'INR',
  'qrPayload': 'ABRK1234A',
};

Future<FakeResponse> _handler(RecordedRequest req) async {
  final path = req.path.replaceFirst(RegExp(r'^/'), '');
  if (path == 'me') return currentUserResponse;
  if (path == 'bookings/test-booking-1/ticket') return FakeResponse.ok(_ticket);
  if (path == 'customer/trip-shares') {
    return FakeResponse.ok(<Object?>[
      <String, Object?>{
        'bookingId': 'test-booking-1',
        'token': 'SHARE-ABC-123',
        'shareUrl': 'abratravels.com/share/SHARE-ABC-123',
        'sharedWithName': 'Meera Rao',
        'isRevoked': false,
        'expiresAt': '2099-11-06T12:00:00.000Z',
      },
    ]);
  }
  if (path == 'customer/emergency-contacts') return FakeResponse.ok(<Object?>[]);
  if (path == 'offers') {
    return FakeResponse.ok(<Object?>[
      <String, Object?>{
        'code': 'FIRST100',
        'description': 'Rs 100 off your first ticket',
        'validTill': '2099-12-31T00:00:00.000Z',
        'terms': <Object?>[],
      },
    ]);
  }
  return currentUserResponse;
}

void main() {
  late List<Uri> opened;
  late String? clipboard;

  Future<TestApp> start(WidgetTester tester, String location) async {
    opened = <Uri>[];
    clipboard = null;
    AbraShare.opener = (uri) async {
      opened.add(uri);
      return true;
    };
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      SystemChannels.platform,
      (call) async {
        if (call.method == 'Clipboard.setData') {
          clipboard =
              (call.arguments as Map<Object?, Object?>)['text'] as String?;
        }
        return null;
      },
    );
    final app = TestApp(
      handler: _handler,
      extraOverrides: <Override>[
        urlLauncherProvider.overrideWithValue((uri) async {
          opened.add(uri);
          return true;
        }),
      ],
    );
    await app.pump(tester, size: const Size(400, 2400));
    await app.signIn(tester);
    ProviderScope.containerOf(
      tester.element(find.byType(MaterialApp)),
    ).read(customerRouterProvider).go(location);
    await tester.pumpAndSettle();
    // The "Welcome, you're signed in" note closes by itself
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    return app;
  }

  Future<void> tap(WidgetTester tester, Finder finder) async {
    await tester.ensureVisible(finder);
    await tester.pumpAndSettle();
    await tester.tap(finder);
    await tester.pumpAndSettle();
  }

  testWidgets('trip sharing: WhatsApp sends the route and the live link', (
    tester,
  ) async {
    await start(tester, '/my-trips/test-booking-1/share');
    await tap(tester, find.text('WhatsApp'));
    expect(
      opened.single.toString(),
      'https://wa.me/?text=I\'m%20travelling%20with%20Abra%20Travels%20from%20'
      'Bengaluru%20to%20Hyderabad.%20Track%20my%20bus%20live%3A%20https%3A%2F%2F'
      'abratravels.com%2Fshare%2FSHARE-ABC-123',
    );
  });

  testWidgets('trip sharing: Email has the subject and the same message', (
    tester,
  ) async {
    await start(tester, '/my-trips/test-booking-1/share');
    await tap(tester, find.byKey(const Key('trip-share-email')));
    expect(
      opened.single.toString(),
      'mailto:?subject=Track%20my%20Abra%20Travels%20bus%20live'
      '&body=I\'m%20travelling%20with%20Abra%20Travels%20from%20Bengaluru%20to%20'
      'Hyderabad.%20Track%20my%20bus%20live%3A%20https%3A%2F%2Fabratravels.com'
      '%2Fshare%2FSHARE-ABC-123',
    );
  });

  testWidgets('ticket: WhatsApp and Email carry the PNR and the journey', (
    tester,
  ) async {
    await start(tester, '/ticket/test-booking-1');
    await tap(tester, find.byKey(const Key('ticket-share-whatsapp')));
    final whatsApp = opened.single;
    expect(whatsApp.toString(), startsWith('https://wa.me/?text='));
    final text = Uri.decodeComponent(
      whatsApp.toString().substring('https://wa.me/?text='.length),
    );
    expect(text, startsWith('Abra Travels ticket ABRK1234A: Bengaluru'));
    expect(text, contains('Hyderabad'));
    expect(text, contains('L4'));

    await tap(tester, find.byKey(const Key('ticket-share-email')));
    expect(
      opened.last.toString(),
      startsWith(
        'mailto:?subject=Abra%20Travels%20ticket%20ABRK1234A&body=Abra%20Travels%20ticket%20ABRK1234A',
      ),
    );
  });

  testWidgets('offers: WhatsApp next to Copy sends the code and the offer', (
    tester,
  ) async {
    await start(tester, '/offers');
    expect(find.text('FIRST100'), findsWidgets);
    await tap(tester, find.byKey(const Key('offer-FIRST100-whatsapp')));
    expect(
      opened.single.toString(),
      'https://wa.me/?text=Use%20code%20FIRST100%20on%20Abra%20Travels%20to%20get'
      '%20Rs%20100%20off%20your%20first%20ticket.',
    );
    await tap(tester, find.byKey(const Key('offer-FIRST100-email')));
    expect(
      opened.last.toString(),
      'mailto:?subject=Abra%20Travels%20offer%3A%20code%20FIRST100'
      '&body=Use%20code%20FIRST100%20on%20Abra%20Travels%20to%20get'
      '%20Rs%20100%20off%20your%20first%20ticket.',
    );
  });

  testWidgets('offers: when WhatsApp cannot open, the message is copied', (
    tester,
  ) async {
    await start(tester, '/offers');
    AbraShare.opener = (uri) async => false;
    await tap(tester, find.byKey(const Key('offer-FIRST100-whatsapp')));
    expect(
      clipboard,
      'Use code FIRST100 on Abra Travels to get Rs 100 off your first ticket.',
    );
    expect(
      find.text(
        'WhatsApp could not open. The message is copied: paste it into a chat.',
      ),
      findsOneWidget,
    );
  });
}
