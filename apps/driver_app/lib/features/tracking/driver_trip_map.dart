import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_ui/shared_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/l10n/driver_strings.dart';
import 'location_sharing.dart';

/// One stop of the trip that has coordinates.
@immutable
class DriverMapStop {
  const DriverMapStop({required this.name, required this.position, required this.arrived});

  final String name;
  final LatLng position;
  final bool arrived;
}

/// What the driver's map draws. Only real values: the phone's own fix, or else
/// the server's last position, and the server's stops and road line.
@immutable
class DriverMapData {
  const DriverMapData({
    this.bus,
    this.busFromPhone = false,
    this.busIsOld = false,
    this.heading,
    this.stops = const <DriverMapStop>[],
    this.road = const <LatLng>[],
  });

  factory DriverMapData.from({
    required Map<String, dynamic>? server,
    required LocationSharingState sharing,
    required String tripId,
  }) {
    LatLng? at(Object? latitude, Object? longitude) => latitude is num && longitude is num
        ? LatLng(latitude.toDouble(), longitude.toDouble())
        : null;

    final phone = sharing.tripId == tripId ? at(sharing.latitude, sharing.longitude) : null;
    final bus = phone ?? at(server?['latitude'], server?['longitude']);
    final stops = <DriverMapStop>[];
    for (final stop in (server?['stops'] as List<dynamic>?) ?? const <dynamic>[]) {
      if (stop is! Map) continue;
      final position = at(stop['latitude'], stop['longitude']);
      if (position == null) continue;
      stops.add(
        DriverMapStop(
          name: '${stop['name'] ?? ''}',
          position: position,
          arrived: stop['arrived'] == true,
        ),
      );
    }
    return DriverMapData(
      bus: bus,
      busFromPhone: phone != null,
      busIsOld: phone == null && bus != null && server?['isLive'] != true,
      heading: (server?['heading'] as num?)?.toDouble(),
      stops: stops,
      road: <LatLng>[
        for (final p in decodePolyline(server?['routePolyline'] as String?))
          LatLng(p.latitude, p.longitude),
      ],
    );
  }

  final LatLng? bus;
  final bool busFromPhone;
  final bool busIsOld;

  /// The way the bus is heading, in degrees from north.
  final double? heading;
  final List<DriverMapStop> stops;
  final List<LatLng> road;

  bool get isEmpty => bus == null && stops.isEmpty;

  /// The stops still to reach, in order.
  List<LatLng> get ahead => <LatLng>[
    for (final stop in stops)
      if (!stop.arrived) stop.position,
  ];

  DriverMapStop? get nextStop {
    for (final stop in stops) {
      if (!stop.arrived) return stop;
    }
    return null;
  }

  /// Everything the "Whole route" button has to fit on screen.
  List<LatLng> get extent => <LatLng>[
    ...road,
    for (final stop in stops) stop.position,
    ?bus,
  ];
}

/// Google Maps works in the Android and iPhone apps, and in a browser once its
/// script has loaded (it needs a key).
bool get driverMapSupported => kIsWeb
    ? googleMapsScriptReady
    : defaultTargetPlatform == TargetPlatform.android ||
          defaultTargetPlatform == TargetPlatform.iOS;

/// How many stops Google Maps takes on the way: fewer from a browser.
const navigationViaLimit = kIsWeb ? 3 : 9;

/// Google Maps' own turn-by-turn directions through the stops still ahead, in
/// order. A longer run is done a section at a time: the next press carries on
/// from the first stop not yet reached. Google chooses the roads between them.
/// Location sharing goes on while the driver follows them.
Uri directionsThrough(List<LatLng> ahead, {int viaLimit = navigationViaLimit}) {
  String at(LatLng p) => '${p.latitude},${p.longitude}';
  final section = ahead.take(viaLimit + 1).toList();
  return Uri.https('www.google.com', '/maps/dir/', <String, String>{
    'api': '1',
    'destination': at(section.last),
    if (section.length > 1)
      'waypoints': section.take(section.length - 1).map(at).join('|'),
    'travelmode': 'driving',
  });
}

/// The map with its buttons. The map takes the height it is given by the
/// parent, so [mapHeight] is null only where the parent has a fixed height.
class DriverTripMap extends StatefulWidget {
  const DriverTripMap({
    required this.data,
    required this.onRefresh,
    this.onFullScreen,
    this.mapHeight,
    super.key,
  });

  final DriverMapData data;
  final VoidCallback onRefresh;
  final VoidCallback? onFullScreen;
  final double? mapHeight;

  @override
  State<DriverTripMap> createState() => _DriverTripMapState();
}

class _DriverTripMapState extends State<DriverTripMap> {
  GoogleMapController? _map;
  bool _follow = true;
  bool _traffic = false;

  Future<void> _move(CameraUpdate update) async {
    try {
      await _map?.animateCamera(update);
    } on Object {
      // The map is not laid out yet or was just closed
    }
  }

  @override
  void didUpdateWidget(DriverTripMap oldWidget) {
    super.didUpdateWidget(oldWidget);
    final bus = widget.data.bus;
    if (_follow && bus != null && bus != oldWidget.data.bus) {
      unawaited(_move(CameraUpdate.newLatLng(bus)));
    }
  }

  void _showBus() {
    final bus = widget.data.bus;
    setState(() => _follow = true);
    if (bus != null) unawaited(_move(CameraUpdate.newLatLngZoom(bus, 15)));
  }

  void _showRoute() {
    final points = widget.data.extent;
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
    unawaited(
      _move(
        CameraUpdate.newLatLngBounds(
          LatLngBounds(southwest: LatLng(south, west), northeast: LatLng(north, east)),
          48,
        ),
      ),
    );
  }

  late final MapMarkerImages _images = MapMarkerImages(() {
    if (mounted) setState(() {});
  });

  /// The drawn picture, or the plain pin for the moment it takes to draw.
  BitmapDescriptor _icon(Uint8List? bytes, double size) => bytes == null
      ? BitmapDescriptor.defaultMarker
      : BitmapDescriptor.bytes(bytes, width: size);

  Future<void> _navigate(List<LatLng> ahead) async {
    final messenger = ScaffoldMessenger.of(context);
    final failed = AbraLocalizations.of(context).text(DriverStrings.mapNoGoogle);
    var opened = false;
    try {
      opened = await launchUrl(directionsThrough(ahead), mode: LaunchMode.externalApplication);
    } on Object {
      opened = false;
    }
    if (!opened && mounted) {
      messenger.showSnackBar(SnackBar(content: Text(failed)));
    }
  }

  @override
  void dispose() {
    _images.dispose();
    _map = null;
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final data = widget.data;
    final bus = data.bus;
    final next = data.nextStop;
    final target = bus ?? data.stops.first.position;
    final split = splitRoute(
      <GeoPosition>[for (final p in data.road) (latitude: p.latitude, longitude: p.longitude)],
      bus == null ? null : (latitude: bus.latitude, longitude: bus.longitude),
    );
    List<LatLng> points(List<GeoPosition> from) =>
        <LatLng>[for (final p in from) LatLng(p.latitude, p.longitude)];
    final nextIndex = data.stops.indexWhere((s) => !s.arrived);

    final map = Semantics(
      label: l10n.text(DriverStrings.mapSemantics),
      child: GoogleMap(
        initialCameraPosition: CameraPosition(target: target, zoom: 13),
        onMapCreated: (controller) => _map = controller,
        trafficEnabled: _traffic,
        myLocationButtonEnabled: false,
        mapToolbarEnabled: false,
        // The map sits inside a scrolling list
        gestureRecognizers: <Factory<OneSequenceGestureRecognizer>>{
          Factory<OneSequenceGestureRecognizer>(EagerGestureRecognizer.new),
        },
        polylines: <Polyline>{
          if (split.covered.length > 1)
            Polyline(
              polylineId: const PolylineId('covered'),
              points: points(split.covered),
              width: 5,
              color: const Color(0xFF94A3B8),
            ),
          if (split.remaining.length > 1)
            Polyline(
              polylineId: const PolylineId('road'),
              points: points(split.remaining),
              width: 5,
              color: const Color(0xFF1677C8),
            ),
        },
        markers: <Marker>{
          for (var i = 0; i < data.stops.length; i++)
            Marker(
              markerId: MarkerId('stop-$i'),
              position: data.stops[i].position,
              infoWindow: InfoWindow(
                title: '${i + 1}. ${data.stops[i].name.isEmpty ? l10n.text(DriverStrings.mapStop) : data.stops[i].name}',
              ),
              anchor: const Offset(0.5, 0.5),
              icon: _icon(
                _images.stop(number: i + 1, passed: data.stops[i].arrived, next: i == nextIndex),
                MapMarkerImages.stopSize,
              ),
            ),
          if (bus != null)
            Marker(
              markerId: const MarkerId('bus'),
              position: bus,
              zIndexInt: 1,
              infoWindow: InfoWindow(
                title: l10n.text(data.busIsOld ? DriverStrings.mapLastPosition : DriverStrings.mapYourBus),
              ),
              anchor: const Offset(0.5, 0.5),
              icon: _icon(
                _images.bus(headingDegrees: data.heading, old: data.busIsOld),
                MapMarkerImages.busSize,
              ),
            ),
        },
      ),
    );

    return Column(
      mainAxisSize: widget.mapHeight == null ? MainAxisSize.max : MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        if (widget.mapHeight == null)
          Expanded(child: map)
        else
          SizedBox(height: widget.mapHeight, child: map),
        Padding(
          padding: const EdgeInsets.all(8),
          child: Wrap(
            spacing: 8,
            runSpacing: 4,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              if (next != null)
                FilledButton.icon(
                  onPressed: () => unawaited(_navigate(data.ahead)),
                  icon: const Icon(Icons.navigation_rounded, size: 18),
                  label: Text(l10n.text(DriverStrings.mapNavigate)),
                ),
              OutlinedButton.icon(
                onPressed: bus == null ? null : _showBus,
                icon: const Icon(Icons.directions_bus_rounded, size: 18),
                label: Text(l10n.text(DriverStrings.mapMyBus)),
              ),
              OutlinedButton.icon(
                onPressed: data.extent.length < 2 ? null : _showRoute,
                icon: const Icon(Icons.route_rounded, size: 18),
                label: Text(l10n.text(DriverStrings.mapWholeRoute)),
              ),
              FilterChip(
                label: Text(l10n.text(DriverStrings.mapTraffic)),
                selected: _traffic,
                onSelected: (value) => setState(() => _traffic = value),
              ),
              IconButton(
                tooltip: l10n.text(DriverStrings.mapRefresh),
                onPressed: widget.onRefresh,
                icon: const Icon(Icons.refresh_rounded),
              ),
              if (widget.onFullScreen != null)
                IconButton(
                  tooltip: l10n.text(DriverStrings.mapFullScreen),
                  onPressed: widget.onFullScreen,
                  icon: const Icon(Icons.fullscreen_rounded),
                ),
            ],
          ),
        ),
      ],
    );
  }
}
