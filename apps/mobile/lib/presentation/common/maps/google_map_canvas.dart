import 'vehicle_kind.dart';
import 'map_dark_style.dart';
import 'dart:async';
import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter/material.dart' hide Text;
import 'package:google_maps_flutter/google_maps_flutter.dart';
import '../../../core/theme/vaayu_colors.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../domain/maps/geo.dart';
import 'brand_pin.dart';
import 'map_canvas.dart';

// The Google Maps engine behind [MapCanvas]. It is used only when the app is built with
// --dart-define=GOOGLE_MAPS=true and an Android key in android/local.properties (googleMapsAndroidKey).
// Without those the OpenStreetMap engine stays in use, so a build without a key never shows a blank map.

LatLng _ll(GeoPoint p) => LatLng(p.$1, p.$2);

class GoogleMapCanvasController extends MapCanvasController {
  GoogleMapController? _map;
  GeoPoint? _center;
  DateTime _codeMovesUntil = DateTime.fromMillisecondsSinceEpoch(0);

  /// True for a short while after the code (not a finger) moved the camera.
  bool get movedByCode => DateTime.now().isBefore(_codeMovesUntil);
  void _markCodeMove() => _codeMovesUntil = DateTime.now().add(const Duration(milliseconds: 900));

  @override
  bool get isReady => _map != null;

  @override
  GeoPoint? get center => _center;

  @override
  void moveTo(GeoPoint point, {double? zoom}) {
    final m = _map;
    if (m == null) return;
    _markCodeMove();
    m.animateCamera(zoom == null ? CameraUpdate.newLatLng(_ll(point)) : CameraUpdate.newLatLngZoom(_ll(point), zoom));
  }

  @override
  void fitTo(List<GeoPoint> points, {EdgeInsets padding = const EdgeInsets.all(36), double maxZoom = 16}) {
    final m = _map;
    if (m == null || points.isEmpty) return;
    _markCodeMove();
    if (points.length == 1 || points.every((p) => distanceKm(p, points.first) < 0.05)) {
      m.animateCamera(CameraUpdate.newLatLngZoom(_ll(points.first), math.min(maxZoom, 16)));
      return;
    }
    var minLat = points.first.$1, maxLat = minLat, minLng = points.first.$2, maxLng = minLng;
    for (final p in points) {
      minLat = math.min(minLat, p.$1);
      maxLat = math.max(maxLat, p.$1);
      minLng = math.min(minLng, p.$2);
      maxLng = math.max(maxLng, p.$2);
    }
    final pad = [padding.left, padding.right, padding.top, padding.bottom].reduce(math.max);
    m.animateCamera(CameraUpdate.newLatLngBounds(LatLngBounds(southwest: LatLng(minLat, minLng), northeast: LatLng(maxLat, maxLng)), pad));
  }

  @override
  void dispose() {
    _map?.dispose();
    _map = null;
  }
}

class GoogleMapCanvas extends StatefulWidget {
  final MapCanvas canvas;
  const GoogleMapCanvas({super.key, required this.canvas});

  @override
  State<GoogleMapCanvas> createState() => _GoogleMapCanvasState();
}

class _GoogleMapCanvasState extends State<GoogleMapCanvas> {
  GoogleMapCanvasController? _own;
  final Map<String, BitmapDescriptor> _icons = {};
  VaayuColors? _iconColors;

  GoogleMapCanvasController get _controller {
    final given = widget.canvas.controller;
    if (given is GoogleMapCanvasController) return given;
    return _own ??= GoogleMapCanvasController();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final colors = VaayuTheme.colorsOf(context);
    if (!identical(colors, _iconColors)) {
      _iconColors = colors;
      _buildIcons(colors);
    }
  }

  @override
  void dispose() {
    _own?.dispose();
    super.dispose();
  }

  Future<void> _buildIcons(VaayuColors colors) async {
    final made = <String, BitmapDescriptor>{
      'pickup': await _pin(colors, 34),
      'pickupRing': await _pin(colors, 44),
      'drop': await _pin(colors, 34),
      'me': await _badge(const Color(0xFF4C8DFF), 22, null, Colors.white),
    };
    for (final k in VehicleKind.values) {
      made['vehicle_${k.name}'] = await _vehicle(colors, k, 32);
      made['nearby_${k.name}'] = await _vehicle(colors, k, 26);
    }
    if (!mounted) return;
    setState(() => _icons.addAll(made));
  }

  /// A top-down vehicle picture (bike, auto or truck; light or dark artwork) as a marker image.
  static Future<BitmapDescriptor> _vehicle(VaayuColors colors, VehicleKind kind, double width) async {
    final data = await rootBundle.load(kind.asset(BrandPin.isDark(colors)));
    return BitmapDescriptor.bytes(data.buffer.asUint8List(), width: width, height: width / VehicleKind.aspect);
  }

  /// The Vaayu pin (light or dark artwork) as a marker image.
  static Future<BitmapDescriptor> _pin(VaayuColors colors, double width) async {
    final data = await rootBundle.load(BrandPin.asset(colors));
    return BitmapDescriptor.bytes(data.buffer.asUint8List(), width: width, height: width / BrandPin.aspect);
  }

  /// A round badge drawn once and reused as a marker image.
  static Future<BitmapDescriptor> _badge(Color fill, double size, IconData? icon, Color iconColor, {Color? ring, Color? arrow}) async {
    const scale = 3.0;
    final w = (size + (arrow == null ? 0 : 14)) * scale;
    final h = w;
    final rec = ui.PictureRecorder();
    final canvas = Canvas(rec);
    final c = Offset(w / 2, h / 2);
    final r = size * scale / 2;
    if (arrow != null) {
      final path = Path()
        ..moveTo(c.dx, 0)
        ..lineTo(c.dx - 6 * scale, 11 * scale)
        ..lineTo(c.dx + 6 * scale, 11 * scale)
        ..close();
      canvas.drawPath(path, Paint()..color = arrow);
    }
    canvas.drawCircle(c, r, Paint()..color = fill);
    canvas.drawCircle(c, r, Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = (ring == null ? 2 : 3) * scale
      ..color = ring ?? Colors.white);
    if (icon != null) {
      final tp = TextPainter(
        text: TextSpan(text: String.fromCharCode(icon.codePoint), style: TextStyle(fontSize: size * scale * 0.52, fontFamily: icon.fontFamily, package: icon.fontPackage, color: iconColor)),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(canvas, c - Offset(tp.width / 2, tp.height / 2));
    }
    final img = await rec.endRecording().toImage(w.round(), h.round());
    final data = await img.toByteData(format: ui.ImageByteFormat.png);
    return BitmapDescriptor.bytes(Uint8List.view(data!.buffer), width: w / scale, height: h / scale);
  }

  Set<Marker> _markers() {
    final out = <Marker>{};
    for (final p in widget.canvas.pins) {
      final String icon;
      var flat = false;
      switch (p.kind) {
        case MapPinKind.pickup:
          icon = p.highlighted ? 'pickupRing' : 'pickup';
        case MapPinKind.drop:
          icon = 'drop';
        case MapPinKind.me:
          icon = 'me';
        case MapPinKind.vehicle:
          icon = 'vehicle_${p.vehicleKind.name}';
          flat = true;
        case MapPinKind.nearbyVehicle:
          icon = 'nearby_${p.vehicleKind.name}';
          flat = true;
      }
      final bmp = _icons[icon];
      if (bmp == null) continue;
      out.add(Marker(
        markerId: MarkerId(p.id),
        position: _ll(p.at),
        icon: bmp,
        anchor: (p.kind == MapPinKind.drop || p.kind == MapPinKind.pickup) ? const Offset(0.5, 1.0) : const Offset(0.5, 0.5),
        rotation: flat ? p.heading : 0,
        flat: flat,
        zIndexInt: switch (p.kind) { MapPinKind.nearbyVehicle => 0, MapPinKind.pickup || MapPinKind.drop => 1, MapPinKind.me => 2, MapPinKind.vehicle => 3 },
        consumeTapEvents: true,
      ));
    }
    return out;
  }

  Set<Polyline> _lines(VaayuColors colors) {
    final out = <Polyline>{};
    for (final l in widget.canvas.lines.where((l) => l.points.length >= 2)) {
      final upcoming = l.style == MapLineStyle.upcoming;
      final edge = BrandPin.routeEdge(colors);
      if (!upcoming && edge != null) {
        // Light mode: a very thin orange edge under the navy route.
        out.add(Polyline(
          polylineId: PolylineId('${l.id}-edge'),
          points: l.points.map(_ll).toList(),
          width: 6,
          color: edge,
          zIndex: 0,
        ));
      }
      out.add(Polyline(
        polylineId: PolylineId(l.id),
        points: l.points.map(_ll).toList(),
        width: upcoming ? 4 : 5,
        color: upcoming ? colors.textSecondary.withValues(alpha: 0.55) : BrandPin.routeColor(colors),
        patterns: upcoming ? [PatternItem.dash(10), PatternItem.gap(8)] : const [],
        zIndex: upcoming ? 0 : 1,
      ));
    }
    return out;
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.canvas;
    final colors = VaayuTheme.colorsOf(context);
    final ctl = _controller;
    return GoogleMap(
      style: Theme.of(context).brightness == Brightness.dark ? kDarkMapStyle : null,
      key: c.testKey == null ? null : Key(c.testKey!),
      initialCameraPosition: CameraPosition(target: _ll(c.initialCenter), zoom: c.initialZoom),
      markers: _markers(),
      polylines: _lines(colors),
      zoomControlsEnabled: false,
      myLocationButtonEnabled: false,
      mapToolbarEnabled: false,
      compassEnabled: false,
      rotateGesturesEnabled: false,
      tiltGesturesEnabled: false,
      scrollGesturesEnabled: c.interactive,
      zoomGesturesEnabled: c.interactive,
      onMapCreated: (m) {
        ctl._map = m;
        ctl._center = c.initialCenter;
        c.onReady?.call();
      },
      onCameraMove: (pos) {
        ctl._center = (pos.target.latitude, pos.target.longitude);
        c.onCameraMove?.call(ctl._center!, !ctl.movedByCode);
      },
    );
  }
}
