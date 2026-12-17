import 'dart:async';
import 'dart:io' show Platform;
import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../domain/maps/geo.dart';
import '../../../domain/maps/live_eta.dart';
import '../../../domain/maps/map_service.dart';
import '../maps/vehicle_motion.dart';
import 'vaayu_map.dart';

typedef RouteLoader = Future<RouteLine?> Function(double fromLat, double fromLng, double toLat, double toLng);
typedef EtaLoader = Future<LiveEta?> Function(String tripId);

/// Who is looking at the map: the wording of the arrival line differs.
enum TripMapAudience { customer, driver }

/// Widget tests run without a server: routes and arrival times are only fetched there when a test turns this on.
bool liveTripMapLoadsRoutesInTests = false;
final bool _inWidgetTest = Platform.environment.containsKey('FLUTTER_TEST');

/// An order tracked live, the way ride apps show it:
/// - the truck glides between GPS fixes and turns to face the road;
/// - the road he is on shrinks behind him; the next leg shows faintly;
/// - the arrival time is refreshed from the server and counts down in between;
/// - at the pickup, the pickup dot becomes a ring around the truck.
class LiveTripMap extends StatefulWidget {
  final String tripId;
  final GeoPoint pickup;
  final GeoPoint drop;
  final GeoPoint? driver;

  /// Heading from the phone's GPS, used while the truck stands still.
  final double? driverHeading;

  /// The driver's vehicle id or name (bike, auto or truck picture).
  final String? vehicleId;
  final RouteLoader loadRoute;

  /// Extra stops between pickup and drop, in order (`true` = a pickup, `false` = a drop). Shown as pins.
  final List<(GeoPoint, bool)> stops;

  /// Live arrival times. Without it the map shows the order route only (for example on an offer).
  final EtaLoader? loadEta;
  final TripMapAudience audience;
  final double height;

  /// Corner rounding; 0 when the map runs edge to edge.
  final double radius;
  final Duration etaEvery;
  final ValueChanged<LiveEta>? onEta;

  const LiveTripMap({
    super.key,
    required this.tripId,
    required this.pickup,
    required this.drop,
    required this.loadRoute,
    this.stops = const [],
    this.driver,
    this.driverHeading,
    this.vehicleId,
    this.loadEta,
    this.audience = TripMapAudience.customer,
    this.height = 220,
    this.radius = 12,
    this.etaEvery = const Duration(seconds: 10),
    this.onEta,
  });

  @override
  State<LiveTripMap> createState() => _LiveTripMapState();
}

/// What the map last knew about each order. A screen may rebuild its map from scratch
/// (a status change, a reload); the new map starts from this instead of a blank map and
/// does not ask the server again until the refresh interval is up.
class _TripMemory {
  RouteLine? route;
  LiveEta? eta;
  DateTime? etaAskedAt;
  GeoPoint? truck;
  double? heading;
}

final Map<String, _TripMemory> _memory = {};

_TripMemory _rememberTrip(String id) {
  if (_memory.length > 20 && !_memory.containsKey(id)) _memory.remove(_memory.keys.first);
  return _memory.putIfAbsent(id, _TripMemory.new);
}

/// Forget what maps remember (tests).
@visibleForTesting
void resetLiveTripMapMemory() => _memory.clear();

class _LiveTripMapState extends State<LiveTripMap> with TickerProviderStateMixin {
  RouteLine? _tripRoute;
  String? _routeFor;
  LiveEta? _eta;
  Timer? _etaTimer;
  late final VehicleMotion _motion = VehicleMotion(vsync: this)..addListener(_onMotion);

  // Route trimming state: which road we are trimming and how far along it the truck has got.
  List<GeoPoint> _trimRoute = const [];
  int _segment = 0;

  bool get _fetches => !_inWidgetTest || liveTripMapLoadsRoutesInTests;

  _TripMemory get _mem => _rememberTrip(widget.tripId);

  @override
  void initState() {
    super.initState();
    _restore();
    if (widget.driver != null) _moveTruck(widget.driver!, widget.driverHeading);
    _loadRoute();
    _startEta();
  }

  /// Picks up where an earlier map of this order left off.
  void _restore() {
    final m = _mem;
    _tripRoute = m.route;
    _eta = m.eta;
    if (m.truck != null) _motion.update(m.truck!, heading: m.heading);
  }

  void _moveTruck(GeoPoint at, double? heading) {
    _motion.update(at, heading: heading);
    _mem
      ..truck = at
      ..heading = heading ?? _mem.heading;
  }

  @override
  void didUpdateWidget(LiveTripMap old) {
    super.didUpdateWidget(old);
    if (old.tripId != widget.tripId) {
      _restore();
      _loadRoute();
      _startEta();
    }
    if (widget.driver != null && widget.driver != old.driver) _moveTruck(widget.driver!, widget.driverHeading);
  }

  @override
  void dispose() {
    _etaTimer?.cancel();
    _motion.dispose();
    super.dispose();
  }

  void _onMotion() {
    if (mounted) setState(() {});
  }

  Future<void> _loadRoute() async {
    final id = widget.tripId;
    if (_routeFor == id) return;
    _routeFor = id;
    if (!_fetches || _mem.route != null) return;
    final r = await widget.loadRoute(widget.pickup.$1, widget.pickup.$2, widget.drop.$1, widget.drop.$2);
    if (r != null) _rememberTrip(id).route = r;
    if (!mounted || widget.tripId != id) return;
    setState(() => _tripRoute = r);
  }

  void _startEta() {
    _etaTimer?.cancel();
    if (widget.loadEta == null || !_fetches) return;
    // Ask now only if this order's arrival time is stale; a rebuilt map reuses a fresh one.
    final askedAt = _mem.etaAskedAt;
    final age = askedAt == null ? widget.etaEvery : DateTime.now().difference(askedAt);
    if (age >= widget.etaEvery) {
      _pollEta();
      _etaTimer = Timer.periodic(widget.etaEvery, (_) => _pollEta());
    } else {
      _etaTimer = Timer(widget.etaEvery - age, () {
        if (!mounted) return;
        _pollEta();
        _etaTimer = Timer.periodic(widget.etaEvery, (_) => _pollEta());
      });
    }
  }

  Future<void> _pollEta() async {
    final id = widget.tripId;
    _rememberTrip(id).etaAskedAt = DateTime.now();
    LiveEta? eta;
    try {
      eta = await widget.loadEta!(id);
    } catch (_) {
      return; // keep the last answer; the next poll tries again
    }
    if (eta != null) _rememberTrip(id).eta = eta;
    if (!mounted || widget.tripId != id || eta == null) return;
    setState(() => _eta = eta);
    widget.onEta?.call(eta);
  }

  /// The road being driven now, trimmed to what is left ahead of the truck.
  List<GeoPoint> _activeRoad(GeoPoint? truck) {
    final eta = _eta;
    final List<GeoPoint> road;
    if (eta != null && eta.route.length >= 2 && (eta.phase == EtaPhase.toPickup || eta.phase == EtaPhase.toDrop || eta.phase == EtaPhase.returning)) {
      road = eta.route;
    } else if (eta != null && eta.phase == EtaPhase.toPickup) {
      road = const []; // no road to the pickup yet: just the truck and the pins
    } else {
      road = _tripRoute?.points ?? const [];
    }
    final driving = eta != null && (eta.phase == EtaPhase.toPickup || eta.phase == EtaPhase.toDrop || eta.phase == EtaPhase.returning);
    if (truck == null || !driving || road.length < 2) return road;
    if (!identical(road, _trimRoute)) {
      _trimRoute = road;
      _segment = 0;
    }
    final p = progressAlong(road, truck, fromSegment: _segment);
    if (p == null || p.offRouteKm > 0.3) return road; // off the road: show it whole until the next route arrives
    _segment = p.segment;
    return [truck, ...p.remaining.skip(1)];
  }

  @override
  Widget build(BuildContext context) {
    final truck = _motion.position;
    final eta = _eta;
    final road = _activeRoad(truck);
    final upcoming = eta?.phase == EtaPhase.toPickup ? (_tripRoute?.points ?? const <GeoPoint>[]) : const <GeoPoint>[];
    final atPickup = eta?.phase == EtaPhase.atPickup ||
        (eta?.phase == EtaPhase.toPickup && eta!.nearTarget) ||
        (truck != null && distanceKm(truck, widget.pickup) <= 0.08);
    final line = eta == null
        ? ''
        : (widget.audience == TripMapAudience.customer ? customerEtaLine(eta, DateTime.now()) : driverEtaLine(eta, DateTime.now()));
    return VaayuTripMap(
      key: const Key('live_trip_map'),
      pickup: widget.pickup,
      drop: widget.drop,
      stops: widget.stops,
      driver: truck,
      driverHeading: _motion.heading,
      vehicleId: widget.vehicleId,
      route: road,
      upcoming: upcoming,
      driverAtPickup: atPickup && truck != null,
      height: widget.height,
      radius: widget.radius,
      banner: line.isEmpty ? null : _EtaBanner(text: line, arriving: eta!.nearTarget),
    );
  }
}

class _EtaBanner extends StatelessWidget {
  final String text;
  final bool arriving;
  const _EtaBanner({required this.text, required this.arriving});

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    return Align(
      alignment: Alignment.topLeft,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          color: colors.surface.withValues(alpha: 0.94),
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: arriving ? colors.primary : colors.border),
          boxShadow: const [BoxShadow(blurRadius: 6, color: Colors.black45)],
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(arriving ? Icons.where_to_vote : Icons.schedule, size: 16, color: arriving ? colors.primary : colors.secondary),
          const SizedBox(width: 6),
          Flexible(
            child: Text(text,
                key: const Key('live_eta_line'),
                maxLines: 2,
                style: TextStyle(color: colors.textPrimary, fontWeight: FontWeight.w600, fontSize: 13)),
          ),
        ]),
      ),
    );
  }
}
