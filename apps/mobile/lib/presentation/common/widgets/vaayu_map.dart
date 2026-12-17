import '../maps/vehicle_kind.dart';
import 'package:flutter/material.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../domain/maps/geo.dart';
import '../../../domain/maps/live_eta.dart';
import '../maps/map_canvas.dart';

/// A map of one order: pickup, drop, the driver (pointing where he heads), the road being driven and,
/// faintly, the leg after it. The view fits everything in and keeps the driver in view as he moves,
/// until the person moves the map themselves; then a "re-centre" button brings the fitted view back.
class VaayuTripMap extends StatefulWidget {
  final GeoPoint? pickup;
  final GeoPoint? drop;

  /// Extra stops between pickup and drop, in order. `true` marks a pickup, `false` a drop.
  final List<(GeoPoint, bool)> stops;
  final GeoPoint? driver;
  final double driverHeading;

  /// Vehicle id or name of the driver's vehicle, to pick the bike, auto or truck picture.
  final String? vehicleId;

  /// The road being driven now (already trimmed to what is left, if the caller tracks progress).
  final List<GeoPoint> route;

  /// A later leg, drawn faintly.
  final List<GeoPoint> upcoming;

  /// True when the driver is at the pickup: the pickup is drawn as a ring around the truck.
  final bool driverAtPickup;
  final double height;

  /// Pinned over the top of the map (for example the arrival time).
  final Widget? banner;

  /// Free vehicles around (booking screen).
  final List<NearbyVehicle> nearby;

  /// The phone's own position, as a blue dot.
  final GeoPoint? me;

  /// Corner rounding; 0 for a map that fills the screen.
  final double radius;

  /// Space covered by things drawn over the map (a top bar, a bottom sheet): the view is fitted
  /// inside what is left, and the re-centre button sits above the bottom part.
  final EdgeInsets overlay;

  /// With nothing booked, keep the person's own position in the middle of the visible map
  /// instead of fitting the nearby vehicles in too.
  final bool centerOnMe;

  const VaayuTripMap({
    super.key,
    this.pickup,
    this.drop,
    this.stops = const [],
    this.driver,
    this.driverHeading = 0,
    this.vehicleId,
    this.route = const [],
    this.upcoming = const [],
    this.driverAtPickup = false,
    this.height = 200,
    this.banner,
    this.nearby = const [],
    this.me,
    this.radius = 12,
    this.overlay = EdgeInsets.zero,
    this.centerOnMe = false,
  });

  @override
  State<VaayuTripMap> createState() => _VaayuTripMapState();
}

class _VaayuTripMapState extends State<VaayuTripMap> {
  final MapCanvasController _camera = MapCanvasController.create();
  bool _userMoved = false;
  DateTime _lastFollow = DateTime.fromMillisecondsSinceEpoch(0);

  /// What should be in view: the driver and where he is going, or the whole order before he is on it.
  List<GeoPoint> get _fitPoints {
    final route = widget.route;
    if (widget.driver != null && route.length >= 2) return [widget.driver!, ...route];
    final order = [
      if (widget.pickup != null) widget.pickup!,
      for (final s in widget.stops) s.$1,
      if (widget.drop != null) widget.drop!,
      if (widget.driver != null) widget.driver!,
      ...route,
      ...widget.upcoming,
    ];
    if (order.isNotEmpty) return order;
    // Nothing booked yet: the customer (alone when centring on them) and the closest free vehicles.
    if (widget.me != null && widget.centerOnMe) return [widget.me!];
    if (widget.me != null) return [widget.me!, ...widget.nearby.take(3).map((v) => v.at)];
    return widget.nearby.take(3).map((v) => v.at).toList();
  }

  void _fit() {
    if (_userMoved) return;
    final o = widget.overlay;
    _camera.fitTo(_fitPoints, padding: EdgeInsets.fromLTRB(40 + o.left, 64 + o.top, 40 + o.right, 40 + o.bottom));
  }

  @override
  void didUpdateWidget(VaayuTripMap old) {
    super.didUpdateWidget(old);
    final shapeChanged = old.pickup != widget.pickup ||
        old.drop != widget.drop ||
        old.me != widget.me ||
        old.overlay != widget.overlay ||
        (old.nearby.isEmpty != widget.nearby.isEmpty && widget.pickup == null && widget.drop == null) ||
        (old.driver == null) != (widget.driver == null) ||
        old.route.isEmpty != widget.route.isEmpty ||
        (old.route.isNotEmpty && widget.route.isNotEmpty && old.route.last != widget.route.last);
    if (shapeChanged) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _fit());
      return;
    }
    // Follow the moving driver, but at most every few seconds: re-fitting on every animation frame
    // would make the map swim.
    if (widget.driver != null && old.driver != widget.driver && DateTime.now().difference(_lastFollow).inSeconds >= 4) {
      _lastFollow = DateTime.now();
      WidgetsBinding.instance.addPostFrameCallback((_) => _fit());
    }
  }

  @override
  void dispose() {
    _camera.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final pts = _fitPoints;
    return ClipRRect(
      borderRadius: BorderRadius.circular(widget.radius),
      child: SizedBox(
        height: widget.height,
        child: Stack(children: [
          MapCanvas(
            testKey: 'vaayu_trip_map',
            controller: _camera,
            initialCenter: pts.isNotEmpty ? pts.first : MapCanvas.hyderabad,
            onReady: _fit,
            onCameraMove: (_, byUser) {
              if (byUser && !_userMoved) setState(() => _userMoved = true);
            },
            lines: [
              if (widget.upcoming.length >= 2) MapLine(id: 'upcoming', points: widget.upcoming, style: MapLineStyle.upcoming),
              if (widget.route.length >= 2) MapLine(id: 'route', points: widget.route),
            ],
            pins: [
              for (var i = 0; i < widget.nearby.length; i++)
                MapPin(id: 'nearby_$i', at: widget.nearby[i].at, kind: MapPinKind.nearbyVehicle, heading: widget.nearby[i].heading, vehicleKind: VehicleKind.fromId(widget.nearby[i].vehicleId), testKey: 'map_pin_nearby'),
              if (widget.me != null) MapPin(id: 'me', at: widget.me!, kind: MapPinKind.me, testKey: 'map_pin_me'),
              if (widget.pickup != null)
                MapPin(id: 'pickup', at: widget.pickup!, kind: MapPinKind.pickup, testKey: 'map_pin_pickup', highlighted: widget.driverAtPickup),
              for (var i = 0; i < widget.stops.length; i++)
                MapPin(id: 'stop_$i', at: widget.stops[i].$1, kind: widget.stops[i].$2 ? MapPinKind.pickup : MapPinKind.drop, testKey: 'map_pin_stop_$i'),
              if (widget.drop != null) MapPin(id: 'drop', at: widget.drop!, kind: MapPinKind.drop, testKey: 'map_pin_drop'),
              if (widget.driver != null)
                MapPin(id: 'driver', at: widget.driver!, kind: MapPinKind.vehicle, heading: widget.driverHeading, vehicleKind: VehicleKind.fromId(widget.vehicleId), testKey: 'map_pin_driver'),
            ],
          ),
          if (widget.banner != null) Positioned(left: 8, right: 8, top: 8, child: widget.banner!),
          if (_userMoved)
            Positioned(
              right: 8 + widget.overlay.right,
              bottom: 22 + widget.overlay.bottom,
              child: Material(
                color: colors.surface,
                shape: const CircleBorder(),
                elevation: 3,
                child: IconButton(
                  key: const Key('map_recenter'),
                  tooltip: 'Re-centre the map',
                  icon: Icon(Icons.my_location, color: colors.secondary),
                  onPressed: () {
                    setState(() => _userMoved = false);
                    _fit();
                  },
                ),
              ),
            ),
        ]),
      ),
    );
  }
}
