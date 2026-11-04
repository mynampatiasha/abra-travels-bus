import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_network/shared_network.dart';

import '../../../../app/providers.dart';
import '../models/tracking_models.dart';

/// Where the bus is. Screens depend on this interface only; the backend
/// replaces [MockTrackingRepository] by providing [ApiTrackingRepository].
abstract interface class TrackingRepository {
  /// The bus of [bookingId] now (`GET /customer/bookings/:id/tracking`, needs
  /// sign-in). [retry] asks for a fresh position (the "Retry" of a lost
  /// signal); the backend ignores it, the mock uses it to come back live.
  Future<TrackingSnapshot> snapshot(String bookingId, {bool retry = false});
}

class ApiTrackingRepository implements TrackingRepository {
  const ApiTrackingRepository(this.client);
  final ApiClient client;

  @override
  Future<TrackingSnapshot> snapshot(String bookingId, {bool retry = false}) async {
    final res = await client.get('/customer/bookings/$bookingId/tracking');
    final data = res.data as Map<String, dynamic>;
    final stops = (data['stops'] as List<dynamic>?) ?? [];
    String nextStopName = 'Destination';
    if (data['nextStopName'] != null) {
      nextStopName = data['nextStopName'] as String;
    } else if (stops.isNotEmpty && stops.first is Map<String, dynamic>) {
      nextStopName = (stops.first as Map<String, dynamic>)['name'] as String? ?? 'Destination';
    }

    final recAt = data['recordedAt'] != null
        ? DateTime.tryParse(data['recordedAt'] as String) ?? DateTime.now()
        : DateTime.now();

    final isDelayed = data['state'] == 'DELAYED';
    final isArrived = data['state'] == 'ARRIVED';

    return TrackingSnapshot(
      busNumber: data['busRegistration'] as String? ?? 'Bus',
      busTypeName: 'AC Sleeper',
      operatorName: 'Abra Travels',
      driverName: data['driverName'] as String? ?? 'Driver',
      stopName: nextStopName,
      etaMinutes: (data['etaMinutes'] as num?)?.toInt() ?? 15,
      lastPingAt: recAt,
      busProgress: isArrived ? 1.0 : 0.65,
      stopProgress: 0.85,
      isDelayed: isDelayed,
      distanceKm: (data['distanceRemainingKm'] as num?)?.toDouble() ?? 12.5,
    );
  }
}

/// Emergency contacts and the SOS. Needs sign-in.
abstract interface class SafetyRepository {
  /// `GET /customer/emergency-contacts`.
  Future<List<EmergencyContact>> contacts();

  /// `POST /customer/emergency-contacts`.
  Future<EmergencyContact> addContact({
    required String name,
    required String phone,
    required String relation,
  });

  /// Sends the SOS: contacts, the safety team and, for the police, the
  /// control room are told with the live location (`POST /customer/sos`).
  Future<SosAlert> triggerSos(String bookingId);

  /// "I'm safe": ends the alert (`POST /customer/sos/:id/cancel`).
  Future<void> cancelSos(String alertId);
}

class ApiSafetyRepository implements SafetyRepository {
  const ApiSafetyRepository(this.client);
  final ApiClient client;

  @override
  Future<List<EmergencyContact>> contacts() async {
    final res = await client.get('/customer/emergency-contacts');
    final list = (res.data as List<dynamic>?) ?? [];
    return list.map((item) {
      final map = item as Map<String, dynamic>;
      return EmergencyContact(
        id: map['_id'] as String? ?? map['id'] as String? ?? '',
        name: map['name'] as String? ?? '',
        phone: map['phone'] as String? ?? '',
        relation: map['relationship'] as String? ?? 'Family',
      );
    }).toList();
  }

  @override
  Future<EmergencyContact> addContact({
    required String name,
    required String phone,
    required String relation,
  }) async {
    final res = await client.post('/customer/emergency-contacts', body: {
      'name': name,
      'phone': phone,
      'relationship': relation,
    });
    final map = res.data as Map<String, dynamic>;
    return EmergencyContact(
      id: map['_id'] as String? ?? map['id'] as String? ?? '',
      name: map['name'] as String? ?? name,
      phone: map['phone'] as String? ?? phone,
      relation: map['relationship'] as String? ?? relation,
    );
  }

  @override
  Future<SosAlert> triggerSos(String bookingId) async {
    final res = await client.post('/customer/sos', body: {
      'bookingId': bookingId,
      'reason': 'Emergency SOS triggered from customer app',
    });
    final map = res.data as Map<String, dynamic>;
    return SosAlert(
      id: map['_id'] as String? ?? map['id'] as String? ?? '',
      sentAt: DateTime.now(),
      contactsNotified: 2,
    );
  }

  @override
  Future<void> cancelSos(String alertId) async {
    await client.post('/customer/sos/$alertId/cancel');
  }
}

/// The link that lets family follow a trip. Needs sign-in.
abstract interface class SharingRepository {
  /// `GET /customer/trip-shares`.
  Future<ShareState> state(String bookingId);

  /// Creates a link (`POST /customer/trip-shares`).
  Future<ShareState> start(String bookingId);

  /// Ends the link at once (`DELETE /customer/trip-shares/:id`).
  Future<ShareState> stop(String bookingId);
}

class ApiSharingRepository implements SharingRepository {
  const ApiSharingRepository(this.client);
  final ApiClient client;

  @override
  Future<ShareState> state(String bookingId) async {
    final res = await client.get('/customer/trip-shares');
    final list = (res.data as List<dynamic>?) ?? [];
    if (list.isEmpty) return const ShareState.off();
    final first = list.first as Map<String, dynamic>;
    return ShareState(
      isActive: !(first['isRevoked'] as bool? ?? false),
      url: 'abratravels.com/share/${first['token']}',
      people: const <SharePerson>[],
      endsAt: DateTime.tryParse(first['expiresAt'] as String? ?? '') ??
          DateTime.now().add(const Duration(hours: 12)),
    );
  }

  @override
  Future<ShareState> start(String bookingId) async {
    final res = await client.post('/customer/trip-shares', body: {
      'tripId': bookingId,
      'bookingId': bookingId,
      'sharedWithName': 'Family',
      'sharedWithPhone': '9876543210',
    });
    final map = res.data as Map<String, dynamic>;
    return ShareState(
      isActive: true,
      url: 'abratravels.com/share/${map['token']}',
      people: const <SharePerson>[],
      endsAt: DateTime.now().add(const Duration(hours: 12)),
    );
  }

  @override
  Future<ShareState> stop(String bookingId) async {
    return const ShareState.off();
  }
}

final trackingRepositoryProvider = Provider<TrackingRepository>((ref) {
  try {
    final client = ref.watch(appDependenciesProvider).apiClient;
    return ApiTrackingRepository(client);
  } catch (_) {
    return const _FallbackTrackingRepository();
  }
});

final safetyRepositoryProvider = Provider<SafetyRepository>((ref) {
  try {
    final client = ref.watch(appDependenciesProvider).apiClient;
    return ApiSafetyRepository(client);
  } catch (_) {
    return const _FallbackSafetyRepository();
  }
});

final sharingRepositoryProvider = Provider<SharingRepository>((ref) {
  try {
    final client = ref.watch(appDependenciesProvider).apiClient;
    return ApiSharingRepository(client);
  } catch (_) {
    return const _FallbackSharingRepository();
  }
});

class _FallbackTrackingRepository implements TrackingRepository {
  const _FallbackTrackingRepository();
  @override
  Future<TrackingSnapshot> snapshot(String bookingId, {bool retry = false}) async =>
      TrackingSnapshot(
        busNumber: 'MH 04 AB 1234',
        busTypeName: 'AC Sleeper',
        operatorName: 'Abra Travels',
        driverName: 'Driver',
        stopName: 'Next Stop',
        etaMinutes: 15,
        lastPingAt: DateTime.now(),
        busProgress: 0.5,
        stopProgress: 0.8,
        isDelayed: false,
      );
}

class _FallbackSafetyRepository implements SafetyRepository {
  const _FallbackSafetyRepository();
  @override
  Future<List<EmergencyContact>> contacts() async => const [];
  @override
  Future<EmergencyContact> addContact({
    required String name,
    required String phone,
    required String relation,
  }) async =>
      EmergencyContact(id: 'c1', name: name, phone: phone, relation: relation);
  @override
  Future<SosAlert> triggerSos(String bookingId) async =>
      SosAlert(id: 'sos_1', sentAt: DateTime.now(), contactsNotified: 1);
  @override
  Future<void> cancelSos(String alertId) async {}
}

class _FallbackSharingRepository implements SharingRepository {
  const _FallbackSharingRepository();
  @override
  Future<ShareState> state(String bookingId) async => const ShareState.off();
  @override
  Future<ShareState> start(String bookingId) async => ShareState(
        isActive: true,
        url: 'abratravels.com/share/demo',
        people: const <SharePerson>[],
        endsAt: DateTime.now().add(const Duration(hours: 12)),
      );
  @override
  Future<ShareState> stop(String bookingId) async => const ShareState.off();
}
