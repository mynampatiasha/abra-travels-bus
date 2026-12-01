import 'package:shared_core/shared_core.dart';
import 'package:test/test.dart';

void main() {
  // A road running due east along latitude 17
  const road = <GeoPosition>[
    (latitude: 17, longitude: 78),
    (latitude: 17, longitude: 78.1),
    (latitude: 17, longitude: 78.2),
  ];

  test('cuts the road where the bus is', () {
    final split = splitRoute(road, (latitude: 17.001, longitude: 78.15));
    expect(split.covered, hasLength(3));
    expect(split.covered.last.longitude, closeTo(78.15, 0.0005));
    expect(split.remaining.first.longitude, closeTo(78.15, 0.0005));
    expect(split.remaining.last, road.last);
    expect(split.offRouteMetres, closeTo(111, 2));
  });

  test('keeps the whole road when the bus is far from it', () {
    final split = splitRoute(road, (latitude: 17.1, longitude: 78.1));
    expect(split.covered, isEmpty);
    expect(split.remaining, road);
    expect(split.offRouteMetres, greaterThan(routeSnapLimitMetres));
  });

  test('keeps the whole road without a bus', () {
    expect(splitRoute(road, null).remaining, road);
  });
}
