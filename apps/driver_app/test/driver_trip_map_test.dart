import 'package:driver_app/features/tracking/driver_trip_map.dart';
import 'package:driver_app/features/tracking/location_sharing.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

void main() {
  const server = <String, dynamic>{
    'latitude': 17.1,
    'longitude': 78.1,
    'isLive': false,
    'stops': <Map<String, dynamic>>[
      <String, dynamic>{'name': 'First', 'latitude': 17.0, 'longitude': 78.0, 'arrived': true},
      <String, dynamic>{'name': 'No place'},
      <String, dynamic>{'name': 'Second', 'latitude': 16.0, 'longitude': 78.0, 'arrived': false},
    ],
  };

  test('nothing to draw means no map, never a made-up position', () {
    final data = DriverMapData.from(
      server: null,
      sharing: const LocationSharingState(),
      tripId: 't1',
    );
    expect(data.isEmpty, isTrue);
    expect(data.bus, isNull);
  });

  test('the phone position of this trip wins over the server position', () {
    final data = DriverMapData.from(
      server: server,
      sharing: const LocationSharingState(tripId: 't1', latitude: 17.2, longitude: 78.2),
      tripId: 't1',
    );
    expect(data.bus, const LatLng(17.2, 78.2));
    expect(data.busIsOld, isFalse);
  });

  test('another trip being shared does not move this map', () {
    final data = DriverMapData.from(
      server: server,
      sharing: const LocationSharingState(tripId: 'other', latitude: 1, longitude: 2),
      tripId: 't1',
    );
    expect(data.bus, const LatLng(17.1, 78.1));
    expect(data.busIsOld, isTrue);
  });

  test('stops without a place are left out and the next stop is the first not reached', () {
    final data = DriverMapData.from(
      server: server,
      sharing: const LocationSharingState(),
      tripId: 't1',
    );
    expect(data.stops.map((s) => s.name), <String>['First', 'Second']);
    expect(data.nextStop?.name, 'Second');
    final one = directionsThrough(<LatLng>[data.nextStop!.position]).queryParameters;
    expect(one['destination'], '16.0,78.0');
    expect(one.containsKey('waypoints'), isFalse);
    // Several stops go in order: the ones on the way, then where this section ends
    const ahead = <LatLng>[LatLng(1, 1), LatLng(2, 2), LatLng(3, 3), LatLng(4, 4), LatLng(5, 5)];
    final through = directionsThrough(ahead, viaLimit: 9).queryParameters;
    expect(through['destination'], '5.0,5.0');
    expect(through['waypoints'], '1.0,1.0|2.0,2.0|3.0,3.0|4.0,4.0');
    final section = directionsThrough(ahead, viaLimit: 3).queryParameters;
    expect(section['destination'], '4.0,4.0');
    expect(section['waypoints'], '1.0,1.0|2.0,2.0|3.0,3.0');
  });
}
