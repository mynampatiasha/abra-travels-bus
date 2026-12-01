/// A point on the earth, in degrees.
typedef GeoPosition = ({double latitude, double longitude});

/// Decodes a Google encoded polyline (precision 5), the road line the tracking API sends.
/// Text that is cut off or not a polyline gives an empty list, so a map simply shows
/// no road line.
List<GeoPosition> decodePolyline(String? encoded) {
  if (encoded == null || encoded.isEmpty) return const <GeoPosition>[];
  final points = <GeoPosition>[];
  var index = 0;
  var latitude = 0;
  var longitude = 0;

  int? next() {
    var shift = 0;
    var result = 0;
    while (index < encoded.length && shift < 35) {
      final chunk = encoded.codeUnitAt(index++) - 63;
      if (chunk < 0 || chunk > 63) return null;
      // Multiplication instead of shifts: the web has 32 bit bit operations
      result += (chunk % 32) * (1 << shift);
      shift += 5;
      if (chunk < 32) {
        return result.isOdd ? -((result + 1) ~/ 2) : result ~/ 2;
      }
    }
    return null;
  }

  while (index < encoded.length) {
    final dLat = next();
    final dLng = next();
    if (dLat == null || dLng == null) return const <GeoPosition>[];
    latitude += dLat;
    longitude += dLng;
    final point = (latitude: latitude / 1e5, longitude: longitude / 1e5);
    if (point.latitude.abs() > 90 || point.longitude.abs() > 180) {
      return const <GeoPosition>[];
    }
    points.add(point);
  }
  return points;
}
