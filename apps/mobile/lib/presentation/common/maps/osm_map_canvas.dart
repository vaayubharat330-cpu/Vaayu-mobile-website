import 'dart:io' show Platform;
import 'dart:math' as math;
import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import '../../../core/theme/vaayu_colors.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../domain/maps/geo.dart';
import 'map_canvas.dart';

// The OpenStreetMap engine behind [MapCanvas]. This is the only file (with the pin picker's tile credit)
// that knows about flutter_map; a Google Maps engine replaces it without touching any screen.

/// Map tiles load from the internet. Widget tests run offline, so they draw pins and lines without tiles.
final bool osmTilesEnabled = !Platform.environment.containsKey('FLUTTER_TEST');

LatLng _ll(GeoPoint p) => LatLng(p.$1, p.$2);

class OsmMapCanvasController extends MapCanvasController {
  final MapController map = MapController();
  bool _ready = false;

  @override
  bool get isReady => _ready;

  @override
  GeoPoint? get center {
    if (!_ready) return null;
    final c = map.camera.center;
    return (c.latitude, c.longitude);
  }

  @override
  void moveTo(GeoPoint point, {double? zoom}) {
    if (!_ready) return;
    map.move(_ll(point), zoom ?? map.camera.zoom);
  }

  @override
  void fitTo(List<GeoPoint> points, {EdgeInsets padding = const EdgeInsets.all(36), double maxZoom = 16}) {
    if (!_ready || points.isEmpty) return;
    if (points.length == 1 || points.every((p) => distanceKm(p, points.first) < 0.05)) {
      final p = points.first;
      if (padding.top == padding.bottom && padding.left == padding.right) {
        map.move(_ll(p), math.min(maxZoom, 16));
        return;
      }
      // Something covers part of the map (a sheet, a top bar): fit a small box around the point
      // inside the part that shows, so the point sits in the middle of what the person can see.
      const d = 0.0035;
      map.fitCamera(CameraFit.coordinates(
        coordinates: [_ll((p.$1 - d, p.$2 - d)), _ll((p.$1 + d, p.$2 + d))],
        padding: padding,
        maxZoom: math.min(maxZoom, 16),
      ));
      return;
    }
    map.fitCamera(CameraFit.coordinates(coordinates: points.map(_ll).toList(), padding: padding, maxZoom: maxZoom));
  }

  @override
  void dispose() => map.dispose();
}

class OsmMapCanvas extends StatefulWidget {
  final MapCanvas canvas;
  const OsmMapCanvas({super.key, required this.canvas});

  @override
  State<OsmMapCanvas> createState() => _OsmMapCanvasState();
}

class _OsmMapCanvasState extends State<OsmMapCanvas> {
  OsmMapCanvasController? _own;

  OsmMapCanvasController get _controller {
    final given = widget.canvas.controller;
    if (given is OsmMapCanvasController) return given;
    return _own ??= OsmMapCanvasController();
  }

  @override
  void dispose() {
    _own?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.canvas;
    final colors = VaayuTheme.colorsOf(context);
    // Pickup and drop first, vehicles on top, so a truck parked at the pickup covers the dot, not the reverse.
    final ordered = [...c.pins]..sort((a, b) => _layer(a.kind).compareTo(_layer(b.kind)));
    return FlutterMap(
      key: c.testKey == null ? null : Key(c.testKey!),
      mapController: _controller.map,
      options: MapOptions(
        initialCenter: _ll(c.initialCenter),
        initialZoom: c.initialZoom,
        backgroundColor: const Color(0xFF1B1D22),
        interactionOptions: InteractionOptions(flags: c.interactive ? InteractiveFlag.all & ~InteractiveFlag.rotate : InteractiveFlag.none),
        onPositionChanged: (camera, byUser) => c.onCameraMove?.call((camera.center.latitude, camera.center.longitude), byUser),
        onMapReady: () {
          _controller._ready = true;
          c.onReady?.call();
        },
      ),
      children: [
        if (osmTilesEnabled)
          // OpenStreetMap's own tiles (CARTO's free tiles only work inside a web browser), shown in its normal light style, which matches the
          // app. Fine for testing; a launch needs a paid tile plan (see the later list).
          TileLayer(
            urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
            userAgentPackageName: 'in.vaayu.app',
            maxZoom: 19,
          ),
        if (c.lines.any((l) => l.points.length >= 2))
          PolylineLayer(polylines: [
            for (final l in c.lines.where((l) => l.style == MapLineStyle.upcoming && l.points.length >= 2))
              Polyline(
                points: l.points.map(_ll).toList(),
                strokeWidth: 4,
                color: colors.textSecondary.withValues(alpha: 0.55),
                pattern: StrokePattern.dashed(segments: const [10, 8]),
              ),
            for (final l in c.lines.where((l) => l.style == MapLineStyle.active && l.points.length >= 2))
              Polyline(
                points: l.points.map(_ll).toList(),
                strokeWidth: 5,
                color: colors.secondary,
                borderStrokeWidth: 2,
                borderColor: Colors.black54,
              ),
          ]),
        MarkerLayer(markers: [for (final p in ordered) _marker(p, colors)]),
        const _OsmCredit(),
      ],
    );
  }

  static int _layer(MapPinKind k) => switch (k) {
        MapPinKind.nearbyVehicle => 0,
        MapPinKind.pickup || MapPinKind.drop => 1,
        MapPinKind.me => 2,
        MapPinKind.vehicle => 3,
      };

  Marker _marker(MapPin p, VaayuColors colors) {
    final key = p.testKey == null ? null : Key(p.testKey!);
    switch (p.kind) {
      case MapPinKind.pickup:
        if (p.highlighted) {
          // The driver is at the pickup: a ring around his truck instead of a dot under it.
          return Marker(
            point: _ll(p.at),
            width: 58,
            height: 58,
            child: Container(
              key: key,
              decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: colors.primary, width: 3), color: colors.primary.withValues(alpha: 0.15)),
            ),
          );
        }
        return Marker(
          point: _ll(p.at),
          width: 36,
          height: 36,
          child: Icon(Icons.trip_origin, key: key, color: colors.primary, size: 30, shadows: const [Shadow(blurRadius: 3, color: Colors.black26)]),
        );
      case MapPinKind.drop:
        return Marker(
          point: _ll(p.at),
          width: 36,
          height: 36,
          alignment: Alignment.topCenter,
          child: Stack(key: key, alignment: Alignment.topCenter, children: [
            Icon(Icons.location_on, color: colors.primary, size: 36, shadows: const [Shadow(blurRadius: 3, color: Colors.black26)]),
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Container(
                width: 14,
                height: 14,
                padding: const EdgeInsets.all(2),
                decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle),
                child: Image.asset('assets/brand/monogram.png', fit: BoxFit.contain, excludeFromSemantics: true),
              ),
            ),
          ]),
        );
      case MapPinKind.me:
        return Marker(
          point: _ll(p.at),
          width: 22,
          height: 22,
          child: Container(
            key: key,
            decoration: BoxDecoration(color: const Color(0xFF4C8DFF), shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 3)),
          ),
        );
      case MapPinKind.vehicle:
      case MapPinKind.nearbyVehicle:
        final nearby = p.kind == MapPinKind.nearbyVehicle;
        final size = nearby ? 30.0 : 40.0;
        return Marker(
          point: _ll(p.at),
          width: size + 14,
          height: size + 14,
          child: _VehicleBadge(key: key, size: size, heading: p.heading, color: nearby ? colors.textSecondary : colors.secondary),
        );
    }
  }
}

/// A truck in a circle with a pointer showing which way it is heading.
class _VehicleBadge extends StatelessWidget {
  final double size;
  final double heading;
  final Color color;
  const _VehicleBadge({super.key, required this.size, required this.heading, required this.color});

  @override
  Widget build(BuildContext context) {
    return Stack(alignment: Alignment.center, children: [
      Transform.rotate(
        angle: heading * math.pi / 180,
        child: SizedBox(
          width: size + 14,
          height: size + 14,
          child: Align(
            alignment: Alignment.topCenter,
            child: Icon(Icons.navigation, size: 14, color: color, shadows: const [Shadow(blurRadius: 3, color: Colors.black)]),
          ),
        ),
      ),
      Container(
        width: size,
        height: size,
        decoration: BoxDecoration(color: color, shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 2), boxShadow: const [BoxShadow(blurRadius: 4, color: Colors.black54)]),
        child: Icon(Icons.local_shipping, size: size * 0.52, color: Colors.black),
      ),
    ]);
  }
}

class _OsmCredit extends StatelessWidget {
  const _OsmCredit();
  @override
  Widget build(BuildContext context) => const Align(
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
}
