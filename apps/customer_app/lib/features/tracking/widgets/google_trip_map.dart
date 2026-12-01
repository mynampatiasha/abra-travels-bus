import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_localization/shared_localization.dart';

import '../../../l10n/customer_strings.dart';
import 'tracking_map.dart';

/// The bus, the stops and the road on Google Maps. Without a road line from the
/// server nothing is drawn between stops, because a straight line would not be
/// the road the bus takes.
///
/// The buttons sit under the map: on the web a button drawn over it does not
/// receive taps.
class GoogleTripMap extends StatefulWidget {
  const GoogleTripMap({required this.spec, super.key});

  final MapSpec spec;

  @override
  State<GoogleTripMap> createState() => _GoogleTripMapState();
}

class _GoogleTripMapState extends State<GoogleTripMap> {
  GoogleMapController? _map;
  bool _follow = true;
  bool _traffic = false;

  LatLng? _bus(MapSpec spec) => spec.latitude == null || spec.longitude == null
      ? null
      : LatLng(spec.latitude!, spec.longitude!);

  Future<void> _move(CameraUpdate update) async {
    try {
      await _map?.animateCamera(update);
    } catch (_) {
      // The map is not laid out yet or was just closed
    }
  }

  @override
  void didUpdateWidget(GoogleTripMap oldWidget) {
    super.didUpdateWidget(oldWidget);
    final next = _bus(widget.spec);
    if (_follow && next != null && next != _bus(oldWidget.spec)) {
      _move(CameraUpdate.newLatLng(next));
    }
  }

  void _showBus() {
    final bus = _bus(widget.spec);
    setState(() => _follow = true);
    if (bus != null) _move(CameraUpdate.newLatLngZoom(bus, 13));
  }

  void _showRoute(List<LatLng> points) {
    if (points.length < 2) return;
    var south = points.first.latitude, north = south;
    var west = points.first.longitude, east = west;
    for (final p in points) {
      south = p.latitude < south ? p.latitude : south;
      north = p.latitude > north ? p.latitude : north;
      west = p.longitude < west ? p.longitude : west;
      east = p.longitude > east ? p.longitude : east;
    }
    setState(() => _follow = false);
    _move(
      CameraUpdate.newLatLngBounds(
        LatLngBounds(southwest: LatLng(south, west), northeast: LatLng(north, east)),
        40,
      ),
    );
  }

  @override
  void dispose() {
    _map = null;
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final spec = widget.spec;
    final bus = _bus(spec);
    final first = spec.stops.isEmpty ? null : spec.stops.first;
    final target = bus ??
        (first == null ? const LatLng(20.59, 78.96) : LatLng(first.latitude, first.longitude));
    final road = <LatLng>[
      for (final p in decodePolyline(spec.routePolyline)) LatLng(p.latitude, p.longitude),
    ];
    final route = road.length > 1
        ? road
        : <LatLng>[
            for (final s in spec.stops) LatLng(s.latitude, s.longitude),
            ?bus,
          ];

    return Column(
      children: <Widget>[
        Expanded(
          child: Semantics(
            label: spec.semanticsLabel,
            child: GoogleMap(
              initialCameraPosition: CameraPosition(target: target, zoom: 12),
              onMapCreated: (controller) => _map = controller,
              trafficEnabled: _traffic,
              myLocationButtonEnabled: false,
              // The map sits inside a scrolling list
              gestureRecognizers: <Factory<OneSequenceGestureRecognizer>>{
                Factory<OneSequenceGestureRecognizer>(EagerGestureRecognizer.new),
              },
              polylines: <Polyline>{
                if (road.length > 1)
                  Polyline(
                    polylineId: const PolylineId('road'),
                    points: road,
                    width: 5,
                    color: const Color(0xFF1677C8),
                  ),
              },
              markers: <Marker>{
                for (var i = 0; i < spec.stops.length; i++)
                  Marker(
                    markerId: MarkerId('stop-$i'),
                    position: LatLng(spec.stops[i].latitude, spec.stops[i].longitude),
                    infoWindow: InfoWindow(title: spec.stops[i].name),
                    alpha: spec.stops[i].arrived ? 0.45 : 1,
                    icon: BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueViolet),
                  ),
                if (bus != null)
                  Marker(
                    markerId: const MarkerId('bus'),
                    position: bus,
                    zIndexInt: 1,
                    infoWindow: InfoWindow(
                      title: l10n.text(
                        spec.isStale
                            ? CustomerStrings.mapLastKnownPosition
                            : CustomerStrings.mapBus,
                      ),
                    ),
                    icon: BitmapDescriptor.defaultMarkerWithHue(
                      spec.isStale ? BitmapDescriptor.hueRed : BitmapDescriptor.hueAzure,
                    ),
                  ),
              },
            ),
          ),
        ),
        Material(
          color: Theme.of(context).colorScheme.surface,
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 8),
            child: Row(
              children: <Widget>[
                TextButton.icon(
                  onPressed: bus == null ? null : _showBus,
                  icon: const Icon(Icons.directions_bus_rounded, size: 18),
                  label: Text(l10n.text(CustomerStrings.mapBus)),
                ),
                TextButton.icon(
                  onPressed: route.length < 2 ? null : () => _showRoute(route),
                  icon: const Icon(Icons.route_rounded, size: 18),
                  label: Text(l10n.text(CustomerStrings.mapWholeRoute)),
                ),
                FilterChip(
                  label: Text(l10n.text(CustomerStrings.mapTraffic)),
                  selected: _traffic,
                  onSelected: (v) => setState(() => _traffic = v),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
