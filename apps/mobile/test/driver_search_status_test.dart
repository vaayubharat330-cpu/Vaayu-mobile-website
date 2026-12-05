import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/domain/customer/customer_models.dart';

void main() {
  test('the search status reads counts, time left and other free vehicle types', () {
    final s = DriverSearchStatus.fromJson({
      'success': true, 'searching': true, 'freeDrivers': 0, 'busyDrivers': 1, 'giveUpInSec': 430,
      'message': '1 driver is busy on another trip. We\'ll ask as soon as one is free.',
      'otherVehicleTypes': [
        {'vehicleId': 'v_2w', 'name': 'VAAYU Bike', 'freeDrivers': 2, 'nearestKm': 0.6},
      ],
    });
    expect(s.searching, isTrue);
    expect(s.busyDrivers, 1);
    expect(s.timeLeftLabel, 'We keep looking for about 8 min more.');
    expect(s.otherVehicleTypes.single.label, 'VAAYU Bike: 2 free, nearest 0.6 km away');
  });

  test('a booking no longer searching, or with no time left, shows no countdown line', () {
    final s = DriverSearchStatus.fromJson({'success': true, 'searching': false, 'status': 'DRIVER_ACCEPTED'});
    expect(s.searching, isFalse);
    expect(s.timeLeftLabel, isNull);
    expect(s.otherVehicleTypes, isEmpty);
  });
}
