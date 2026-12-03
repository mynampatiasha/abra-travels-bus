import 'package:client_portal/features/bookings/client_bookings_screen.dart';
import 'package:client_portal/routing/portal_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_permissions/shared_permissions.dart';

import 'support/test_portal.dart';

Map<String, Object?> bookingJson({String id = 'b1', String pnr = 'ABR7K2M9QX', String status = 'CONFIRMED', String name = 'Asha Rao'}) =>
    <String, Object?>{
      'id': id,
      'pnr': pnr,
      'status': status,
      'customerName': name,
      'customerPhone': '9876543210',
      'customerEmail': 'asha@example.com',
      'route': 'Hyderabad to Bengaluru',
      'departureAt': '2026-11-01T16:00:00.000Z',
      'seats': '1, 2',
      'amountPaise': 188650,
    };

FakeResponse paged(List<Object?> items, {int total = -1}) => FakeResponse.ok(
  items,
  meta: <String, Object?>{'page': 1, 'pageSize': 20, 'total': total < 0 ? items.length : total},
);

/// The owner as the backend's OPERATOR_ADMIN role is: it may cancel bookings (operator pays).
final ownerWhoCancels = Persona(
  name: Persona.owner.name,
  userType: Persona.owner.userType,
  roleKey: Persona.owner.roleKey,
  operatorId: Persona.owner.operatorId,
  permissions: <String>{...Persona.owner.permissions, PermissionKeys.bookingsRead, PermissionKeys.operatorBookingsCancel},
);

FakeBackend withBookings({List<Object?>? items, Persona? persona, String detailStatus = 'CONFIRMED'}) {
  final backend = FakeBackend(persona ?? Persona.owner);
  backend.overrides['GET client/bookings/summary'] = (_) => FakeResponse.ok(<String, Object?>{
    'total': 3,
    'confirmed': 2,
    'cancelled': 1,
    'confirmedAmountPaise': 377300,
  });
  backend.overrides['GET client/bookings'] = (_) => paged(items ?? <Object?>[bookingJson(), bookingJson(id: 'b2', pnr: 'ABR2222222', status: 'CANCELLED', name: 'Nikhil')]);
  backend.overrides['GET client/bookings/b1'] = (_) => FakeResponse.ok(<String, Object?>{
    ...bookingJson(status: detailStatus),
    'baseFarePaise': 175000,
    'gstPaise': 8750,
    'convenienceFeePaise': 4900,
    'discountPaise': 0,
    'boardingPoint': 'Ameerpet Metro',
    'droppingPoint': 'Majestic',
    'passengers': <Object?>[
      <String, Object?>{'seatId': '1', 'name': 'Asha Rao', 'age': 31, 'gender': 'FEMALE', 'status': 'ACTIVE'},
      <String, Object?>{'seatId': '2', 'name': 'Ravi Rao', 'age': 35, 'gender': 'MALE', 'status': 'ACTIVE'},
    ],
  });
  // The server's quote: one seat 94 325 (87 500 fare + half of 8 750 GST and 4 900 fee), both 188 650
  backend.overrides['GET client/bookings/b1/cancel-quote'] = (request) {
    final seats = '${request.options.queryParameters['seats'] ?? ''}';
    return FakeResponse.ok(<String, Object?>{'refundPercent': 100, 'refundPaise': seats.contains(',') || seats.isEmpty ? 188650 : 94325});
  };
  return backend;
}

Future<void> tapOn(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder);
  await settle(tester);
}

void main() {
  test('money and words read the way the other pages do', () {
    expect(money(188650), '₹1,886.50');
    expect(money(85000), '₹850');
    expect(money(-12000), '-₹120');
    expect(money(-1001), '-₹10.01');
    expect(readable('REFUND_PENDING'), 'Refund pending');
    expect(dayTime(null), '-');
  });

  group('Client bookings', () {
    testWidgets('shows the numbers on top and this company bookings, all from the server', (tester) async {
      final app = TestPortal.signedIn(withBookings());
      await app.pump(tester);
      await open(tester, PortalRoutes.bookings);

      expect(find.text('Bookings'), findsWidgets);
      expect(find.text('Confirmed'), findsWidgets);
      expect(find.text('Paid by customers'), findsOneWidget);
      expect(find.text('₹3,773'), findsOneWidget);
      expect(find.text('ABR7K2M9QX'), findsOneWidget);
      expect(find.text('Nikhil'), findsOneWidget);
      expect(find.text('Cancelled'), findsWidgets);
      expect(find.text('1-2 of 2'), findsOneWidget);
      expect(find.textContaining('Not connected'), findsNothing);
    });

    testWidgets('says so when there are no bookings', (tester) async {
      final app = TestPortal.signedIn(withBookings(items: <Object?>[]));
      await app.pump(tester);
      await open(tester, PortalRoutes.bookings);
      expect(find.text('No bookings yet.'), findsOneWidget);
    });

    testWidgets('opens one booking with the passengers and the amount paid', (tester) async {
      final app = TestPortal.signedIn(withBookings());
      await app.pump(tester);
      await open(tester, PortalRoutes.bookings);

      await tapOn(tester, find.text('View').first);
      expect(find.text('Boarding'), findsOneWidget);
      expect(find.text('Ameerpet Metro'), findsOneWidget);
      expect(find.textContaining('Asha Rao, 31'), findsOneWidget);
      expect(find.text('₹1,886.50'), findsWidgets);
      expect(find.text('Total paid'), findsOneWidget);
    });
  });

  group('Operator cancels a booking (operator pays)', () {
    testWidgets('is offered only with the permission and only while seats can still be cancelled', (tester) async {
      final app = TestPortal.signedIn(withBookings());
      await app.pump(tester);
      await open(tester, PortalRoutes.bookings);
      await tapOn(tester, find.text('View').first);
      expect(find.byKey(const Key('cancel-booking')), findsNothing);
    });

    testWidgets('a cancelled booking has no Cancel button', (tester) async {
      final app = TestPortal.signedIn(withBookings(persona: ownerWhoCancels, detailStatus: 'REFUND_PENDING'));
      await app.pump(tester);
      await open(tester, PortalRoutes.bookings);
      await tapOn(tester, find.text('View').first);
      expect(find.byKey(const Key('cancel-booking')), findsNothing);
    });

    testWidgets('chosen seats, a required reason, the full refund shown, then one request', (tester) async {
      final backend = withBookings(persona: ownerWhoCancels);
      backend.overrides['POST client/bookings/b1/cancel'] = (_) => FakeResponse.ok(<String, Object?>{
        'bookingId': 'b1',
        'status': 'PARTIALLY_CANCELLED',
        'cancelledSeatIds': <String>['2'],
        'activeSeatIds': <String>['1'],
        'refund': <String, Object?>{'amountPaise': 94325, 'status': 'INITIATED'},
      });
      final app = TestPortal.signedIn(backend);
      await app.pump(tester);
      await open(tester, PortalRoutes.bookings);
      await tapOn(tester, find.text('View').first);
      await tapOn(tester, find.byKey(const Key('cancel-booking')));

      // All seats are chosen first: everything paid comes back
      expect(find.textContaining('₹1,886.50'), findsWidgets);
      expect(find.textContaining('taken off your next settlement'), findsOneWidget);
      FilledButton confirm() => tester.widget<FilledButton>(find.byKey(const Key('confirm-cancel')));
      expect(confirm().onPressed, isNull, reason: 'a reason is required');

      await tapOn(tester, find.byKey(const Key('cancel-seat-1')));
      expect(find.textContaining('₹943.25'), findsOneWidget);
      await tester.enterText(find.byKey(const Key('cancel-reason')), 'Bus breakdown');
      await settle(tester);
      expect(confirm().onPressed, isNotNull);

      await tapOn(tester, find.byKey(const Key('confirm-cancel')));
      final sent = app.requestsTo('client/bookings/b1/cancel', 'POST');
      expect(sent, hasLength(1));
      expect(sent.single.body, <String, Object?>{'seatIds': <Object?>['2'], 'reason': 'Bus breakdown'});
      expect(find.textContaining('Booking cancelled. Refund of ₹943.25 started'), findsOneWidget);
    });

    testWidgets("shows the server's reason when it refuses (the bus has left)", (tester) async {
      final backend = withBookings(persona: ownerWhoCancels);
      backend.overrides['POST client/bookings/b1/cancel'] = (_) => FakeResponse.error(
        409,
        'INVALID_STATE_TRANSITION',
        message: 'The bus has already left, so this booking cannot be cancelled.',
      );
      final app = TestPortal.signedIn(backend);
      await app.pump(tester);
      await open(tester, PortalRoutes.bookings);
      await tapOn(tester, find.text('View').first);
      await tapOn(tester, find.byKey(const Key('cancel-booking')));
      await tester.enterText(find.byKey(const Key('cancel-reason')), 'Driver ill');
      await settle(tester);
      await tapOn(tester, find.byKey(const Key('confirm-cancel')));
      expect(find.text('The bus has already left, so this booking cannot be cancelled.'), findsOneWidget);
      expect(find.byKey(const Key('confirm-cancel')), findsOneWidget);
    });
  });
}
