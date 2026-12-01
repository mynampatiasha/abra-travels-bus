import 'package:meta/meta.dart';

/// No position for longer than this and the bus is shown as "signal lost".
const staleAfter = Duration(minutes: 3);

/// A stop of the route that has map coordinates.
@immutable
final class TrackingStopPoint {
  const TrackingStopPoint({
    required this.name,
    required this.latitude,
    required this.longitude,
    required this.arrived,
  });

  final String name;
  final double latitude;
  final double longitude;
  final bool arrived;
}

/// Where the bus is, as the backend last knew it
/// (`GET /bookings/:id/tracking`).
@immutable
final class TrackingSnapshot {
  const TrackingSnapshot({
    required this.busNumber,
    required this.busTypeName,
    required this.operatorName,
    required this.driverName,
    required this.stopName,
    required this.etaMinutes,
    required this.lastPingAt,
    required this.busProgress,
    required this.stopProgress,
    required this.isDelayed,
    this.distanceKm,
    this.driverPhone,
    this.operatorPhone,
    this.lastKnownPlace,
    this.tripId,
    this.status = 'LIVE',
    this.hasPosition = true,
    this.hasEta = true,
    this.latitude,
    this.longitude,
    this.stops = const <TrackingStopPoint>[],
    this.routePolyline,
    this.heading,
    this.etaWithTraffic = false,
    this.passengerStop = false,
  });

  final String busNumber;
  final String busTypeName;
  final String operatorName;
  final String driverName;
  final String? driverPhone;
  final String? operatorPhone;

  /// NOT_STARTED, LIVE, DELAYED, SIGNAL_LOST, ARRIVED or CANCELLED.
  final String status;

  /// False until the bus has sent a position.
  final bool hasPosition;
  final bool hasEta;
  final double? latitude;
  final double? longitude;
  final List<TrackingStopPoint> stops;

  /// The road through the stops (encoded polyline), when the server has it.
  final String? routePolyline;

  /// The way the bus is heading, in degrees from north.
  final double? heading;

  /// The ETA counts current traffic; otherwise it is the timetable plus delay.
  final bool etaWithTraffic;

  /// [stopName] is the passenger's own boarding or dropping point.
  final bool passengerStop;

  /// The stop the ETA is for: the passenger's own point, else the next stop.
  final String stopName;
  final int etaMinutes;
  final double? distanceKm;

  /// When the bus last reported its position.
  final DateTime lastPingAt;

  /// How far along the route the bus is and where the customer's stop is,
  /// both from 0 (start) to 1 (end). The map draws these.
  final double busProgress;
  final double stopProgress;
  final bool isDelayed;

  /// A name for the last known position ("Yelahanka"), when there is one.
  final String? lastKnownPlace;

  /// The trip this tracking belongs to, for subscribing to live topic updates.
  final String? tripId;

  bool get isRunning =>
      status == 'LIVE' || status == 'DELAYED' || status == 'SIGNAL_LOST';

  /// No position for [staleAfter] or more at [now], or the server says so.
  bool isStale(DateTime now) =>
      status == 'SIGNAL_LOST' || now.difference(lastPingAt) >= staleAfter;

  TrackingSnapshot copyWith({
    String? busNumber,
    String? busTypeName,
    String? operatorName,
    String? driverName,
    String? driverPhone,
    String? operatorPhone,
    String? stopName,
    int? etaMinutes,
    double? distanceKm,
    DateTime? lastPingAt,
    double? busProgress,
    double? stopProgress,
    bool? isDelayed,
    String? lastKnownPlace,
    String? tripId,
    String? status,
    bool? hasPosition,
    bool? hasEta,
    double? latitude,
    double? longitude,
    List<TrackingStopPoint>? stops,
    String? routePolyline,
    double? heading,
    bool? etaWithTraffic,
    bool? passengerStop,
  }) => TrackingSnapshot(
    busNumber: busNumber ?? this.busNumber,
    busTypeName: busTypeName ?? this.busTypeName,
    operatorName: operatorName ?? this.operatorName,
    driverName: driverName ?? this.driverName,
    driverPhone: driverPhone ?? this.driverPhone,
    operatorPhone: operatorPhone ?? this.operatorPhone,
    stopName: stopName ?? this.stopName,
    etaMinutes: etaMinutes ?? this.etaMinutes,
    distanceKm: distanceKm ?? this.distanceKm,
    lastPingAt: lastPingAt ?? this.lastPingAt,
    busProgress: busProgress ?? this.busProgress,
    stopProgress: stopProgress ?? this.stopProgress,
    isDelayed: isDelayed ?? this.isDelayed,
    lastKnownPlace: lastKnownPlace ?? this.lastKnownPlace,
    tripId: tripId ?? this.tripId,
    status: status ?? this.status,
    hasPosition: hasPosition ?? this.hasPosition,
    hasEta: hasEta ?? this.hasEta,
    latitude: latitude ?? this.latitude,
    longitude: longitude ?? this.longitude,
    stops: stops ?? this.stops,
    routePolyline: routePolyline ?? this.routePolyline,
    heading: heading ?? this.heading,
    etaWithTraffic: etaWithTraffic ?? this.etaWithTraffic,
    passengerStop: passengerStop ?? this.passengerStop,
  );
}

/// A person to alert in an emergency.
@immutable
final class EmergencyContact {
  const EmergencyContact({
    required this.id,
    required this.name,
    required this.phone,
    required this.relation,
  });

  final String id;
  final String name;
  final String phone;
  final String relation;
}

/// An SOS that was sent (`POST /safety/sos`).
@immutable
final class SosAlert {
  const SosAlert({
    required this.id,
    required this.sentAt,
    required this.contactsMessaged,
    required this.locationSent,
  });

  final String id;
  final DateTime sentAt;
  /// Saved emergency contacts the server asked a message for; null when the
  /// server did not say. Delivery is not confirmed.
  final int? contactsMessaged;

  /// Whether the saved alert has a position from this phone.
  final bool locationSent;
}

/// A person who can follow the trip through the share link.
@immutable
final class SharePerson {
  const SharePerson({required this.name, this.viewedAt});

  final String name;

  /// Null until they open the link.
  final DateTime? viewedAt;
}

/// The share link of a trip and who has it (`/bookings/:id/share`).
@immutable
final class ShareState {
  const ShareState({
    required this.isActive,
    this.url,
    this.people = const <SharePerson>[],
    this.endsAt,
  });

  const ShareState.off() : this(isActive: false);

  final bool isActive;
  final String? url;
  final List<SharePerson> people;

  /// The link stops working then (an hour after arrival).
  final DateTime? endsAt;
}
