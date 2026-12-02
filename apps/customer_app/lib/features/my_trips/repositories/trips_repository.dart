import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:shared_models/shared_models.dart';
import 'package:shared_network/shared_network.dart';

import '../../../app/providers.dart';
import '../../booking/repositories/ticket_repository.dart';
import '../models/trip_models.dart';

/// The bookings of the signed-in customer. Screens depend on this interface
/// only; the backend replaces [MockTripsRepository] by providing
/// [ApiTripsRepository] in [tripsRepositoryProvider]. Every method needs a
/// signed-in customer.
abstract interface class TripsRepository {
  /// All bookings of the three tabs (`GET /customer/bookings?tab=`).
  Future<List<Booking>> bookings();

  /// One booking (`GET /customer/bookings/:id`).
  Future<Booking> booking(String bookingId);

  /// What cancelling [seatIds] would refund
  /// (`GET /customer/bookings/:id/cancel-quote`).
  Future<CancellationQuote> quote(String bookingId, List<String> seatIds);

  /// Cancels [seatIds] and starts the refund
  /// (`POST /customer/bookings/:id/cancel`). Returns the booking as it is now.
  Future<Booking> cancel(
    String bookingId,
    List<String> seatIds, {
    required String reason,
  });
}

/// Backend: My trips (`GET /customer/bookings?tab=`, `GET /customer/bookings/:id`),
/// the cancel quote (`GET /customer/bookings/:id/cancel-quote?seats=`) and the
/// cancellation (`POST /customer/bookings/:id/cancel`). The server works out
/// every amount; the app only shows it.
class ApiTripsRepository implements TripsRepository {
  ApiTripsRepository(this._client, {DateTime Function()? clock})
    : _clock = clock ?? DateTime.now;

  final ApiClient _client;
  final DateTime Function() _clock;

  static const _tabs = <String>['upcoming', 'completed', 'cancelled'];

  @override
  Future<List<Booking>> bookings() async {
    // A booking with some seats cancelled is in two tabs; it is kept once
    final byId = <String, Booking>{};
    for (final tab in _tabs) {
      final response = await _client.get(
        'customer/bookings',
        query: <String, Object?>{'tab': tab, 'pageSize': 50},
      );
      final data = response.data;
      final items = data is Map && data['items'] is List
          ? data['items'] as List<Object?>
          : const <Object?>[];
      for (final item in items) {
        if (item is Map) {
          final booking = myTripFromJson(asJsonMap(item), _clock());
          byId[booking.id] = booking;
        }
      }
    }
    return byId.values.toList();
  }

  @override
  Future<Booking> booking(String bookingId) async {
    final response = await _client.get(
      'customer/bookings/${Uri.encodeComponent(bookingId)}',
    );
    return response.decodeObject((json) => myTripFromJson(json, _clock()));
  }

  @override
  Future<CancellationQuote> quote(
    String bookingId,
    List<String> seatIds,
  ) async {
    final response = await _client.get(
      'customer/bookings/${Uri.encodeComponent(bookingId)}/cancel-quote',
      query: <String, Object?>{
        if (seatIds.isNotEmpty) 'seats': seatIds.join(','),
      },
    );
    return response.decodeObject(
      (json) => CancellationQuote(
        farePaise: (json['farePaise'] as num?)?.toInt() ?? 0,
        chargePaise: (json['chargePaise'] as num?)?.toInt() ?? 0,
        refundPaise: (json['refundPaise'] as num?)?.toInt() ?? 0,
        refundPercent: (json['refundPercent'] as num?)?.toInt() ?? 0,
        hoursBeforeDeparture: (json['hoursBefore'] as num?)?.toInt() ?? 0,
      ),
    );
  }

  @override
  Future<Booking> cancel(
    String bookingId,
    List<String> seatIds, {
    required String reason,
  }) async {
    await _client.post(
      'customer/bookings/${Uri.encodeComponent(bookingId)}/cancel',
      body: <String, Object?>{'seatIds': seatIds, 'reason': reason},
    );
    return booking(bookingId);
  }
}

/// One trip as `GET /customer/bookings` sends it: the ticket, the fare of
/// each seat, the cancelled seats and the refunds (newest first).
Booking myTripFromJson(JsonMap json, DateTime now) {
  final ticket = ticketFromJson(asJsonMap(json['ticket']! as Map));
  final status = '${json['status']}';
  final cancelled = <String>[
    if (json['cancelledSeatIds'] is List)
      for (final s in json['cancelledSeatIds']! as List<Object?>) '$s',
  ];
  final fares = <String, int>{
    if (json['seatFares'] is List)
      for (final f in json['seatFares']! as List<Object?>)
        if (f is Map) '${f['seatId']}': (f['farePaise'] as num?)?.toInt() ?? 0,
  };
  final refunds = json['refunds'] is List
      ? (json['refunds']! as List<Object?>).whereType<Map<Object?, Object?>>()
      : const <Map<Object?, Object?>>[];
  final departed = !ticket.departureAt.isAfter(now);
  final BookingStatus kind;
  if (const <String>['CANCELLED', 'REFUND_PENDING', 'REFUNDED'].contains(status)) {
    kind = BookingStatus.cancelled;
  } else if (status == 'COMPLETED' ||
      (json['tripOver'] is bool ? json['tripOver']! as bool : departed)) {
    // A bus on the road, or running late, is still the customer's current trip
    kind = BookingStatus.completed;
  } else {
    kind = BookingStatus.confirmed;
  }
  return Booking(
    ticket: ticket,
    status: kind,
    bookedAt: DateTime.tryParse('${json['bookedAt']}') ?? now,
    seatFarePaise: fares,
    cancelledSeatIds: cancelled,
    tripStatus: json['tripStatus'] as String?,
    canCancel: json['canCancel'] as bool?,
    refund: refunds.isEmpty ? null : _refundFromJson(asJsonMap(refunds.first)),
  );
}

RefundInfo _refundFromJson(JsonMap json) {
  final requested =
      DateTime.tryParse('${json['requestedAt']}') ?? DateTime.now();
  final processing = DateTime.tryParse('${json['processingAt']}');
  final completed = DateTime.tryParse('${json['completedAt']}');
  final stage = switch ('${json['status']}') {
    'COMPLETED' => RefundStage.refunded,
    'PROCESSING' || 'FAILED' => RefundStage.processing,
    _ => RefundStage.requested,
  };
  return RefundInfo(
    amountPaise: (json['amountPaise'] as num?)?.toInt() ?? 0,
    methodLabel: 'your original payment method',
    requestedAt: requested,
    stage: stage,
    cancelledSeatIds: <String>[
      if (json['seatIds'] is List)
        for (final s in json['seatIds']! as List<Object?>) '$s',
    ],
    processingExpectedBy: processing ?? requested.add(const Duration(days: 2)),
    refundExpectedBy:
        DateTime.tryParse('${json['expectedBy']}') ??
        requested.add(const Duration(days: 7)),
    processingAt: processing,
    refundedAt: completed,
    utr: json['reference'] is String ? json['reference']! as String : null,
    failed: '${json['status']}' == 'FAILED',
    rejectReason: json['rejectReason'] as String?,
  );
}

final tripsRepositoryProvider = Provider<TripsRepository>(
  (ref) => ApiTripsRepository(ref.watch(appDependenciesProvider).apiClient),
);
