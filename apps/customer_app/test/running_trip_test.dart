import 'package:customer_app/features/my_trips/controllers/trips_controller.dart';
import 'package:customer_app/features/my_trips/models/trip_models.dart';
import 'package:customer_app/features/my_trips/repositories/trips_repository.dart';
import 'package:flutter_test/flutter_test.dart';

/// A bus that is still on the road, however late, is the customer's current
/// trip: not "Completed", with tracking, and with no cancelling.
void main() {
  final departure = DateTime.utc(2026, 11, 30, 16, 43);
  // Hours after the scheduled arrival
  final now = departure.add(const Duration(hours: 11));

  Booking trip({String? tripStatus, bool? tripOver, bool? canCancel}) =>
      myTripFromJson(<String, Object?>{
        'status': 'CONFIRMED',
        'bookedAt': '2026-11-30T15:37:00Z',
        'tripStatus': ?tripStatus,
        'tripOver': ?tripOver,
        'canCancel': ?canCancel,
        'ticket': <String, Object?>{
          'bookingId': 'b-1',
          'tripId': 't-1',
          'pnr': 'ABRTEST123',
          'departureAt': departure.toIso8601String(),
          'arrivalAt': departure.add(const Duration(hours: 8)).toIso8601String(),
          'qrPayload': 'ABR1.a.b.c',
        },
      }, now);

  test('a running trip stays upcoming, can be tracked and cannot be cancelled', () {
    final booking = trip(tripStatus: 'IN_TRANSIT', tripOver: false, canCancel: false);
    expect(booking.status, BookingStatus.confirmed);
    expect(bookingsOfKind(<Booking>[booking], TripListKind.upcoming), hasLength(1));
    expect(bookingsOfKind(<Booking>[booking], TripListKind.completed), isEmpty);
    expect(canTrack(booking, now), isTrue);
    expect(booking.hasDeparted, isTrue);
    expect(booking.seatsCanBeCancelled, isFalse);
  });

  test('a trip opened for boarding early can be tracked at once', () {
    final booking = trip(tripStatus: 'BOARDING', tripOver: false, canCancel: false);
    expect(canTrack(booking, departure.subtract(const Duration(hours: 5))), isTrue);
    expect(booking.hasDeparted, isFalse);
  });

  test('a trip the server says is over is completed', () {
    final booking = trip(tripStatus: 'ARRIVED', tripOver: true, canCancel: false);
    expect(booking.status, BookingStatus.completed);
    expect(canTrack(booking, now), isFalse);
  });

  test('a server that says nothing about the trip keeps the departure-time rule', () {
    expect(trip().status, BookingStatus.completed);
  });
}
