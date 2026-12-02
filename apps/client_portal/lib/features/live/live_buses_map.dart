import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_ui/shared_ui.dart';

/// The running buses on Google Maps, at the positions their drivers' phones sent.
/// Green is live, orange delayed, red signal lost (last known position), violet an SOS.
///
/// The map buttons sit above the map, not on it: on the web a button drawn over the
/// map does not receive clicks.
class LiveBusesMap extends StatefulWidget {
  const LiveBusesMap({
    required this.buses,
    this.selectedTripId,
    this.onSelect,
    this.alerts = const <Map<dynamic, dynamic>>[],
    super.key,
  });

  final List<dynamic> buses;
  final String? selectedTripId;
  final ValueChanged<String>? onSelect;

  /// Open SOS alerts that carry a `latitude` and `longitude`.
  final List<Map<dynamic, dynamic>> alerts;

  @override
  State<LiveBusesMap> createState() => _LiveBusesMapState();
}

LatLng? _positionOf(Map<dynamic, dynamic> m) {
  final lat = m['latitude'], lng = m['longitude'];
  if (lat is! num || lng is! num) return null;
  return LatLng(lat.toDouble(), lng.toDouble());
}

class _LiveBusesMapState extends State<LiveBusesMap> {
  GoogleMapController? _map;
  bool _traffic = false;
  bool _satellite = false;
  late final MapMarkerImages _images = MapMarkerImages(() {
    if (mounted) setState(() {});
  });

  /// The drawn picture, or the plain pin for the moment it takes to draw.
  BitmapDescriptor _icon(Uint8List? bytes, double size) => bytes == null
      ? BitmapDescriptor.defaultMarker
      : BitmapDescriptor.bytes(bytes, width: size);

  List<Map<dynamic, dynamic>> get _located => widget.buses
      .whereType<Map<dynamic, dynamic>>()
      .where((b) => b['hasPosition'] != false && _positionOf(b) != null)
      .toList();

  Map<dynamic, dynamic>? _selectedIn(List<dynamic> buses) => buses
      .whereType<Map<dynamic, dynamic>>()
      .where((b) => '${b['tripId']}' == widget.selectedTripId)
      .firstOrNull;

  @override
  void didUpdateWidget(LiveBusesMap old) {
    super.didUpdateWidget(old);
    final now = _selectedIn(widget.buses);
    if (now == null) return;
    final position = _positionOf(now);
    if (position == null) return;
    final before = _selectedIn(old.buses);
    // Follow the chosen bus: when another one is picked, or when this one moves
    if (old.selectedTripId != widget.selectedTripId) {
      _move(CameraUpdate.newLatLngZoom(position, 12));
    } else if (before == null || _positionOf(before) != position) {
      _move(CameraUpdate.newLatLng(position));
    }
  }

  Future<void> _move(CameraUpdate update) async {
    try {
      await _map?.animateCamera(update);
    } catch (_) {
      // The map is not laid out yet or was just closed
    }
  }

  void _showAll() {
    final points = <LatLng>[
      for (final b in _located) _positionOf(b)!,
      for (final a in widget.alerts)
        if (_positionOf(a) != null) _positionOf(a)!,
    ];
    if (points.isEmpty) return;
    if (points.length == 1) {
      _move(CameraUpdate.newLatLngZoom(points.first, 12));
      return;
    }
    var south = points.first.latitude, north = south;
    var west = points.first.longitude, east = west;
    for (final p in points) {
      south = p.latitude < south ? p.latitude : south;
      north = p.latitude > north ? p.latitude : north;
      west = p.longitude < west ? p.longitude : west;
      east = p.longitude > east ? p.longitude : east;
    }
    _move(
      CameraUpdate.newLatLngBounds(
        LatLngBounds(southwest: LatLng(south, west), northeast: LatLng(north, east)),
        56,
      ),
    );
  }

  @override
  void dispose() {
    _images.dispose();
    _map = null;
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final located = _located;
    final alerts = widget.alerts.where((a) => _positionOf(a) != null).toList();
    if (located.isEmpty && alerts.isEmpty) {
      return const Center(child: Text('No bus has sent a location yet.'));
    }
    // A browser without the Google script (no key) would show only an error box
    if (!googleMapsScriptReady) {
      return const Center(child: Text('The map is not available right now.'));
    }
    final selected = _selectedIn(widget.buses);
    final road = decodePolyline(selected?['routePolyline'] as String?)
        .map((p) => LatLng(p.latitude, p.longitude))
        .toList();
    final stops = (selected?['stops'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<dynamic, dynamic>>()
        .where((s) => _positionOf(s) != null)
        .toList();
    final nextStop = stops.indexWhere((s) => s['arrived'] != true);
    final chosenAt = selected == null ? null : _positionOf(selected);
    final split = splitRoute(
      <GeoPosition>[for (final p in road) (latitude: p.latitude, longitude: p.longitude)],
      chosenAt == null ? null : (latitude: chosenAt.latitude, longitude: chosenAt.longitude),
    );
    List<LatLng> points(List<GeoPosition> from) =>
        <LatLng>[for (final p in from) LatLng(p.latitude, p.longitude)];

    return Column(
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.all(6),
          child: Wrap(
            spacing: 6,
            runSpacing: 6,
            alignment: WrapAlignment.center,
            children: <Widget>[
              ActionChip(
                avatar: const Icon(Icons.zoom_out_map, size: 18),
                label: const Text('Show all'),
                onPressed: _showAll,
              ),
              FilterChip(
                label: const Text('Traffic'),
                selected: _traffic,
                onSelected: (v) => setState(() => _traffic = v),
              ),
              FilterChip(
                label: const Text('Satellite'),
                selected: _satellite,
                onSelected: (v) => setState(() => _satellite = v),
              ),
            ],
          ),
        ),
        Expanded(
          child: GoogleMap(
            initialCameraPosition: CameraPosition(
              target: selected != null && _positionOf(selected) != null
                  ? _positionOf(selected)!
                  : _positionOf(located.isNotEmpty ? located.first : alerts.first)!,
              zoom: 8,
            ),
            onMapCreated: (c) => _map = c,
            trafficEnabled: _traffic,
            mapType: _satellite ? MapType.hybrid : MapType.normal,
            myLocationButtonEnabled: false,
            gestureRecognizers: <Factory<OneSequenceGestureRecognizer>>{
              Factory<OneSequenceGestureRecognizer>(EagerGestureRecognizer.new),
            },
            polylines: <Polyline>{
              if (split.covered.length > 1)
                Polyline(polylineId: const PolylineId('covered'), points: points(split.covered), width: 5, color: const Color(0xFF94A3B8)),
              if (road.length > 1)
                Polyline(polylineId: const PolylineId('road'), points: points(split.remaining), width: 5, color: const Color(0xFF1677C8))
              else if (!kIsWeb && stops.length > 1)
                // Without a road line: straight dashes between the stops, so it does not look like a road
                // (a browser draws no dashes, so there the numbered stops stand alone)
                Polyline(
                  polylineId: const PolylineId('stops'),
                  points: <LatLng>[for (final s in stops) _positionOf(s)!],
                  width: 3,
                  color: const Color(0xFF9AA5B1),
                  patterns: <PatternItem>[PatternItem.dash(18), PatternItem.gap(10)],
                ),
            },
            circles: <Circle>{
              for (var i = 0; i < stops.length; i++)
                Circle(
                  circleId: CircleId('stop$i'),
                  center: _positionOf(stops[i])!,
                  radius: 300,
                  strokeWidth: 2,
                  strokeColor: const Color(0xFF0A2A66),
                  fillColor: stops[i]['arrived'] == true ? const Color(0xFF1B8A5A) : Colors.white,
                ),
            },
            markers: <Marker>{
              for (var i = 0; i < stops.length; i++)
                Marker(
                  markerId: MarkerId('stop$i'),
                  position: _positionOf(stops[i])!,
                  anchor: const Offset(0.5, 0.5),
                  infoWindow: InfoWindow(title: '${i + 1}. ${stops[i]['name'] ?? ''}'),
                  icon: _icon(
                    _images.stop(number: i + 1, passed: stops[i]['arrived'] == true, next: i == nextStop),
                    MapMarkerImages.stopSize,
                  ),
                ),
              for (final b in located)
                Marker(
                  markerId: MarkerId('${b['tripId']}'),
                  position: _positionOf(b)!,
                  infoWindow: InfoWindow(
                    title: '${b['busRegistration']}',
                    snippet: '${b['status']} | ${b['speed'] ?? 0} km/h',
                  ),
                  anchor: const Offset(0.5, 0.5),
                  icon: _icon(
                    _images.bus(
                      headingDegrees: (b['heading'] as num?)?.toDouble(),
                      colour: switch (b['status']) {
                        'LIVE' => 0xFF1B8A5A,
                        'DELAYED' => 0xFFD97706,
                        _ => 0xFFDC2626,
                      },
                    ),
                    MapMarkerImages.busSize,
                  ),
                  zIndexInt: '${b['tripId']}' == widget.selectedTripId ? 2 : 1,
                  onTap: () => widget.onSelect?.call('${b['tripId']}'),
                ),
              for (var i = 0; i < alerts.length; i++)
                Marker(
                  markerId: MarkerId('sos$i'),
                  position: _positionOf(alerts[i])!,
                  // Drawn just above its point, so a bus at the same place stays visible
                  anchor: const Offset(0.5, 1.15),
                  icon: _icon(_images.alert(), MapMarkerImages.busSize),
                  infoWindow: InfoWindow(title: 'SOS: ${alerts[i]['trip'] ?? ''}'),
                  zIndexInt: 3,
                ),
            },
          ),
        ),
      ],
    );
  }
}
