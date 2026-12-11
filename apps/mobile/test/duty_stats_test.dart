import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/domain/driver/duty_stats.dart';

/// Today's login hours, working hours and distance on the Duty screen, measured on the phone.
void main() {
  late DateTime now;
  DutyStats make() => DutyStats(clock: () => now, persist: false);

  test('login and working hours add up across online periods and deliveries', () async {
    now = DateTime(2026, 12, 12, 9, 0);
    final s = make();
    await s.load();
    s.setOnline(true);
    now = now.add(const Duration(minutes: 30));
    s.setWorking(true); // accepted an order
    now = now.add(const Duration(minutes: 45));
    s.setWorking(false); // delivered
    now = now.add(const Duration(minutes: 15));
    s.setOnline(false); // went offline after 1 h 30 m
    now = now.add(const Duration(hours: 2)); // offline time does not count
    s.setOnline(true);
    now = now.add(const Duration(minutes: 20));
    final t = s.current;
    expect(t.online, const Duration(hours: 1, minutes: 50));
    expect(t.working, const Duration(minutes: 45));
    expect(DutyStats.hours(t.online), '1 h 50 m');
    expect(DutyStats.hours(const Duration(minutes: 7)), '7 m');
    s.dispose();
  });

  test('distance counts real moves while online and skips drift, bad fixes and jumps', () async {
    now = DateTime(2026, 12, 12, 10, 0);
    final s = make();
    await s.load();
    s.addFix(17.44, 78.38); // offline: ignored
    s.setOnline(true);
    s.addFix(17.4400, 78.3800);
    now = now.add(const Duration(minutes: 2));
    s.addFix(17.4490, 78.3800); // about 1 km north
    now = now.add(const Duration(seconds: 10));
    s.addFix(17.44905, 78.3800); // 5 m: drift, not counted
    now = now.add(const Duration(seconds: 10));
    s.addFix(17.60, 78.38, accuracy: 20); // 17 km in 20 s: a jump, not counted
    now = now.add(const Duration(minutes: 1));
    s.addFix(17.4500, 78.3800, accuracy: 200); // inaccurate: not counted
    expect(s.current.km, closeTo(1.0, 0.05));
    s.dispose();
  });

  test('a new day starts from zero', () async {
    now = DateTime(2026, 12, 12, 23, 30);
    final s = make();
    await s.load();
    s.setOnline(true);
    now = DateTime(2026, 12, 13, 0, 30);
    s.setOnline(false);
    expect(s.current.online, const Duration(minutes: 30));
    s.dispose();
  });
}
