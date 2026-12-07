import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/projection/local_trip_projection.dart';
import 'package:vaayu_mobile/domain/customer/customer_models.dart';

void main() {
  test('estimate and booking requests carry the extra stops, none when there are none', () {
    const stop = TripStopInput(isPickup: true, address: 'Shop A', lat: 17.4, lng: 78.4);
    const est = TripEstimateRequest(pickupLat: 17, pickupLng: 78, dropLat: 17.5, dropLng: 78.5, stops: [stop]);
    expect(est.toJson()['intermediateStops'], [
      {'type': 'PICKUP', 'address': 'Shop A', 'lat': 17.4, 'lng': 78.4}
    ]);
    expect(const TripEstimateRequest(pickupLat: 17, pickupLng: 78, dropLat: 17.5, dropLng: 78.5).toJson().containsKey('intermediateStops'), false);
    expect(stop.copyWith(isPickup: false).toJson()['type'], 'DROP');
    expect(TripStopInput.max, 3);
  });

  test('stops read from the server trip: type, place and done state', () {
    final stops = TripStop.listFrom([
      {'id': 'S1', 'type': 'PICKUP', 'address': 'A', 'lat': 17.4, 'lng': 78.4, 'status': 'DONE'},
      {'id': 'S2', 'type': 'DROP', 'address': 'B', 'lat': 17.45, 'lng': 78.45, 'status': 'PENDING'},
      {'id': 'bad', 'type': 'DROP'},
    ]);
    expect(stops.length, 2);
    expect(stops[0].isPickup, true);
    expect(stops[0].done, true);
    expect(stops[1].done, false);
    expect(TripStop.listFrom(null), isEmpty);
  });

  test('stop code: the contact mobile goes with the request; the code is read only when the server sent a real one', () {
    const withPhone = TripStopInput(isPickup: false, address: 'B', lat: 17.5, lng: 78.5, contactPhone: ' 9876543210 ');
    expect(withPhone.toJson()['contactPhone'], '9876543210');
    expect(withPhone.copyWith(clearPhone: true).toJson().containsKey('contactPhone'), false);
    final stops = TripStop.listFrom([
      {'id': 'S1', 'type': 'DROP', 'address': 'A', 'lat': 17.4, 'lng': 78.4, 'stopOtp': '4821', 'contactPhone': '9876543210'},
      {'id': 'S2', 'type': 'DROP', 'address': 'B', 'lat': 17.45, 'lng': 78.45, 'stopOtp': '****'},
      {'id': 'S3', 'type': 'DROP', 'address': 'C', 'lat': 17.46, 'lng': 78.46},
    ]);
    expect(stops[0].code, '4821');
    expect(stops[0].contactPhone, '9876543210');
    expect(stops[1].code, isNull);
    expect(stops[2].code, isNull);
  });
}
