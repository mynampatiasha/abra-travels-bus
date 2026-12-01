import 'dart:math' as math;

import 'polyline.dart';

/// The road line cut at the bus: what it has driven and what is still ahead.
typedef RouteSplit = ({
  List<GeoPosition> covered,
  List<GeoPosition> remaining,
  double offRouteMetres,
});

/// A bus further than this from the road line is not placed on it: the line stays whole.
const routeSnapLimitMetres = 2000.0;

/// Cuts [road] at the point nearest to [bus]. Without a bus, without a line, or with a bus
/// far from the line, everything counts as still ahead.
RouteSplit splitRoute(List<GeoPosition> road, GeoPosition? bus) {
  if (road.length < 2 || bus == null) {
    return (covered: const <GeoPosition>[], remaining: road, offRouteMetres: 0);
  }
  // Flat metres around the bus: plenty exact for finding the nearest piece of road
  final scale = math.cos(bus.latitude * math.pi / 180);
  double x(GeoPosition p) => (p.longitude - bus.longitude) * 111320 * scale;
  double y(GeoPosition p) => (p.latitude - bus.latitude) * 110570;

  var best = double.infinity;
  var segment = 0;
  var along = 0.0;
  for (var i = 0; i < road.length - 1; i++) {
    final ax = x(road[i]), ay = y(road[i]);
    final dx = x(road[i + 1]) - ax, dy = y(road[i + 1]) - ay;
    final lengthSquared = dx * dx + dy * dy;
    final t = lengthSquared == 0
        ? 0.0
        : (-(ax * dx + ay * dy) / lengthSquared).clamp(0.0, 1.0);
    final distance = math.sqrt(math.pow(ax + t * dx, 2) + math.pow(ay + t * dy, 2));
    if (distance < best) {
      best = distance;
      segment = i;
      along = t;
    }
  }
  if (best > routeSnapLimitMetres) {
    return (covered: const <GeoPosition>[], remaining: road, offRouteMetres: best);
  }
  final a = road[segment], b = road[segment + 1];
  final cut = (
    latitude: a.latitude + (b.latitude - a.latitude) * along,
    longitude: a.longitude + (b.longitude - a.longitude) * along,
  );
  return (
    covered: <GeoPosition>[...road.take(segment + 1), cut],
    remaining: <GeoPosition>[cut, ...road.skip(segment + 1)],
    offRouteMetres: best,
  );
}
