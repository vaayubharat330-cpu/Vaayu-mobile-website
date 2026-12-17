import 'vehicle_kind.dart';
import 'package:flutter/widgets.dart';
import '../../../domain/maps/geo.dart';
import 'google_map_canvas.dart';
import 'osm_map_canvas.dart';

/// Set by building with --dart-define=GOOGLE_MAPS=true (and an Android key, see google_map_canvas.dart).
const bool useGoogleMaps = bool.fromEnvironment('GOOGLE_MAPS');

/// The one map surface every Vaayu screen draws on.
///
/// Screens describe WHAT to show (pins, lines, where to look) with the plain types below; only the engine
/// file draws it. Today that is OpenStreetMap through flutter_map ([OsmMapCanvas]). Moving to the Google Maps
/// SDK means writing a `google_map_canvas.dart` with the same two classes and changing the two lines marked
/// ENGINE below: the trip tracking, moving trucks, route trimming, arrival times, nearby vehicles and the
/// pin picker all keep working unchanged.

/// What a pin stands for. Each engine decides how it looks; the meaning stays the same.
enum MapPinKind {
  /// Where the parcel is collected.
  pickup,

  /// Where it is delivered.
  drop,

  /// The driver on this order. Points the way he is heading.
  vehicle,

  /// A free vehicle near the customer.
  nearbyVehicle,

  /// The phone's own position.
  me,
}

class MapPin {
  final String id;
  final GeoPoint at;
  final MapPinKind kind;

  /// Compass heading in degrees, for vehicles.
  final double heading;

  /// Widget-test handle (for example `map_pin_driver`).
  final String? testKey;

  /// Drawn emphasised, e.g. the pickup when the driver is right there.
  final bool highlighted;

  /// Which vehicle picture to draw for vehicle pins.
  final VehicleKind vehicleKind;
  const MapPin({required this.id, required this.at, required this.kind, this.heading = 0, this.testKey, this.highlighted = false, this.vehicleKind = VehicleKind.truck});
}

enum MapLineStyle {
  /// The road being driven now.
  active,

  /// A later leg, shown faintly (pickup to drop while the driver is still coming to the pickup).
  upcoming,
}

class MapLine {
  final String id;
  final List<GeoPoint> points;
  final MapLineStyle style;
  const MapLine({required this.id, required this.points, this.style = MapLineStyle.active});
}

/// Moves the camera. Engine-neutral; create one with [MapCanvasController.create].
abstract class MapCanvasController {
  /// ENGINE: the controller for the map engine in use.
  static MapCanvasController create() => useGoogleMaps ? GoogleMapCanvasController() : OsmMapCanvasController();

  bool get isReady;
  GeoPoint? get center;
  void moveTo(GeoPoint point, {double? zoom});

  /// Shows all the points, with some room around them.
  void fitTo(List<GeoPoint> points, {EdgeInsets padding = const EdgeInsets.all(36), double maxZoom = 16});
  void dispose() {}
}

class MapCanvas extends StatelessWidget {
  final List<MapPin> pins;
  final List<MapLine> lines;
  final GeoPoint initialCenter;
  final double initialZoom;
  final MapCanvasController? controller;
  final bool interactive;

  /// Called once the map can be moved.
  final VoidCallback? onReady;

  /// Called whenever the view moves, with the new centre and whether the person moved it (not code).
  final void Function(GeoPoint center, bool byUser)? onCameraMove;

  /// Widget-test handle for the map itself.
  final String? testKey;

  const MapCanvas({
    super.key,
    this.pins = const [],
    this.lines = const [],
    this.initialCenter = hyderabad,
    this.initialZoom = 13,
    this.controller,
    this.interactive = true,
    this.onReady,
    this.onCameraMove,
    this.testKey,
  });

  static const GeoPoint hyderabad = (17.385, 78.4867);

  /// ENGINE: the widget for the map engine in use.
  @override
  Widget build(BuildContext context) => useGoogleMaps ? GoogleMapCanvas(canvas: this) : OsmMapCanvas(canvas: this);
}
