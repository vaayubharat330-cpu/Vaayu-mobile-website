import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/domain/driver/driver_models.dart';

void main() {
  test('a driver whose application is still being checked is marked as waiting for access', () {
    final waiting = DriverProfile.fromJson({'id': 'd1', 'name': 'Asha', 'phone': '9000000001', 'status': 'OFFLINE', 'accessLocked': true});
    expect(waiting.accessPending, isTrue);
    expect(waiting.copyWith(status: 'OFFLINE').accessPending, isTrue, reason: 'copying keeps the flag');
    final free = DriverProfile.fromJson({'id': 'd2', 'name': 'Ravi', 'phone': '9000000002', 'status': 'OFFLINE'});
    expect(free.accessPending, isFalse);
  });
}
