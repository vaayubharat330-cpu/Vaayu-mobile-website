/// Sends the driver's real GPS position to the server while they are on duty.
/// The server only offers orders to drivers whose position arrived in the last few seconds,
/// so this runs every few seconds while the driver is online and stops when they go offline.
library driver_location_sender;

import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';
import 'telemetry_publisher.dart';

class GpsFix {
  final double lat;
  final double lng;
  final double? heading;
  final double? speed;
  final double? accuracy;
  const GpsFix(this.lat, this.lng, {this.heading, this.speed, this.accuracy});
}

enum LocationAccess { granted, denied, deniedForever, serviceOff }

/// Where positions come from. The real one uses the phone's GPS; tests pass a fake.
abstract class GpsSource {
  Future<LocationAccess> ensureAccess();
  Stream<GpsFix> positions();
}

/// On Android the position stream runs as a foreground service with a visible notification, so
/// location keeps flowing while the driver has Google Maps in front. Without it Android stops the
/// updates a short while after the app leaves the screen and the customer's truck freezes.
LocationSettings dutyLocationSettings(TargetPlatform platform) {
  if (platform == TargetPlatform.android) {
    return AndroidSettings(
      accuracy: LocationAccuracy.high,
      distanceFilter: 0,
      foregroundNotificationConfig: const ForegroundNotificationConfig(
        notificationTitle: 'Vaayu Partner is on duty',
        notificationText: 'Sharing your location so you get trips and customers can track you.',
        enableWakeLock: true,
        setOngoing: true,
      ),
    );
  }
  return const LocationSettings(accuracy: LocationAccuracy.high, distanceFilter: 0);
}

class DeviceGpsSource implements GpsSource {
  @override
  Future<LocationAccess> ensureAccess() async {
    if (!await Geolocator.isLocationServiceEnabled()) return LocationAccess.serviceOff;
    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) permission = await Geolocator.requestPermission();
    if (permission == LocationPermission.deniedForever) return LocationAccess.deniedForever;
    if (permission == LocationPermission.denied || permission == LocationPermission.unableToDetermine) return LocationAccess.denied;
    return LocationAccess.granted;
  }

  @override
  Stream<GpsFix> positions() => Geolocator.getPositionStream(locationSettings: dutyLocationSettings(defaultTargetPlatform))
      .map((p) => GpsFix(p.latitude, p.longitude, heading: p.heading, speed: p.speed, accuracy: p.accuracy));
}

class DriverLocationSender {
  final TelemetryPublisher _publisher;
  final GpsSource _gps;
  /// When set, the phone reports at this fixed pace (tests). Normally null: the pace follows how
  /// close the driver is to the next stop (see [paceFor]).
  final Duration? interval;

  /// Where the driver is heading next (pickup, an in-between stop or the drop); null when no trip.
  (double, double)? Function()? _nextTarget;
  int _tier = 2; // 0 near, 1 middle, 2 far
  DateTime? _lastSent;
  String? _lastTripId;

  static const nearEnter = 750.0, nearLeave = 850.0, farEnter = 2500.0, farLeave = 2300.0;
  static const paces = [Duration(seconds: 5), Duration(seconds: 10), Duration(seconds: 15)];

  /// Reporting pace for a distance (metres) to the next stop: under 750 m every 5 s, up to 2.5 km
  /// every 10 s, beyond that every 15 s. A small margin stops the pace flickering at the edges.
  Duration paceFor(double? metres) {
    if (metres == null) {
      _tier = 2;
    } else {
      if (_tier == 0) {
        if (metres > nearLeave) _tier = metres > farEnter ? 2 : 1;
      } else if (_tier == 1) {
        if (metres < nearEnter) {
          _tier = 0;
        } else if (metres > farEnter) {
          _tier = 2;
        }
      } else {
        if (metres < nearEnter) {
          _tier = 0;
        } else if (metres < farLeave) {
          _tier = 1;
        }
      }
    }
    return paces[_tier];
  }

  static double metresBetween(double lat1, double lng1, double lat2, double lng2) =>
      Geolocator.distanceBetween(lat1, lng1, lat2, lng2);

  /// Plain-language state for the duty screen.
  final ValueNotifier<String> status = ValueNotifier('Location is not being shared');
  final ValueNotifier<int> sentCount = ValueNotifier(0);

  /// Every new GPS fix, for screens that draw the driver moving (the trip map).
  final ValueNotifier<GpsFix?> fixes = ValueNotifier(null);

  StreamSubscription<GpsFix>? _subscription;
  Timer? _timer;
  GpsFix? _latest;
  String? _driverId;
  String? Function()? _currentTripId;

  DriverLocationSender({required TelemetryPublisher publisher, GpsSource? gps, this.interval})
      : _publisher = publisher,
        _gps = gps ?? DeviceGpsSource();

  bool get isRunning => _timer != null;

  /// The last GPS fix, if any (used to attach a location to an SOS).
  GpsFix? get latest => _latest;

  Future<void> start(String driverId, {String? Function()? currentTripId, (double, double)? Function()? nextTarget}) async {
    _driverId = driverId;
    _currentTripId = currentTripId;
    _nextTarget = nextTarget ?? _nextTarget;
    if (isRunning) return;
    final access = await _gps.ensureAccess();
    switch (access) {
      case LocationAccess.serviceOff:
        status.value = 'Turn on location (GPS) to receive orders';
        return;
      case LocationAccess.deniedForever:
        status.value = 'Location is blocked. Allow location for Vaayu Partner in phone settings to receive orders';
        return;
      case LocationAccess.denied:
        status.value = 'Allow location access to receive orders';
        return;
      case LocationAccess.granted:
        break;
    }
    status.value = 'Finding your location...';
    _subscription = _gps.positions().listen((fix) {
      _latest = fix;
      fixes.value = fix;
      if (_lastSent == null) _send(); // first fix goes out straight away
    }, onError: (_) => status.value = 'Location is unavailable right now');
    _timer = Timer.periodic(interval ?? const Duration(seconds: 1), (_) => _tick());
  }

  void _tick() {
    final fix = _latest;
    if (fix == null) return;
    if (interval != null) {
      _send();
      return;
    }
    final tripId = _currentTripId?.call();
    final tripChanged = tripId != _lastTripId;
    final last = _lastSent;
    final target = _nextTarget?.call();
    final metres = target == null ? null : metresBetween(fix.lat, fix.lng, target.$1, target.$2);
    final due = last == null || DateTime.now().difference(last) >= paceFor(metres);
    if (tripChanged || due) _send();
  }

  /// Report now (for events such as accepted, arrived, picked up).
  Future<void> sendNow() => _send();

  Future<void> _send() async {
    final fix = _latest;
    final driverId = _driverId;
    if (fix == null || driverId == null) return;
    _lastSent = DateTime.now();
    _lastTripId = _currentTripId?.call();
    final sent = await _publisher.publishLocation(
      driverId: driverId,
      lat: fix.lat,
      lng: fix.lng,
      heading: fix.heading,
      speed: fix.speed,
      accuracy: fix.accuracy,
      currentTripId: _currentTripId?.call(),
    );
    if (sent) {
      sentCount.value += 1;
      status.value = 'Sharing your location';
    }
  }

  Future<void> stop() async {
    _timer?.cancel();
    _timer = null;
    await _subscription?.cancel();
    _subscription = null;
    _latest = null;
    _lastSent = null;
    fixes.value = null;
    status.value = 'Location is not being shared';
  }
}
