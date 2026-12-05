import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/domain/customer/customer_models.dart';
import 'package:vaayu_mobile/domain/maps/map_service.dart';
import 'package:vaayu_mobile/presentation/common/widgets/live_trip_map.dart';
import 'package:vaayu_mobile/presentation/screens/customer/address_search_sheet.dart';
import 'package:vaayu_mobile/presentation/screens/customer/map_pin_picker_screen.dart';

const _gate = PlaceResult(title: 'Cyber Towers Gate 2', subtitle: 'Hitec City', address: 'Cyber Towers Gate 2, Hitec City', lat: 17.45, lng: 78.38);

void main() {
  group('RouteLine', () {
    test('reads the road points, distance and time the server sends', () {
      final r = RouteLine.fromJson({
        'polyline': [[17.45, 78.38], [17.40, 78.42], [17.36, 78.47]],
        'distanceKm': 20.6,
        'durationMin': 27,
        'routeQuality': 'ROAD_NETWORK',
      })!;
      expect(r.points.length, 3);
      expect(r.points.first, (17.45, 78.38));
      expect(r.distanceKm, 20.6);
      expect(r.estimated, isFalse);
    });

    test('a straight-line fallback is marked as an estimate, and {lat,lng} points are read too', () {
      final r = RouteLine.fromJson({
        'routePoints': [{'lat': 1, 'lng': 2}, {'lat': 3, 'lng': 4}],
        'distanceKm': 5,
        'durationMinutes': 9,
        'isDegraded': true,
      })!;
      expect(r.points, [(1.0, 2.0), (3.0, 4.0)]);
      expect(r.durationMin, 9);
      expect(r.estimated, isTrue);
    });

    test('no distance means no route', () {
      expect(RouteLine.fromJson({'polyline': []}), isNull);
    });
  });

  testWidgets('pin picker looks up the address under the pin and Confirm returns it', (tester) async {
    PlaceResult? picked;
    final asked = <(double, double)>[];
    await tester.pumpWidget(MaterialApp(home: Builder(builder: (context) {
      return Scaffold(body: Center(child: ElevatedButton(
        onPressed: () async {
          picked = await MapPinPickerScreen.open(context, title: 'Pickup address', start: (17.45, 78.38), addressAt: (lat, lng) async {
            asked.add((lat, lng));
            return _gate;
          });
        },
        child: const Text('open'),
      )));
    })));
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    await tester.pump(const Duration(seconds: 1));
    await tester.pumpAndSettle();
    expect(asked, isNotEmpty);
    expect(asked.first.$1, closeTo(17.45, 0.0001));
    expect(find.text('Cyber Towers Gate 2, Hitec City'), findsOneWidget);
    await tester.tap(find.byKey(const Key('pin_picker_confirm')));
    await tester.pumpAndSettle();
    expect(picked?.address, 'Cyber Towers Gate 2, Hitec City');
  });

  testWidgets('pin picker: no address found keeps Confirm off and says why', (tester) async {
    await tester.pumpWidget(MaterialApp(home: MapPinPickerScreen(title: 'Drop address', start: (17.0, 78.0), addressAt: (_, __) async => null)));
    await tester.pumpAndSettle();
    await tester.pump(const Duration(seconds: 1));
    await tester.pumpAndSettle();
    expect(find.textContaining('No address found here'), findsOneWidget);
    final btn = tester.widget<FilledButton>(find.byKey(const Key('pin_picker_confirm')));
    expect(btn.onPressed, isNull);
  });

  testWidgets('pin picker: location turned off shows the reason instead of failing quietly', (tester) async {
    await tester.pumpWidget(MaterialApp(home: MapPinPickerScreen(
      title: 'Pickup address',
      startAtMyLocation: true,
      addressAt: (_, __) async => _gate,
      myPosition: () async => throw const LocationUnavailable('Location is turned off on this phone.'),
    )));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('my_location_failed')), findsOneWidget);
    expect(find.textContaining('turned off'), findsOneWidget);
  });

  testWidgets('address search offers "my location" and "pick on map" only when the map lookup is available', (tester) async {
    Future<void> open(AddressAt? at) async {
      await tester.pumpWidget(MaterialApp(home: Scaffold(body: AddressSearchSheet(title: 'Pickup address', search: (_) async => const [], addressAt: at))));
      await tester.pump();
    }
    await open((_, __) async => _gate);
    expect(find.byKey(const ValueKey('address_use_my_location')), findsOneWidget);
    expect(find.byKey(const ValueKey('address_pick_on_map')), findsOneWidget);
    await open(null);
    expect(find.byKey(const ValueKey('address_pick_on_map')), findsNothing);
  });

  testWidgets('live trip map draws pickup, drop and driver, and asks for the route once', (tester) async {
    liveTripMapLoadsRoutesInTests = true;
    addTearDown(() => liveTripMapLoadsRoutesInTests = false);
    var routeCalls = 0;
    Future<RouteLine?> load(double a, double b, double c, double d) async {
      routeCalls++;
      return const RouteLine(points: [(17.45, 78.38), (17.36, 78.47)], distanceKm: 20, durationMin: 27);
    }
    Widget at((double, double) driver) => MaterialApp(home: Scaffold(body: LiveTripMap(
          tripId: 'T1', pickup: (17.45, 78.38), drop: (17.36, 78.47), driver: driver, loadRoute: load)));
    await tester.pumpWidget(at((17.44, 78.39)));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('map_pin_pickup')), findsOneWidget);
    expect(find.byKey(const Key('map_pin_drop')), findsOneWidget);
    expect(find.byKey(const Key('map_pin_driver')), findsOneWidget);
    await tester.pumpWidget(at((17.42, 78.41))); // driver moved
    await tester.pumpAndSettle();
    expect(routeCalls, 1);
  });
}
