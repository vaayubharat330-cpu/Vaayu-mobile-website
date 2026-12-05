import 'dart:math' as math;

/// A point on the map as (latitude, longitude). Plain Dart, so it does not depend on any map SDK:
/// the same values feed the OpenStreetMap view today and a Google Maps view later.
typedef GeoPoint = (double, double);

const double _earthKm = 6371.0;
double _rad(double d) => d * math.pi / 180;
double _deg(double r) => r * 180 / math.pi;

/// Great-circle distance between two points, in kilometres.
double distanceKm(GeoPoint a, GeoPoint b) {
  final dLat = _rad(b.$1 - a.$1);
  final dLng = _rad(b.$2 - a.$2);
  final h = math.sin(dLat / 2) * math.sin(dLat / 2) +
      math.cos(_rad(a.$1)) * math.cos(_rad(b.$1)) * math.sin(dLng / 2) * math.sin(dLng / 2);
  return 2 * _earthKm * math.asin(math.min(1, math.sqrt(h)));
}

/// Compass direction from a to b, 0 = north, 90 = east.
double bearingDeg(GeoPoint a, GeoPoint b) {
  final y = math.sin(_rad(b.$2 - a.$2)) * math.cos(_rad(b.$1));
  final x = math.cos(_rad(a.$1)) * math.sin(_rad(b.$1)) - math.sin(_rad(a.$1)) * math.cos(_rad(b.$1)) * math.cos(_rad(b.$2 - a.$2));
  return (_deg(math.atan2(y, x)) + 360) % 360;
}

/// The point a fraction t of the way from a to b (straight line; fine over the few metres between GPS pings).
GeoPoint lerpPoint(GeoPoint a, GeoPoint b, double t) => (a.$1 + (b.$1 - a.$1) * t, a.$2 + (b.$2 - a.$2) * t);

/// Turn from one heading to another the short way round (350° to 10° passes through 0°, not 180°).
double lerpAngle(double from, double to, double t) {
  final diff = ((to - from + 540) % 360) - 180;
  return (from + diff * t + 360) % 360;
}

/// Where a vehicle is along a route.
class RouteProgress {
  /// The route still ahead, starting at the vehicle's spot on the road.
  final List<GeoPoint> remaining;

  /// The vehicle's position moved onto the nearest point of the road.
  final GeoPoint snapped;

  /// How far the vehicle is from the road, in km. Large values mean it has left the route.
  final double offRouteKm;

  /// Index of the route segment the vehicle is on.
  final int segment;

  const RouteProgress({required this.remaining, required this.snapped, required this.offRouteKm, required this.segment});

  /// Road distance still to go, in km.
  double get remainingKm {
    var total = 0.0;
    for (var i = 1; i < remaining.length; i++) {
      total += distanceKm(remaining[i - 1], remaining[i]);
    }
    return total;
  }
}

/// Snaps a position onto a route and cuts off the part already driven, the way ride apps shrink the line
/// behind the car. [fromSegment] lets a caller search only ahead of the last known segment, so the
/// line never jumps back when the road doubles back on itself.
RouteProgress? progressAlong(List<GeoPoint> route, GeoPoint at, {int fromSegment = 0}) {
  if (route.length < 2) return null;
  final start = fromSegment.clamp(0, route.length - 2);
  // Work in a flat local frame around the position: metres-level accuracy over a city.
  final kx = math.cos(_rad(at.$1));
  var best = double.infinity;
  var bestSeg = start;
  var bestT = 0.0;
  for (var i = start; i < route.length - 1; i++) {
    final a = route[i], b = route[i + 1];
    final ax = a.$2 * kx, ay = a.$1, bx = b.$2 * kx, by = b.$1, px = at.$2 * kx, py = at.$1;
    final dx = bx - ax, dy = by - ay;
    final len2 = dx * dx + dy * dy;
    final t = len2 == 0 ? 0.0 : (((px - ax) * dx + (py - ay) * dy) / len2).clamp(0.0, 1.0);
    final cx = ax + dx * t, cy = ay + dy * t;
    final d2 = (px - cx) * (px - cx) + (py - cy) * (py - cy);
    if (d2 < best) {
      best = d2;
      bestSeg = i;
      bestT = t;
    }
  }
  final snapped = lerpPoint(route[bestSeg], route[bestSeg + 1], bestT);
  return RouteProgress(
    remaining: [snapped, ...route.sublist(bestSeg + 1)],
    snapped: snapped,
    offRouteKm: distanceKm(snapped, at),
    segment: bestSeg,
  );
}

/// What the driver's phone can tell him from its own GPS: he has reached the place his next step happens at.
/// Works without the server, so the prompt shows the moment he arrives. Null when there is nothing to say.
String? arrivalPrompt({required String status, required bool returning, required GeoPoint? driver, required GeoPoint pickup, required GeoPoint drop, double withinKm = 0.15}) {
  if (driver == null) return null;
  final s = status.toUpperCase();
  final nearPickup = distanceKm(driver, pickup) <= withinKm;
  final nearDrop = distanceKm(driver, drop) <= withinKm;
  if (returning || s == 'RETURNING_TO_SENDER') {
    return nearPickup ? "You're back at the pickup. Ask the sender for their code." : null;
  }
  if (s == 'DRIVER_ACCEPTED' && nearPickup) return "You're already at the pickup. Tap Start trip to pickup, then Arrived.";
  if (s == 'DRIVER_ARRIVING' && nearPickup) return "You're at the pickup. Tap Arrived at pickup point.";
  if ((s == 'IN_TRANSIT' || s == 'PICKED_UP' || s == 'PICKUP_CONFIRMED') && nearDrop) return "You're at the drop. Tap Arrived at destination.";
  return null;
}
