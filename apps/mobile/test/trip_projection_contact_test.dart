import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/projection/local_trip_projection.dart';

void main() {
  test('server trip gives the real customer phone, parcel weight and vehicle, and they survive a save', () {
    final p = LocalTripProjection.fromServerTrip({
      'id': 'ORD-1',
      'status': 'DRIVER_ASSIGNED',
      'customerName': 'Asha',
      'customerPhone': '+91 9876500001',
      'vehicleName': 'VAAYU Ace (Tata Ace 7ft)',
      'goodsWeightKg': 100,
      'goodsCategory': 'Electronics',
      'cancellation': {'feeRupees': 26},
      'driverEarnings': 231.09,
      'driver': {'id': 'd1', 'name': 'Ravi', 'vehicleNumber': 'TS09EA4589'},
      'pickupLat': 17.436, 'pickupLng': 78.384, 'dropLat': 17.45, 'dropLng': 78.381,
    });
    expect(p.customerPhone, '+91 9876500001');
    expect(p.goodsWeightKg, 100);
    expect(p.goodsCategory, 'Electronics');
    expect(p.cancellationFeeRupees, 26);
    expect(p.vehicleName, contains('Ace'));
    expect(p.driverVehicleNumber, 'TS09EA4589');
    final back = LocalTripProjection.fromJson(p.toJson());
    expect(back.customerPhone, '+91 9876500001');
    expect(back.goodsWeightKg, 100);
    expect(back.goodsCategory, 'Electronics');
    expect(back.cancellationFeeRupees, 26);
    expect(back.vehicleName, contains('Ace'));
    expect(back.driverEarnings, 231.09);
  });
}
