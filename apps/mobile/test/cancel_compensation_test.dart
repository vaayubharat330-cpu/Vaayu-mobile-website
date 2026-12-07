import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/projection/local_trip_projection.dart';

/// When the customer cancels after the free window, the driver sees the share of the fee he earns.
void main() {
  Map<String, dynamic> cancelled({Object? cancellation}) => {
        'id': 'ORD-CX-1',
        'status': 'CANCELLED',
        'totalFare': 279,
        'pickupLat': 17.436, 'pickupLng': 78.384, 'dropLat': 17.45, 'dropLng': 78.381,
        'driver': {'id': 'd1', 'name': 'Ravi', 'phone': '+91 9876500004'},
        if (cancellation != null) 'cancellation': cancellation,
      };

  test('driver share is 80% of the cancellation fee and survives a restart', () {
    final p = LocalTripProjection.fromServerTrip(cancelled(cancellation: {'feeRupees': 100, 'approachKm': 8}));
    expect(p.cancelFeeRupees, 100);
    expect(p.cancelDriverShareRupees, 80);
    final back = LocalTripProjection.fromJson(p.toJson());
    expect(back.cancelDriverShareRupees, 80);
  });

  test('a free cancellation or one without a fee shows no earnings', () {
    expect(LocalTripProjection.fromServerTrip(cancelled(cancellation: {'feeRupees': 0, 'free': true})).cancelDriverShareRupees, 0);
    expect(LocalTripProjection.fromServerTrip(cancelled()).cancelDriverShareRupees, 0);
  });
}
