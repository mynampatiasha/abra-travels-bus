import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';

/// Where the phone is when an SOS is sent.
typedef SosPosition = ({double latitude, double longitude});

/// The longest an SOS waits for a position before going without one.
const sosPositionWait = Duration(seconds: 5);

/// The phone's position, or null when it is switched off, not allowed or too
/// slow. It never throws and never takes much longer than [sosPositionWait]:
/// the alert matters more than the position.
Future<SosPosition?> readSosPosition() async {
  try {
    return await _read().timeout(sosPositionWait);
  } on Object {
    return null;
  }
}

Future<SosPosition?> _read() async {
  if (!await Geolocator.isLocationServiceEnabled()) return null;
  var permission = await Geolocator.checkPermission();
  if (permission == LocationPermission.denied) {
    permission = await Geolocator.requestPermission();
  }
  if (permission == LocationPermission.denied ||
      permission == LocationPermission.deniedForever) {
    return null;
  }
  final position = await Geolocator.getCurrentPosition(
    locationSettings: const LocationSettings(accuracy: LocationAccuracy.high),
  );
  return (latitude: position.latitude, longitude: position.longitude);
}

/// Tests replace this: they have no GPS.
final sosPositionProvider = Provider<Future<SosPosition?> Function()>(
  (ref) => readSosPosition,
);
