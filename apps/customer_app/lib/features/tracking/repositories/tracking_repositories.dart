import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_network/shared_network.dart';

import '../../../../app/providers.dart';
import '../models/tracking_models.dart';
import '../sos_position.dart';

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
    return trackingSnapshotFromJson(res.data as Map<String, dynamic>);
  }
}

/// The server's answer as it is: what it does not know stays unknown.
TrackingSnapshot trackingSnapshotFromJson(Map<String, dynamic> data) {
  final rawStops = ((data['stops'] as List<dynamic>?) ?? const <dynamic>[])
      .whereType<Map<dynamic, dynamic>>()
      .toList();
  final stops = <TrackingStopPoint>[
    for (final s in rawStops)
      if (s['latitude'] is num && s['longitude'] is num)
        TrackingStopPoint(
          name: '${s['name'] ?? ''}',
          latitude: (s['latitude'] as num).toDouble(),
          longitude: (s['longitude'] as num).toDouble(),
          arrived: s['arrived'] == true,
        ),
  ];

  // The passenger cares about their own point: boarding until the bus has
  // passed it, then where they get down
  Map<dynamic, dynamic>? own;
  for (final key in const ['boardingStop', 'droppingStop']) {
    final stop = data[key];
    if (stop is Map && stop['passed'] != true && stop['etaMinutes'] is num) {
      own = stop;
      break;
    }
  }

  final nextName = data['nextStopName'] as String?;
  final next = rawStops.where((s) => s['name'] == nextName && s['arrived'] != true);
  final nextEta = next.isEmpty ? null : (next.first['etaMinutes'] as num?)?.toInt();
  final route = data['route'];
  final destination = route is Map ? '${route['to'] ?? ''}' : '';
  // The name and the time always belong to the same stop
  final eta = own != null
      ? (own['etaMinutes'] as num).toInt()
      : nextEta ?? (data['etaMinutes'] as num?)?.toInt();
  final stopName = own != null
      ? '${own['name'] ?? ''}'
      : nextEta != null
      ? nextName!
      : nextName ?? destination;
  final etaSource = own != null ? own['etaSource'] : data['etaSource'];

  final status = data['status'] as String? ?? 'SIGNAL_LOST';
  final latitude = (data['latitude'] as num?)?.toDouble();
  final longitude = (data['longitude'] as num?)?.toDouble();
  final hasPosition = data['hasPosition'] == true;
  final recordedAt = DateTime.tryParse('${data['recordedAt'] ?? ''}');
  final progress = (data['progressPercent'] as num?)?.toDouble();

  return TrackingSnapshot(
    busNumber: data['busRegistration'] as String? ?? '',
    busTypeName: data['busTypeName'] as String? ?? '',
    operatorName: data['operatorName'] as String? ?? '',
    driverName: data['driverName'] as String? ?? '',
    stopName: stopName,
    etaMinutes: eta ?? 0,
    hasEta: eta != null,
    lastPingAt: recordedAt ?? DateTime.fromMillisecondsSinceEpoch(0),
    busProgress: ((progress ?? 0) / 100).clamp(0.0, 1.0),
    stopProgress: 1,
    isDelayed: status == 'DELAYED' || ((data['delayMinutes'] as num?) ?? 0) > 0,
    distanceKm: (data['distanceRemainingKm'] as num?)?.toDouble(),
    lastKnownPlace: data['address'] as String?,
    tripId: data['tripId'] as String?,
    status: status,
    hasPosition: hasPosition,
    latitude: hasPosition ? latitude : null,
    longitude: hasPosition ? longitude : null,
    stops: stops,
    routePolyline: data['routePolyline'] as String?,
    heading: (data['heading'] as num?)?.toDouble(),
    etaWithTraffic: etaSource == 'TRAFFIC',
    passengerStop: own != null,
    driverPhone: data['driverPhone'] as String?,
    operatorPhone: data['operatorPhone'] as String?,
  );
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

  /// `DELETE /customer/emergency-contacts/:id`.
  Future<void> deleteContact(String id);

  /// Sends the SOS: contacts, the safety team and, for the police, the
  /// control room are told with the live location (`POST /customer/sos`).
  Future<SosAlert> triggerSos(String bookingId, {SosPosition? position});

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
  Future<void> deleteContact(String id) async {
    await client.delete('/customer/emergency-contacts/$id');
  }

  @override
  Future<SosAlert> triggerSos(String bookingId, {SosPosition? position}) async {
    final res = await client.post('/customer/sos', body: {
      'bookingId': bookingId,
      'reason': 'Emergency SOS triggered from customer app',
      if (position != null) 'latitude': position.latitude,
      if (position != null) 'longitude': position.longitude,
    });
    final map = res.data as Map<String, dynamic>;
    return SosAlert(
      id: map['_id'] as String? ?? map['id'] as String? ?? '',
      sentAt: DateTime.now(),
      // Only what the server says: never a guessed number on a safety screen
      contactsMessaged: (map['emergencyContactCount'] as num?)?.toInt(),
      locationSent: map['latitude'] != null && map['longitude'] != null,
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
  Future<ShareState> start(
    String bookingId, {
    String? recipientName,
    String? recipientPhone,
    String? tripId,
  });

  /// Ends the link at once (`DELETE /customer/trip-shares/:id`).
  Future<ShareState> stop(String bookingId);
}

/// The link without "https://", as the screen shows it and puts it back.
String _shareAddress(String? url, String token) {
  final full = url == null || url.isEmpty || url.startsWith('/')
      ? 'abratravels.in/track/share/$token'
      : url;
  return full.replaceFirst(RegExp(r'^https?://'), '');
}

class ApiSharingRepository implements SharingRepository {
  const ApiSharingRepository(this.client);
  final ApiClient client;

  @override
  Future<ShareState> state(String bookingId) async {
    final res = await client.get('/customer/trip-shares');
    final list = (res.data as List<dynamic>?) ?? [];
    final matching = list.where((item) {
      if (item is! Map<String, dynamic>) return false;
      final bId = item['bookingId'] as String?;
      final isRevoked = item['isRevoked'] as bool? ?? false;
      return bId == bookingId && !isRevoked;
    }).toList();

    if (matching.isEmpty) return const ShareState.off();
    final first = matching.first as Map<String, dynamic>;
    final token = first['token'] as String? ?? '';
    final shareUrl = _shareAddress(first['shareUrl'] as String?, token);

    final people = <SharePerson>[];
    if (first['sharedWithName'] != null) {
      people.add(
        SharePerson(
          name: first['sharedWithName'] as String,
          viewedAt: first['openedAt'] != null ? DateTime.tryParse(first['openedAt'] as String) : null,
        ),
      );
    }

    return ShareState(
      isActive: !(first['isRevoked'] as bool? ?? false),
      url: shareUrl,
      people: people,
      endsAt: DateTime.tryParse(first['expiresAt'] as String? ?? '') ??
          DateTime.now().add(const Duration(hours: 12)),
    );
  }

  @override
  Future<ShareState> start(
    String bookingId, {
    String? recipientName,
    String? recipientPhone,
    String? tripId,
  }) async {
    // 1. Get real tripId from parameter, booking tracking, or real booking detail route
    String? resolvedTripId = tripId;
    if (resolvedTripId == null || resolvedTripId.isEmpty) {
      try {
        final trackRes = await client.get('/customer/bookings/$bookingId/tracking');
        final trackData = trackRes.data as Map<String, dynamic>?;
        if (trackData != null && trackData['tripId'] != null) {
          resolvedTripId = trackData['tripId'] as String;
        }
      } catch (_) {}
    }

    if (resolvedTripId == null || resolvedTripId.isEmpty) {
      try {
        final bookingRes = await client.get('/bookings/$bookingId');
        final bData = bookingRes.data as Map<String, dynamic>?;
        resolvedTripId = bData?['tripId'] as String?;
      } catch (_) {}
    }

    if (resolvedTripId == null || resolvedTripId.isEmpty) {
      throw Exception('Trip not found for booking $bookingId.');
    }

    // 2. Determine recipient contact
    String sharedName = recipientName ?? '';
    String sharedPhone = recipientPhone ?? '';

    if (sharedName.isEmpty || sharedPhone.isEmpty) {
      final contactsRes = await client.get('/customer/emergency-contacts');
      final cList = contactsRes.data as List<dynamic>?;
      if (cList == null || cList.isEmpty) {
        throw Exception('No emergency contacts found. Please choose or add a contact to share.');
      }
      final firstC = cList.first as Map<String, dynamic>;
      sharedName = firstC['name'] as String? ?? '';
      sharedPhone = firstC['phone'] as String? ?? '';
    }

    if (sharedName.isEmpty || sharedPhone.isEmpty) {
      throw Exception('Please select an emergency contact to share.');
    }

    // 3. Create the share link
    final res = await client.post('/customer/trip-shares', body: {
      'tripId': resolvedTripId,
      'bookingId': bookingId,
      'sharedWithName': sharedName,
      'sharedWithPhone': sharedPhone,
    });
    final map = res.data as Map<String, dynamic>;
    final token = map['token'] as String? ?? '';
    final shareUrl = _shareAddress(map['shareUrl'] as String?, token);

    return ShareState(
      isActive: true,
      url: shareUrl,
      people: [SharePerson(name: sharedName, viewedAt: null)],
      endsAt: DateTime.tryParse(map['expiresAt'] as String? ?? '') ??
          DateTime.now().add(const Duration(hours: 12)),
    );
  }

  @override
  Future<ShareState> stop(String bookingId) async {
    // A failure is not swallowed: the screen must not say "stopped" while
    // family can still follow
    final res = await client.get('/customer/trip-shares');
    final list = (res.data as List<dynamic>?) ?? [];
    for (final item in list) {
      if (item is Map<String, dynamic> &&
          item['bookingId'] == bookingId &&
          !(item['isRevoked'] as bool? ?? false)) {
        final shareId = item['_id'] as String? ?? item['id'] as String?;
        if (shareId != null) {
          await client.delete('/customer/trip-shares/$shareId');
        }
      }
    }
    return const ShareState.off();
  }
}

final trackingRepositoryProvider = Provider<TrackingRepository>((ref) {
  final client = ref.watch(appDependenciesProvider).apiClient;
  return ApiTrackingRepository(client);
});

final safetyRepositoryProvider = Provider<SafetyRepository>((ref) {
  final client = ref.watch(appDependenciesProvider).apiClient;
  return ApiSafetyRepository(client);
});

final sharingRepositoryProvider = Provider<SharingRepository>((ref) {
  final client = ref.watch(appDependenciesProvider).apiClient;
  return ApiSharingRepository(client);
});
