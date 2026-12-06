/// Pretend-GPS for testing maps and dispatch without moving the phone (test builds only).
///
/// The driver app's location sender and the customer app's "use my location" both read from here first.
/// Nothing is faked on the server: it receives these positions exactly like real GPS, so offers, arrival
/// prompts, ETAs and the live truck on the customer's map behave as they would on the road.
library location_spoofer;

import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';

import '../telemetry/driver_location_sender.dart';
import 'map_service.dart';

class SpoofPlace {
  final String name;
  final double lat;
  final double lng;
  const SpoofPlace(this.name, this.lat, this.lng);
}

/// Places around Hyderabad that are handy for testing.
const spoofPlaces = <SpoofPlace>[
  SpoofPlace('Cyber Towers, HITEC City', 17.4504, 78.3811),
  SpoofPlace('Charminar', 17.3616, 78.4747),
  SpoofPlace('Secunderabad Railway Station', 17.4337, 78.5017),
  SpoofPlace('Gachibowli Stadium', 17.4239, 78.3484),
  SpoofPlace('Banjara Hills Road No. 12', 17.4126, 78.4382),
  SpoofPlace('Kukatpally Y Junction', 17.4849, 78.4138),
  SpoofPlace('LB Nagar Circle', 17.3457, 78.5522),
  SpoofPlace('Shamshabad Airport', 17.2403, 78.4294),
];

enum SpoofMode { off, fixed, driving }

const _earthRadiusM = 6371000.0;
double _rad(double d) => d * math.pi / 180;
double _deg(double r) => r * 180 / math.pi;

/// Metres between two points.
double distanceMeters(double lat1, double lng1, double lat2, double lng2) {
  final dLat = _rad(lat2 - lat1), dLng = _rad(lng2 - lng1);
  final a = math.pow(math.sin(dLat / 2), 2) + math.cos(_rad(lat1)) * math.cos(_rad(lat2)) * math.pow(math.sin(dLng / 2), 2);
  return 2 * _earthRadiusM * math.asin(math.min(1, math.sqrt(a.toDouble())));
}

/// Compass bearing in degrees (0 = north) from the first point to the second.
double bearingDegrees(double lat1, double lng1, double lat2, double lng2) {
  final dLng = _rad(lng2 - lng1);
  final y = math.sin(dLng) * math.cos(_rad(lat2));
  final x = math.cos(_rad(lat1)) * math.sin(_rad(lat2)) - math.sin(_rad(lat1)) * math.cos(_rad(lat2)) * math.cos(dLng);
  return (_deg(math.atan2(y, x)) + 360) % 360;
}

/// Walks along a road line. [at] gives the position and heading after travelling a distance from the start.
class PolylineWalker {
  final List<(double, double)> points;
  final List<double> _cumulative = [0];

  PolylineWalker(this.points) {
    for (var i = 1; i < points.length; i++) {
      _cumulative.add(_cumulative.last + distanceMeters(points[i - 1].$1, points[i - 1].$2, points[i].$1, points[i].$2));
    }
  }

  double get totalMeters => _cumulative.isEmpty ? 0 : _cumulative.last;

  GpsFix at(double meters, {double speedMps = 0}) {
    if (points.isEmpty) return const GpsFix(0, 0);
    if (points.length == 1 || meters <= 0) {
      final heading = points.length > 1 ? bearingDegrees(points[0].$1, points[0].$2, points[1].$1, points[1].$2) : 0.0;
      return GpsFix(points.first.$1, points.first.$2, heading: heading, speed: speedMps, accuracy: 5);
    }
    if (meters >= totalMeters) {
      final a = points[points.length - 2], b = points.last;
      return GpsFix(b.$1, b.$2, heading: bearingDegrees(a.$1, a.$2, b.$1, b.$2), speed: 0, accuracy: 5);
    }
    var i = 1;
    while (i < _cumulative.length - 1 && _cumulative[i] < meters) {
      i++;
    }
    final a = points[i - 1], b = points[i];
    final segment = _cumulative[i] - _cumulative[i - 1];
    final t = segment <= 0 ? 0.0 : (meters - _cumulative[i - 1]) / segment;
    return GpsFix(
      a.$1 + (b.$1 - a.$1) * t,
      a.$2 + (b.$2 - a.$2) * t,
      heading: bearingDegrees(a.$1, a.$2, b.$1, b.$2),
      speed: speedMps,
      accuracy: 5,
    );
  }
}

typedef SpoofRouteProvider = Future<RouteLine?> Function(double fromLat, double fromLng, double toLat, double toLng);

class LocationSpoofer extends ChangeNotifier {
  static final LocationSpoofer instance = LocationSpoofer();

  /// Turned on once at start-up, and only for development and staging (test) builds; never production. When false nothing here has any effect.
  bool enabled = false;

  /// Finds a road route for "drive to". Set at start-up from the app's API client.
  SpoofRouteProvider? routeProvider;

  SpoofMode _mode = SpoofMode.off;
  GpsFix? _current;
  String _label = '';
  double speedKmh = 40;
  bool paused = false;
  PolylineWalker? _walker;
  double _travelled = 0;
  String _destination = '';
  Timer? _ticker;
  final StreamController<GpsFix> _fixes = StreamController<GpsFix>.broadcast();

  SpoofMode get mode => _mode;
  GpsFix? get current => _current;
  String get label => _label;
  String get destination => _destination;

  /// True when positions should come from here instead of the phone's GPS.
  bool get active => enabled && _mode != SpoofMode.off && _current != null;
  Stream<GpsFix> get fixes => _fixes.stream;

  double get metersLeft => _walker == null ? 0 : math.max(0, _walker!.totalMeters - _travelled);
  double get progress => _walker == null || _walker!.totalMeters == 0 ? 0 : math.min(1, _travelled / _walker!.totalMeters);

  /// Stand still at a point.
  void setFixed(double lat, double lng, {String label = 'Custom point'}) {
    if (!enabled) return;
    _walker = null;
    _travelled = 0;
    _destination = '';
    paused = false;
    _mode = SpoofMode.fixed;
    _label = label;
    _current = GpsFix(lat, lng, heading: _current?.heading ?? 0, speed: 0, accuracy: 5);
    _startTicker();
    _emit();
    notifyListeners();
  }

  /// Drive along [line] to a destination at [speedKmh], then stand still there.
  void startDrive(List<(double, double)> line, {required String destination, double? speedKmh}) {
    if (!enabled || line.length < 2) return;
    if (speedKmh != null) this.speedKmh = speedKmh;
    _walker = PolylineWalker(line);
    _travelled = 0;
    paused = false;
    _destination = destination;
    _mode = SpoofMode.driving;
    _label = 'Driving to $destination';
    _current = _walker!.at(0, speedMps: this.speedKmh / 3.6);
    _startTicker();
    _emit();
    notifyListeners();
  }

  /// Plans a road route from where the spoofed position is now and starts driving. Falls back to a straight
  /// line when no routing answer comes back. Returns a short line for the screen.
  Future<String> driveTo(SpoofPlace place) async {
    final from = _current;
    if (!enabled || from == null) return 'Set a starting point first.';
    RouteLine? route;
    try {
      route = await routeProvider?.call(from.lat, from.lng, place.lat, place.lng);
    } catch (_) {}
    final line = route != null && route.points.length >= 2 ? route.points : [(from.lat, from.lng), (place.lat, place.lng)];
    startDrive(line, destination: place.name);
    return route == null || route.estimated ? 'No road route available: driving in a straight line.' : 'Driving ${route.distanceKm.toStringAsFixed(1)} km by road.';
  }

  void setSpeed(double kmh) {
    speedKmh = kmh;
    notifyListeners();
  }

  void pause() {
    if (_mode != SpoofMode.driving) return;
    paused = true;
    _current = _current == null ? null : GpsFix(_current!.lat, _current!.lng, heading: _current!.heading, speed: 0, accuracy: 5);
    notifyListeners();
  }

  void resume() {
    if (_mode != SpoofMode.driving) return;
    paused = false;
    notifyListeners();
  }

  /// Back to the phone's own GPS.
  void stop() {
    _ticker?.cancel();
    _ticker = null;
    _mode = SpoofMode.off;
    _walker = null;
    _travelled = 0;
    _current = null;
    _label = '';
    _destination = '';
    paused = false;
    notifyListeners();
  }

  void _startTicker() {
    _ticker?.cancel();
    _ticker = Timer.periodic(const Duration(seconds: 1), (_) => tick(const Duration(seconds: 1)));
  }

  /// Moves the pretend phone on by [dt]. Called every second; tests call it directly.
  @visibleForTesting
  void tick(Duration dt) {
    if (!active) return;
    if (_mode == SpoofMode.driving && !paused && _walker != null) {
      _travelled += speedKmh / 3.6 * dt.inMilliseconds / 1000;
      if (_travelled >= _walker!.totalMeters) {
        final end = _walker!.at(_walker!.totalMeters);
        _current = end;
        _label = 'Arrived at $_destination';
        _mode = SpoofMode.fixed;
        _walker = null;
      } else {
        _current = _walker!.at(_travelled, speedMps: speedKmh / 3.6);
      }
      notifyListeners();
    }
    _emit();
  }

  void _emit() {
    final fix = _current;
    if (fix != null) _fixes.add(fix);
  }

  @visibleForTesting
  void resetForTest() {
    stop();
    enabled = false;
    routeProvider = null;
    speedKmh = 40;
  }
}

/// The driver's GPS source: pretend positions while spoofing, the phone's real GPS otherwise.
class SpoofableGpsSource implements GpsSource {
  final GpsSource _real;
  final LocationSpoofer _spoofer;
  SpoofableGpsSource({GpsSource? real, LocationSpoofer? spoofer})
      : _real = real ?? DeviceGpsSource(),
        _spoofer = spoofer ?? LocationSpoofer.instance;

  @override
  Future<LocationAccess> ensureAccess() async {
    if (_spoofer.active) return LocationAccess.granted;
    return _real.ensureAccess();
  }

  @override
  Stream<GpsFix> positions() {
    late StreamController<GpsFix> controller;
    StreamSubscription<GpsFix>? realSub;
    StreamSubscription<GpsFix>? fakeSub;

    Future<void> startReal() async {
      if (realSub != null) return;
      if (await _real.ensureAccess() != LocationAccess.granted) return;
      if (controller.isClosed || _spoofer.active) return;
      realSub = _real.positions().listen((fix) {
        if (!_spoofer.active && !controller.isClosed) controller.add(fix);
      }, onError: (_) {});
    }

    void onSpoofChange() {
      if (!_spoofer.active) startReal();
    }

    controller = StreamController<GpsFix>(
      onListen: () {
        fakeSub = _spoofer.fixes.listen((fix) {
          if (_spoofer.active && !controller.isClosed) controller.add(fix);
        });
        _spoofer.addListener(onSpoofChange);
        if (_spoofer.active) {
          controller.add(_spoofer.current!);
        } else {
          startReal();
        }
      },
      onCancel: () async {
        _spoofer.removeListener(onSpoofChange);
        await fakeSub?.cancel();
        await realSub?.cancel();
      },
    );
    return controller.stream;
  }
}
