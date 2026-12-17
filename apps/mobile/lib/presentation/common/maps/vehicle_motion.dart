import 'package:flutter/animation.dart';
import 'package:flutter/foundation.dart';
import '../../../domain/maps/geo.dart';

/// Glides a vehicle between GPS fixes instead of letting it jump, and turns it to face the road.
///
/// GPS positions arrive every few seconds. Each new fix starts a smooth move from where the truck is drawn
/// now to the new spot, lasting about as long as the gap between fixes, so the truck keeps rolling. The
/// heading follows the direction of travel; standing still keeps the last heading. Engine-neutral: it only
/// produces a position and a heading, which any map engine can draw.
class VehicleMotion extends ChangeNotifier {
  final AnimationController _anim;
  GeoPoint? _from;
  GeoPoint? _to;
  double _headingFrom = 0;
  double _headingTo = 0;
  DateTime? _lastFixAt;
  bool _disposed = false;

  /// Moves shorter than this are GPS jitter, not driving: the truck does not turn for them.
  static const double turnThresholdKm = 0.004;

  /// Jumps longer than this (app resumed, GPS lost) are drawn at once rather than as a fast slide across town.
  static const double teleportKm = 1.5;

  VehicleMotion({required TickerProvider vsync})
      : _anim = AnimationController(vsync: vsync, duration: const Duration(seconds: 2)) {
    _anim.addListener(_tick);
  }

  GeoPoint? get position {
    final from = _from, to = _to;
    if (to == null) return null;
    if (from == null) return to;
    return lerpPoint(from, to, Curves.linear.transform(_anim.value));
  }

  double get heading => lerpAngle(_headingFrom, _headingTo, Curves.easeOut.transform(_anim.value));

  /// A new GPS fix. [heading] from the phone is used when the vehicle has not moved enough to tell.
  void update(GeoPoint fix, {double? heading, DateTime? at}) {
    if (_disposed) return;
    final now = at ?? DateTime.now();
    final current = position;
    if (current == null) {
      _from = null;
      _to = fix;
      _headingFrom = _headingTo = heading ?? 0;
      _lastFixAt = now;
      notifyListeners();
      return;
    }
    if (fix == _to) return;
    final moved = distanceKm(current, fix);
    final currentHeading = this.heading;
    _headingFrom = currentHeading;
    _headingTo = moved >= turnThresholdKm ? bearingDeg(current, fix) : (heading ?? currentHeading);
    if (moved > teleportKm) {
      _from = null;
      _to = fix;
      _headingFrom = _headingTo;
      _anim.stop();
      _lastFixAt = now;
      notifyListeners();
      return;
    }
    // Roll for about as long as the gap since the last fix (1 to 16 s, fixes can be 5 to 15 s apart), so the truck rarely stops between fixes.
    final gapMs = _lastFixAt == null ? 2000 : now.difference(_lastFixAt!).inMilliseconds;
    _lastFixAt = now;
    _from = current;
    _to = fix;
    _anim.duration = Duration(milliseconds: gapMs.clamp(1000, 16000));
    _anim.forward(from: 0);
  }

  void _tick() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _anim.dispose();
    super.dispose();
  }
}
