import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../maps/geo.dart';

/// Today's numbers for the Duty screen, measured on the phone:
///   * login hours    time spent online on duty
///   * working hours  time spent on a delivery (from accepting it to finishing it)
///   * distance       km driven while on duty, added up from GPS fixes
/// Saved on the phone so they survive the app closing; they start again at midnight.
class DutyStatsSnapshot {
  final Duration online;
  final Duration working;
  final double km;
  const DutyStatsSnapshot({this.online = Duration.zero, this.working = Duration.zero, this.km = 0});
}

class DutyStats {
  DutyStats({DateTime Function()? clock, this.persist = true}) : _now = clock ?? DateTime.now;

  final DateTime Function() _now;
  final bool persist;
  static const _key = 'vaayu_duty_stats';

  // The same storage settings as the signed-in session (SecureStorageService). A second, differently
  // set-up copy of the storage on Android loses what it saved when the app restarts.
  static const _storage = FlutterSecureStorage(aOptions: AndroidOptions(encryptedSharedPreferences: true));

  final ValueNotifier<DutyStatsSnapshot> today = ValueNotifier(const DutyStatsSnapshot());

  String _day = '';
  int _onlineSec = 0, _workSec = 0;
  double _km = 0;
  DateTime? _onlineSince, _workSince;
  GeoPoint? _last;
  DateTime? _lastAt;
  Timer? _tick;
  bool _loaded = false;
  DateTime _lastSave = DateTime.fromMillisecondsSinceEpoch(0);

  static String _dayOf(DateTime t) => '${t.year}-${t.month}-${t.day}';

  Future<void> load() async {
    if (_loaded) return;
    _loaded = true;
    _day = _dayOf(_now());
    if (!persist) return;
    try {
      final raw = await _storage.read(key: _key);
      if (raw == null) return;
      final j = jsonDecode(raw) as Map<String, dynamic>;
      if (j['day'] != _day) return; // a new day: start from zero
      _onlineSec = (j['onlineSec'] as num?)?.toInt() ?? 0;
      _workSec = (j['workSec'] as num?)?.toInt() ?? 0;
      _km = (j['km'] as num?)?.toDouble() ?? 0;
      final os = DateTime.tryParse('${j['onlineSince'] ?? ''}');
      final ws = DateTime.tryParse('${j['workSince'] ?? ''}');
      // The app was closed while counting: keep counting from then, as long as it is still today.
      if (os != null && _dayOf(os) == _day) _onlineSince = os;
      if (ws != null && _dayOf(ws) == _day) _workSince = ws;
    } catch (_) {
      // Unreadable: start from zero.
    }
    _publish();
  }

  void _rollDay() {
    final d = _dayOf(_now());
    if (d == _day) return;
    // Midnight passed: close today's running periods at midnight and start fresh.
    final midnight = DateTime(_now().year, _now().month, _now().day);
    final wasOnline = _onlineSince != null, wasWorking = _workSince != null;
    _day = d;
    _onlineSec = 0;
    _workSec = 0;
    _km = 0;
    _onlineSince = wasOnline ? midnight : null;
    _workSince = wasWorking ? midnight : null;
  }

  /// Called whenever the duty status is known (ONLINE or not).
  void setOnline(bool online) {
    _rollDay();
    final now = _now();
    if (online && _onlineSince == null) {
      _onlineSince = now;
      _last = null;
    } else if (!online && _onlineSince != null) {
      _onlineSec += now.difference(_onlineSince!).inSeconds;
      _onlineSince = null;
      _last = null;
    }
    _ensureTick();
    _publish(save: true, force: true);
  }

  /// Called whenever it is known whether a delivery is under way.
  void setWorking(bool working) {
    _rollDay();
    final now = _now();
    if (working && _workSince == null) {
      _workSince = now;
    } else if (!working && _workSince != null) {
      _workSec += now.difference(_workSince!).inSeconds;
      _workSince = null;
    }
    _ensureTick();
    _publish(save: true, force: true);
  }

  /// A GPS fix while on duty. Inaccurate fixes, tiny moves (standing still) and jumps faster than
  /// any vehicle are left out, so the total stays honest.
  void addFix(double lat, double lng, {double? accuracy}) {
    if (_onlineSince == null) return;
    if (accuracy != null && accuracy > 50) return;
    _rollDay();
    final now = _now();
    final here = (lat, lng);
    final prev = _last, prevAt = _lastAt;
    if (prev == null || prevAt == null) {
      _last = here;
      _lastAt = now;
      return;
    }
    final d = distanceKm(prev, here);
    final hours = now.difference(prevAt).inMilliseconds / 3600000.0;
    if (d < 0.015) return; // under 15 m: GPS drift while standing; keep the old point
    if (hours > 0 && d / hours > 130) return; // faster than 130 km/h: a GPS jump, ignored
    _last = here;
    _lastAt = now;
    _km += d;
    _publish(save: true);
  }

  void _ensureTick() {
    final running = _onlineSince != null || _workSince != null;
    if (running && _tick == null) {
      _tick = Timer.periodic(const Duration(seconds: 30), (_) {
        _rollDay();
        _publish(save: true);
      });
    } else if (!running) {
      _tick?.cancel();
      _tick = null;
    }
  }

  DutyStatsSnapshot get current {
    final now = _now();
    final online = _onlineSec + (_onlineSince == null ? 0 : now.difference(_onlineSince!).inSeconds);
    final work = _workSec + (_workSince == null ? 0 : now.difference(_workSince!).inSeconds);
    return DutyStatsSnapshot(online: Duration(seconds: online), working: Duration(seconds: work), km: _km);
  }

  void _publish({bool save = false, bool force = false}) {
    today.value = current;
    if (!save || !persist) return;
    final now = _now();
    if (!force && now.difference(_lastSave).inSeconds < 20) return;
    _lastSave = now;
    unawaited(_storage.write(key: _key, value: jsonEncode({
      'day': _day,
      'onlineSec': _onlineSec,
      'workSec': _workSec,
      'km': _km,
      'onlineSince': _onlineSince?.toIso8601String(),
      'workSince': _workSince?.toIso8601String(),
    })).catchError((_) {}));
  }

  void dispose() {
    _tick?.cancel();
    today.dispose();
  }

  /// "3 h 05 m", "45 m".
  static String hours(Duration d) {
    final h = d.inHours, m = d.inMinutes % 60;
    return h == 0 ? '$m m' : '$h h ${m.toString().padLeft(2, '0')} m';
  }
}
