// My Trips from the backend: the tabs, the cancelled seats and the refund stage.
import 'package:customer_app/features/my_trips/controllers/trips_controller.dart';
import 'package:customer_app/features/my_trips/models/trip_models.dart';
import 'package:customer_app/features/my_trips/repositories/trips_repository.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, Object?> trip({
  required String status,
  String departure = '2026-11-10T16:00:00.000Z',
  List<String> cancelled = const <String>[],
  List<Map<String, Object?>> refunds = const <Map<String, Object?>>[],
}) => <String, Object?>{
  'bookingId': 'b1',
  'status': status,
  'bookedAt': '2026-11-04T10:00:00.000Z',
  'ticket': <String, Object?>{
    'bookingId': 'b1',
    'tripId': 't1',
    'pnr': 'ABR7K2M9QX',
    'operatorName': 'Demo Travels',
    'busTypeName': 'AC Sleeper',
    'originName': 'Hyderabad',
    'destinationName': 'Bengaluru',
    'travelDate': '2026-11-10',
    'timezone': 'Asia/Kolkata',
    'departureAt': departure,
    'arrivalAt': '2026-11-11T01:00:00.000Z',
    'durationMinutes': 540,
    'passengers': <Object?>[
      <String, Object?>{'name': 'Asha', 'seatId': '1'},
      <String, Object?>{'name': 'Ravi', 'seatId': '2'},
    ],
    'boarding': <String, Object?>{'name': 'Ameerpet', 'time': departure},
    'dropping': <String, Object?>{'name': 'Majestic', 'time': '2026-11-11T01:00:00.000Z'},
    'paidPaise': 188650,
    'currency': 'INR',
    'qrPayload': 'ABR1.x',
  },
  'seatFares': <Object?>[
    <String, Object?>{'seatId': '1', 'farePaise': 85000},
    <String, Object?>{'seatId': '2', 'farePaise': 90000},
  ],
  'cancelledSeatIds': cancelled,
  'refunds': refunds,
};

void main() {
  final now = DateTime.utc(2026, 11, 5);

  test('a partly cancelled booking is upcoming and also under Cancelled, with its refund', () {
    final booking = myTripFromJson(
      trip(
        status: 'PARTIALLY_CANCELLED',
        cancelled: const <String>['2'],
        refunds: <Map<String, Object?>>[
          <String, Object?>{
            'status': 'PROCESSING',
            'amountPaise': 67500,
            'seatIds': <Object?>['2'],
            'requestedAt': '2026-11-04T11:00:00.000Z',
            'processingAt': '2026-11-04T12:00:00.000Z',
            'expectedBy': '2026-11-11T11:00:00.000Z',
          },
        ],
      ),
      now,
    );
    expect(booking.status, BookingStatus.confirmed);
    expect(booking.activeSeatIds, <String>['1']);
    expect(booking.activeFarePaise, 85000);
    expect(booking.refund?.stage, RefundStage.processing);
    expect(booking.refund?.amountPaise, 67500);
    expect(bookingsOfKind(<Booking>[booking], TripListKind.upcoming), hasLength(1));
    expect(bookingsOfKind(<Booking>[booking], TripListKind.cancelled), hasLength(1));
  });

  test('statuses map to the three tabs, and a failed or rejected refund says so', () {
    expect(myTripFromJson(trip(status: 'REFUNDED'), now).status, BookingStatus.cancelled);
    expect(myTripFromJson(trip(status: 'COMPLETED'), now).status, BookingStatus.completed);
    expect(
      myTripFromJson(trip(status: 'CONFIRMED', departure: '2026-11-01T16:00:00.000Z'), now).status,
      BookingStatus.completed,
    );
    final rejected = myTripFromJson(
      trip(
        status: 'CANCELLED',
        refunds: <Map<String, Object?>>[
          <String, Object?>{'status': 'FAILED', 'amountPaise': 100, 'rejectReason': 'Already paid', 'requestedAt': '2026-11-04T11:00:00.000Z'},
        ],
      ),
      now,
    );
    expect(rejected.refund?.failed, isTrue);
    expect(rejected.refund?.rejectReason, 'Already paid');
    final done = myTripFromJson(
      trip(
        status: 'REFUNDED',
        refunds: <Map<String, Object?>>[
          <String, Object?>{'status': 'COMPLETED', 'amountPaise': 100, 'reference': 'rfnd_1', 'requestedAt': '2026-11-04T11:00:00.000Z'},
        ],
      ),
      now,
    );
    expect(done.refund?.stage, RefundStage.refunded);
    expect(done.refund?.utr, 'rfnd_1');
  });
}
