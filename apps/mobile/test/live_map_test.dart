import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/theme/vaayu_theme.dart';
import 'package:vaayu_mobile/domain/customer/customer_models.dart';
import 'package:vaayu_mobile/domain/maps/geo.dart';
import 'package:vaayu_mobile/domain/maps/live_eta.dart';
import 'package:vaayu_mobile/domain/maps/map_service.dart';
import 'package:vaayu_mobile/presentation/common/maps/vehicle_motion.dart';
import 'package:vaayu_mobile/presentation/common/widgets/live_trip_map.dart';
import 'package:vaayu_mobile/presentation/common/widgets/vaayu_map.dart';
import 'package:vaayu_mobile/presentation/screens/customer/address_search_sheet.dart';

const GeoPoint pickup = (17.4504, 78.3811);
const GeoPoint drop = (17.3616, 78.4747);

// A straight road going east, about 110 m per step.
final List<GeoPoint> eastRoad = [for (var i = 0; i <= 10; i++) (17.40, 78.40 + i * 0.001)];

void main() {
  setUp(resetLiveTripMapMemory);

  group('geometry', () {
    test('distance and heading', () {
      expect(distanceKm((17.40, 78.40), (17.40, 78.41)), closeTo(1.06, 0.02));
      expect(bearingDeg((17.40, 78.40), (17.41, 78.40)), closeTo(0, 0.5)); // north
      expect(bearingDeg((17.40, 78.40), (17.40, 78.41)), closeTo(90, 0.5)); // east
      expect(lerpAngle(350, 10, 0.5), closeTo(0, 0.001), reason: 'turns the short way round');
      expect(lerpAngle(10, 350, 0.5), closeTo(0, 0.001));
    });

    test('the route shrinks behind the truck: it is snapped onto the road and the driven part is cut', () {
      final p = progressAlong(eastRoad, (17.4001, 78.4043))!;
      expect(p.segment, 4);
      expect(p.snapped.$2, closeTo(78.4043, 1e-6));
      expect(p.offRouteKm, lessThan(0.02));
      expect(p.remaining.first, p.snapped);
      expect(p.remaining.last, eastRoad.last);
      expect(p.remaining.length, 7);
      expect(p.remainingKm, closeTo(distanceKm(p.snapped, eastRoad.last), 0.01));
    });

    test('progress never jumps back when searching from the last known segment', () {
      // A road that goes east and comes back west just north of itself.
      final uTurn = [...eastRoad, for (var i = 10; i >= 0; i--) (17.4003, 78.40 + i * 0.001)];
      final ahead = progressAlong(uTurn, (17.4002, 78.4021), fromSegment: 15)!;
      expect(ahead.segment, greaterThanOrEqualTo(15));
    });

    test('a truck far from the road is reported as off route', () {
      expect(progressAlong(eastRoad, (17.43, 78.405))!.offRouteKm, greaterThan(3));
      expect(progressAlong(const [(1.0, 1.0)], (1.0, 1.0)), isNull);
    });

    test('the driver is prompted when he reaches the place of his next step', () {
      String? at(String status, GeoPoint d, {bool returning = false}) =>
          arrivalPrompt(status: status, returning: returning, driver: d, pickup: pickup, drop: drop);
      const nearPickup = (17.4510, 78.3815); // ~75 m
      const nearDrop = (17.3620, 78.4750);
      expect(at('DRIVER_ARRIVING', nearPickup), contains('Arrived at pickup point'));
      expect(at('DRIVER_ACCEPTED', nearPickup), contains('Start trip to pickup'));
      expect(at('DRIVER_ARRIVING', (17.40, 78.43)), isNull);
      expect(at('IN_TRANSIT', nearDrop), contains('Arrived at destination'));
      expect(at('IN_TRANSIT', nearPickup), isNull);
      expect(at('RETURNING_TO_SENDER', nearPickup, returning: true), contains("sender"));
      expect(arrivalPrompt(status: 'DRIVER_ARRIVING', returning: false, driver: null, pickup: pickup, drop: drop), isNull);
    });
  });

  group('live arrival times', () {
    final now = DateTime(2026, 12, 7, 10, 0);
    Map<String, dynamic> json(String phase, {bool near = false, int eta = 12}) => {
          'success': true,
          'phase': phase,
          'etaMinutes': eta,
          'distanceKm': 4.26,
          'arrivalAt': DateTime(2026, 12, 7, 10, 12).toUtc().toIso8601String(),
          'nearTarget': near,
          'trafficAware': false,
          'target': {'lat': 17.45, 'lng': 78.38},
          'routePoints': [[17.40, 78.40], [17.41, 78.41]],
        };

    test('reads what the server sends', () {
      final eta = LiveEta.fromJson(json('PICKUP'), now: now)!;
      expect(eta.phase, EtaPhase.toPickup);
      expect(eta.etaMinutes, 12);
      expect(eta.target, (17.45, 78.38));
      expect(eta.route.length, 2);
      expect(eta.arrivalAt!.hour, 10);
      expect(LiveEta.fromJson({'success': false}), isNull);
    });

    test('counts down between server updates and never shows zero', () {
      final eta = LiveEta.fromJson(json('PICKUP', eta: 3), now: now)!;
      expect(eta.minutesLeft(now.add(const Duration(minutes: 1))), 2);
      expect(eta.minutesLeft(now.add(const Duration(minutes: 10))), 1);
    });

    test('says it the way ride apps do, for the customer and for the driver', () {
      expect(customerEtaLine(LiveEta.fromJson(json('PICKUP'), now: now)!, now), 'Driver arrives in 12 min · 10:12 AM');
      expect(customerEtaLine(LiveEta.fromJson(json('PICKUP', near: true), now: now)!, now), 'Driver is arriving now');
      expect(customerEtaLine(LiveEta.fromJson(json('DELIVERY'), now: now)!, now), 'Parcel arrives in 12 min · 10:12 AM');
      expect(customerEtaLine(LiveEta.fromJson(json('RETURN'), now: now)!, now), startsWith('Parcel back at the pickup in 12 min'));
      expect(driverEtaLine(LiveEta.fromJson(json('PICKUP'), now: now)!, now), 'Pickup in 12 min · 4.3 km');
      expect(driverEtaLine(LiveEta.fromJson(json('DELIVERY', near: true), now: now)!, now), 'You are at the drop');
      expect(clockTime(DateTime(2026, 1, 1, 0, 5)), '12:05 AM');
      expect(clockTime(DateTime(2026, 1, 1, 13, 30)), '1:30 PM');
    });

    test('nearby vehicles and saved places read only what the server shares', () {
      final v = NearbyVehicle.fromJson({'vehicleId': 'v_ace', 'lat': 17.451, 'lng': 78.382, 'heading': 60, 'distanceKm': 0.5, 'etaMinutes': 2})!;
      expect(v.at, (17.451, 78.382));
      expect(v.heading, 60);
      expect(NearbyVehicle.fromJson({'vehicleId': 'x'}), isNull);
      final saved = SavedPlace.fromJson({'id': 'a1', 'label': 'Home', 'address': 'Flat 2, Madhapur', 'lat': 17.4, 'lng': 78.3})!;
      expect(saved.isSaved, isTrue);
      final recent = SavedPlace.fromJson({'address': 'Charminar, Old City', 'lat': 17.36, 'lng': 78.47}, recent: true)!;
      expect(recent.isSaved, isFalse);
      expect(placeFromSaved(recent).title, 'Charminar');
      expect(placeFromSaved(saved).title, 'Home');
    });

    test('a route carries the traffic-adjusted minutes when the server gives them', () {
      final r = RouteLine.fromJson({'polyline': [], 'distanceKm': 19, 'durationMin': 26, 'etaMin': 33, 'trafficAware': false})!;
      expect(r.etaMin, 33);
      expect(RouteLine.fromJson({'distanceKm': 19, 'durationMin': 26})!.etaMin, 26);
    });
  });

  testWidgets('the truck glides between GPS fixes and turns to face where it goes', (tester) async {
    final motion = VehicleMotion(vsync: const TestVSync());
    addTearDown(motion.dispose);
    motion.update((17.40, 78.40), heading: 0, at: DateTime(2026, 1, 1, 10, 0, 0));
    expect(motion.position, (17.40, 78.40));
    motion.update((17.40, 78.401), at: DateTime(2026, 1, 1, 10, 0, 2)); // ~106 m east, 2 s later
    await tester.pump(); // the animation starts on the next frame
    await tester.pump(const Duration(milliseconds: 1000));
    final mid = motion.position!;
    expect(mid.$2, greaterThan(78.4002));
    expect(mid.$2, lessThan(78.4008));
    await tester.pump(const Duration(milliseconds: 1100));
    expect(motion.position!.$2, closeTo(78.401, 1e-9));
    expect(motion.heading, closeTo(90, 1));
    // GPS jitter of a metre does not spin the truck round.
    motion.update((17.400005, 78.401), at: DateTime(2026, 1, 1, 10, 0, 4));
    await tester.pump(const Duration(seconds: 3));
    expect(motion.heading, closeTo(90, 1));
    // A jump across town (app resumed) is drawn at once, not as a long slide.
    motion.update((17.50, 78.50), at: DateTime(2026, 1, 1, 10, 5, 0));
    expect(motion.position, (17.50, 78.50));
  });

  testWidgets('live map shows the arrival line, the road to the pickup and the order route faintly', (tester) async {
    liveTripMapLoadsRoutesInTests = true;
    addTearDown(() => liveTripMapLoadsRoutesInTests = false);
    var etaCalls = 0;
    LiveEta? lastSeen;
    await tester.pumpWidget(MaterialApp(
      theme: VaayuTheme.dark(),
      home: Scaffold(
        body: LiveTripMap(
          tripId: 'T9',
          pickup: pickup,
          drop: drop,
          driver: eastRoad[2],
          loadRoute: (a, b, c, d) async => const RouteLine(points: [pickup, drop], distanceKm: 19, durationMin: 26),
          loadEta: (id) async {
            etaCalls++;
            return LiveEta(phase: EtaPhase.toPickup, receivedAt: DateTime.now(), etaMinutes: 7, distanceKm: 3.1, route: eastRoad);
          },
          onEta: (e) => lastSeen = e,
          etaEvery: const Duration(seconds: 10),
        ),
      ),
    ));
    await tester.pump();
    await tester.pump();
    expect(find.byKey(const Key('live_eta_line')), findsOneWidget);
    expect(find.textContaining('Driver arrives in 7 min'), findsOneWidget);
    expect(lastSeen?.etaMinutes, 7);
    final map = tester.widget<VaayuTripMap>(find.byType(VaayuTripMap));
    expect(map.route.first, eastRoad[2], reason: 'the road starts at the truck: the driven part is cut off');
    expect(map.route.last, eastRoad.last);
    expect(map.upcoming, [pickup, drop]);
    await tester.pump(const Duration(seconds: 10));
    expect(etaCalls, 2, reason: 'refreshed on a timer');
    await tester.pumpWidget(const SizedBox()); // stops the timer
  });

  testWidgets('the driver audience gets driver wording; a truck at the pickup gets a ring, not a hidden dot', (tester) async {
    liveTripMapLoadsRoutesInTests = true;
    addTearDown(() => liveTripMapLoadsRoutesInTests = false);
    await tester.pumpWidget(MaterialApp(
      theme: VaayuTheme.dark(),
      home: Scaffold(
        body: LiveTripMap(
          tripId: 'T10',
          pickup: pickup,
          drop: drop,
          driver: (17.4506, 78.3812),
          audience: TripMapAudience.driver,
          loadRoute: (a, b, c, d) async => null,
          loadEta: (id) async => LiveEta(phase: EtaPhase.toPickup, receivedAt: DateTime.now(), etaMinutes: 1, nearTarget: true),
        ),
      ),
    ));
    await tester.pump();
    await tester.pump();
    expect(find.text('You are at the pickup'), findsOneWidget);
    expect(tester.widget<VaayuTripMap>(find.byType(VaayuTripMap)).driverAtPickup, isTrue);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('a map rebuilt from scratch keeps the arrival time and road, without asking the server again', (tester) async {
    liveTripMapLoadsRoutesInTests = true;
    addTearDown(() => liveTripMapLoadsRoutesInTests = false);
    var etaCalls = 0;
    var routeCalls = 0;
    Widget map(Key key) => MaterialApp(
          theme: VaayuTheme.dark(),
          home: Scaffold(
            body: LiveTripMap(
              key: key,
              tripId: 'T11',
              pickup: pickup,
              drop: drop,
              driver: eastRoad[1],
              loadRoute: (a, b, c, d) async {
                routeCalls++;
                return const RouteLine(points: [pickup, drop], distanceKm: 19, durationMin: 26);
              },
              loadEta: (id) async {
                etaCalls++;
                return LiveEta(phase: EtaPhase.toPickup, receivedAt: DateTime.now(), etaMinutes: 6, distanceKm: 2, route: eastRoad);
              },
            ),
          ),
        );
    await tester.pumpWidget(map(const ValueKey('a')));
    await tester.pump();
    await tester.pump();
    expect(find.textContaining('arrives in 6 min'), findsOneWidget);
    // A new key forces a brand-new map, as a screen rebuild would.
    await tester.pumpWidget(map(const ValueKey('b')));
    await tester.pump();
    expect(find.textContaining('arrives in 6 min'), findsOneWidget, reason: 'shown at once, not blank');
    expect(etaCalls, 1);
    expect(routeCalls, 1);
    await tester.pump(const Duration(seconds: 10));
    expect(etaCalls, 2, reason: 'refresh continues on the normal interval');
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('booking map shows nearby vehicles and the customer', (tester) async {
    await tester.pumpWidget(MaterialApp(
      theme: VaayuTheme.dark(),
      home: const Scaffold(
        body: VaayuTripMap(
          me: (17.45, 78.38),
          nearby: [
            NearbyVehicle(vehicleId: 'v_ace', at: (17.451, 78.382), heading: 90, etaMinutes: 2),
            NearbyVehicle(vehicleId: 'v_ace', at: (17.448, 78.379), etaMinutes: 3),
          ],
        ),
      ),
    ));
    await tester.pump();
    expect(find.byKey(const Key('map_pin_nearby')), findsNWidgets(2));
    expect(find.byKey(const Key('map_pin_me')), findsOneWidget);
  });

  testWidgets('address sheet lists saved and recent places before typing, and saves a recent one', (tester) async {
    var saved = <SavedPlace>[const SavedPlace(id: 'a1', label: 'Home', address: 'Flat 2, Madhapur', at: (17.44, 78.39))];
    final recent = [
      const SavedPlace(label: '', address: 'Flat 2, Madhapur', at: (17.44, 78.39)), // same as Home: shown once
      const SavedPlace(label: '', address: 'Charminar, Old City, Hyderabad', at: (17.3616, 78.4747)),
    ];
    String? savedLabel;
    PlaceResult? chosen;
    await tester.pumpWidget(MaterialApp(
      theme: VaayuTheme.dark(),
      home: Builder(builder: (context) => Scaffold(
            body: Center(
              child: ElevatedButton(
                onPressed: () async {
                  chosen = await AddressSearchSheet.show(context,
                      title: 'Drop address',
                      search: (q) async => const [],
                      places: PlacesSource(
                        saved: () async => saved,
                        recent: () async => recent,
                        save: (label, p) async {
                          savedLabel = label;
                          saved = [...saved, SavedPlace(id: 'a2', label: label, address: p.address, at: p.at)];
                          return saved;
                        },
                        delete: (id) async => saved = saved.where((s) => s.id != id).toList(),
                      ));
                },
                child: const Text('open'),
              ),
            ),
          )),
    ));
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('saved_place_0')), findsOneWidget);
    expect(find.byKey(const ValueKey('recent_place_0')), findsOneWidget);
    expect(find.byKey(const ValueKey('recent_place_1')), findsNothing, reason: 'Home is not repeated under Recent');
    expect(find.text('Charminar'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('recent_place_save_0')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('save_label_Work')));
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('save_label_confirm')));
    await tester.pumpAndSettle();
    expect(savedLabel, 'Work');
    expect(find.byKey(const ValueKey('saved_place_1')), findsOneWidget);
    expect(find.byKey(const ValueKey('recent_place_0')), findsNothing, reason: 'now saved, so no longer under Recent');

    await tester.tap(find.byKey(const ValueKey('saved_place_1')));
    await tester.pumpAndSettle();
    expect(chosen?.title, 'Work');
    expect(chosen?.address, 'Charminar, Old City, Hyderabad');
    expect(chosen?.lat, 17.3616);
  });
}

class TestVSync implements TickerProvider {
  const TestVSync();
  @override
  Ticker createTicker(TickerCallback onTick) => Ticker(onTick);
}
