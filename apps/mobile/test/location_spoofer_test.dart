import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/domain/maps/location_spoofer.dart';
import 'package:vaayu_mobile/domain/maps/map_service.dart';
import 'package:vaayu_mobile/domain/telemetry/driver_location_sender.dart';
import 'package:vaayu_mobile/presentation/screens/common/location_spoof_screen.dart';

class _FakeReal implements GpsSource {
  final controller = StreamController<GpsFix>.broadcast();
  @override
  Future<LocationAccess> ensureAccess() async => LocationAccess.granted;
  @override
  Stream<GpsFix> positions() => controller.stream;
}

void main() {
  late LocationSpoofer spoofer;
  setUp(() {
    spoofer = LocationSpoofer();
    spoofer.enabled = true;
  });
  tearDown(() => spoofer.resetForTest());

  test('walker: distance, position along the line and heading', () {
    // About 1.11 km due north.
    final walker = PolylineWalker([(17.0, 78.0), (17.01, 78.0)]);
    expect(walker.totalMeters, closeTo(1112, 5));
    final half = walker.at(walker.totalMeters / 2);
    expect(half.lat, closeTo(17.005, 0.0002));
    expect(half.heading, closeTo(0, 1));
    final end = walker.at(5000);
    expect(end.lat, closeTo(17.01, 1e-6));
    // Due east.
    expect(bearingDegrees(17, 78, 17, 78.01), closeTo(90, 1));
  });

  test('a disabled spoofer (release builds) ignores everything', () {
    spoofer.enabled = false;
    spoofer.setFixed(17.4, 78.4);
    expect(spoofer.active, isFalse);
    expect(spoofer.current, isNull);
  });

  test('jump to a point, then drive a route and arrive', () {
    spoofer.setFixed(17.0, 78.0, label: 'Start');
    expect(spoofer.active, isTrue);
    spoofer.startDrive([(17.0, 78.0), (17.01, 78.0)], destination: 'Drop', speedKmh: 36); // 10 m/s
    expect(spoofer.mode, SpoofMode.driving);
    spoofer.tick(const Duration(seconds: 10)); // 100 m
    expect(spoofer.current!.lat, closeTo(17.0009, 0.0002));
    expect(spoofer.current!.speed, closeTo(10, 0.01));
    expect(spoofer.progress, greaterThan(0.05));

    spoofer.pause();
    final before = spoofer.current!.lat;
    spoofer.tick(const Duration(seconds: 30));
    expect(spoofer.current!.lat, before, reason: 'paused: no movement');
    spoofer.resume();

    spoofer.tick(const Duration(seconds: 200)); // far more than the rest
    expect(spoofer.mode, SpoofMode.fixed);
    expect(spoofer.label, 'Arrived at Drop');
    expect(spoofer.current!.lat, closeTo(17.01, 1e-6));
    expect(spoofer.current!.speed, 0);
  });

  test('drive to a place uses the road route when there is one, a straight line when not', () async {
    spoofer.setFixed(17.0, 78.0);
    spoofer.routeProvider = (a, b, c, d) async => RouteLine(points: [(a, b), (17.002, 78.002), (c, d)], distanceKm: 5, durationMin: 10);
    final msg = await spoofer.driveTo(spoofPlaces[1]);
    expect(msg, contains('5.0 km by road'));
    expect(spoofer.mode, SpoofMode.driving);

    spoofer.setFixed(17.0, 78.0);
    spoofer.routeProvider = (a, b, c, d) async => null;
    final msg2 = await spoofer.driveTo(spoofPlaces[1]);
    expect(msg2, contains('straight line'));
    expect(spoofer.mode, SpoofMode.driving);
  });

  test('the driver GPS source gives pretend fixes while spoofing and real ones otherwise', () async {
    final real = _FakeReal();
    final source = SpoofableGpsSource(real: real, spoofer: spoofer);
    final got = <GpsFix>[];
    final sub = source.positions().listen(got.add);
    await Future<void>.delayed(Duration.zero);

    real.controller.add(const GpsFix(1, 1));
    await Future<void>.delayed(Duration.zero);
    expect(got.last.lat, 1);

    spoofer.setFixed(17.4, 78.4);
    await Future<void>.delayed(Duration.zero);
    real.controller.add(const GpsFix(2, 2)); // real GPS is ignored while spoofing
    await Future<void>.delayed(Duration.zero);
    expect(got.last.lat, 17.4);

    spoofer.stop();
    real.controller.add(const GpsFix(3, 3));
    await Future<void>.delayed(Duration.zero);
    expect(got.last.lat, 3);
    await sub.cancel();
  });

  testWidgets('the screen jumps to a place, drives, pauses and returns to real GPS', (tester) async {
    spoofer.routeProvider = (a, b, c, d) async => RouteLine(points: [(a, b), (c, d)], distanceKm: 8.2, durationMin: 20);
    await tester.pumpWidget(MaterialApp(home: LocationSpoofScreen(spoofer: spoofer)));
    expect(find.text('Using the phone\'s real GPS.'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('spoof_place_Cyber Towers, HITEC City')));
    await tester.pump();
    expect(find.textContaining('Cyber Towers, HITEC City'), findsWidgets);
    expect(spoofer.current!.lat, closeTo(17.4504, 1e-6));

    await tester.ensureVisible(find.byKey(const ValueKey('spoof_drive')));
    await tester.ensureVisible(find.byKey(const ValueKey('spoof_speed_60')));
    await tester.tap(find.byKey(const ValueKey('spoof_speed_60')));
    await tester.pump();
    await tester.ensureVisible(find.byKey(const ValueKey('spoof_drive')));
    await tester.pump();
    expect(tester.widget<FilledButton>(find.byKey(const ValueKey('spoof_drive'))).onPressed, isNotNull);
    await tester.tap(find.byKey(const ValueKey('spoof_drive')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    final note = find.byKey(const ValueKey('spoof_note')).evaluate().isEmpty ? 'no note' : tester.widget<Text>(find.byKey(const ValueKey('spoof_note'))).data;
    expect(spoofer.mode, SpoofMode.driving, reason: 'note: $note, label ${spoofer.label}, speed ${spoofer.speedKmh}');
    expect(spoofer.speedKmh, 60);
    expect(find.text('Driving 8.2 km by road.'), findsOneWidget);

    await tester.ensureVisible(find.byKey(const ValueKey('spoof_pause')));
    await tester.tap(find.byKey(const ValueKey('spoof_pause')));
    await tester.pump();
    expect(spoofer.paused, isTrue);

    await tester.ensureVisible(find.byKey(const ValueKey('spoof_stop')));
    await tester.tap(find.byKey(const ValueKey('spoof_stop')));
    await tester.pump();
    expect(spoofer.active, isFalse);
    expect(find.text('Using the phone\'s real GPS.'), findsOneWidget);
  });

  testWidgets('custom coordinates are checked before use', (tester) async {
    await tester.pumpWidget(MaterialApp(home: LocationSpoofScreen(spoofer: spoofer)));
    await tester.enterText(find.byKey(const ValueKey('spoof_lat')), '95');
    await tester.enterText(find.byKey(const ValueKey('spoof_lng')), '78.4');
    await tester.ensureVisible(find.byKey(const ValueKey('spoof_set_custom')));
    await tester.tap(find.byKey(const ValueKey('spoof_set_custom')));
    await tester.pump();
    expect(find.byKey(const ValueKey('spoof_note')), findsOneWidget);
    expect(spoofer.active, isFalse);

    await tester.enterText(find.byKey(const ValueKey('spoof_lat')), '17.45');
    await tester.tap(find.byKey(const ValueKey('spoof_set_custom')));
    await tester.pump();
    expect(spoofer.active, isTrue);
    spoofer.stop(); // the one-second ticker must not outlive the test
  });

  test('"use my location" on the booking screen follows the spoofed position', () async {
    LocationSpoofer.instance.enabled = true;
    LocationSpoofer.instance.setFixed(17.36, 78.47, label: 'Charminar');
    final (lat, lng) = await MapService.myPosition();
    expect(lat, closeTo(17.36, 1e-9));
    expect(lng, closeTo(78.47, 1e-9));
    LocationSpoofer.instance.resetForTest();
  });
}
