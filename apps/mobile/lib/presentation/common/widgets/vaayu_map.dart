import 'dart:io' show Platform;
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import '../../../core/theme/vaayu_theme.dart';

/// Map tiles load from the internet. Widget tests run offline, so they draw the pins and route without tiles.
final bool _tilesEnabled = !Platform.environment.containsKey('FLUTTER_TEST');

/// The street map used across the VAAYU apps, with OpenStreetMap credit.
List<Widget> vaayuMapBase() => [
      if (_tilesEnabled)
        // OpenStreetMap's own tiles (CARTO's free tiles only work inside a web browser), darkened to match the app.
        // Fine for testing; a launch needs a paid tile plan (see the later list).
        TileLayer(
          urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          userAgentPackageName: 'in.vaayu.app',
          maxZoom: 19,
          tileBuilder: darkModeTileBuilder,
        ),
    ];

Widget vaayuMapCredit() => const Align(
      alignment: Alignment.bottomRight,
      child: Padding(
        padding: EdgeInsets.all(2),
        child: ColoredBox(
          color: Color(0x99000000),
          child: Padding(
            padding: EdgeInsets.symmetric(horizontal: 4, vertical: 1),
            child: Text('© OpenStreetMap contributors', style: TextStyle(fontSize: 9, color: Colors.white70)),
          ),
        ),
      ),
    );

/// A map showing an order: pickup pin, drop pin, the driver, and the road route.
/// The view fits everything in. It refits when the pins or route change, not on every driver move.
class VaayuTripMap extends StatefulWidget {
  final (double, double)? pickup;
  final (double, double)? drop;
  final (double, double)? driver;
  final List<(double, double)> route;
  final double height;

  const VaayuTripMap({super.key, this.pickup, this.drop, this.driver, this.route = const [], this.height = 200});

  @override
  State<VaayuTripMap> createState() => _VaayuTripMapState();
}

class _VaayuTripMapState extends State<VaayuTripMap> {
  final MapController _map = MapController();
  bool _ready = false;

  static LatLng _ll((double, double) p) => LatLng(p.$1, p.$2);

  List<LatLng> get _fitPoints => [
        if (widget.pickup != null) _ll(widget.pickup!),
        if (widget.drop != null) _ll(widget.drop!),
        if (widget.driver != null) _ll(widget.driver!),
        ...widget.route.map(_ll),
      ];

  void _fit() {
    final pts = _fitPoints;
    if (!_ready || pts.isEmpty) return;
    if (pts.length == 1) {
      _map.move(pts.first, 15);
    } else {
      _map.fitCamera(CameraFit.coordinates(coordinates: pts, padding: const EdgeInsets.all(36), maxZoom: 16));
    }
  }

  @override
  void didUpdateWidget(VaayuTripMap old) {
    super.didUpdateWidget(old);
    final driverWasOut = widget.driver != null && old.driver == null;
    if (old.pickup != widget.pickup || old.drop != widget.drop || old.route.length != widget.route.length || driverWasOut) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _fit());
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final pts = _fitPoints;
    final center = pts.isNotEmpty ? pts.first : const LatLng(17.385, 78.4867); // Hyderabad
    return ClipRRect(
      borderRadius: BorderRadius.circular(12),
      child: SizedBox(
        height: widget.height,
        child: FlutterMap(
          key: const Key('vaayu_trip_map'),
          mapController: _map,
          options: MapOptions(
            initialCenter: center,
            initialZoom: 13,
            backgroundColor: const Color(0xFF1B1D22),
            interactionOptions: const InteractionOptions(flags: InteractiveFlag.all & ~InteractiveFlag.rotate),
            onMapReady: () {
              _ready = true;
              _fit();
            },
          ),
          children: [
            ...vaayuMapBase(),
            if (widget.route.length >= 2)
              PolylineLayer(polylines: [
                Polyline(
                  points: widget.route.map(_ll).toList(),
                  strokeWidth: 5,
                  color: colors.secondary,
                  borderStrokeWidth: 2,
                  borderColor: Colors.black54,
                ),
              ]),
            MarkerLayer(markers: [
              if (widget.pickup != null) _pin(_ll(widget.pickup!), colors.primary, Icons.trip_origin, const Key('map_pin_pickup')),
              if (widget.drop != null) _pin(_ll(widget.drop!), colors.danger, Icons.location_on, const Key('map_pin_drop')),
              if (widget.driver != null)
                Marker(
                  point: _ll(widget.driver!),
                  width: 38,
                  height: 38,
                  child: Container(
                    key: const Key('map_pin_driver'),
                    decoration: BoxDecoration(color: colors.secondary, shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 2)),
                    child: const Icon(Icons.local_shipping, size: 20, color: Colors.black),
                  ),
                ),
            ]),
            vaayuMapCredit(),
          ],
        ),
      ),
    );
  }

  Marker _pin(LatLng p, Color color, IconData icon, Key key) => Marker(
        point: p,
        width: 36,
        height: 36,
        alignment: icon == Icons.location_on ? Alignment.topCenter : Alignment.center,
        child: Icon(icon, key: key, color: color, size: 32, shadows: const [Shadow(blurRadius: 4, color: Colors.black)]),
      );
}
