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

  test('a business vehicle driver sees the go-to-base hint from the profile', () {
    final p = DriverProfile.fromJson({'id': 'd3', 'name': 'Raju', 'phone': '9000000003', 'status': 'OFFLINE', 'own_vehicle': {'ownedByBusiness': true, 'goToBase': {'distanceKm': 12.3, 'by': '2026-12-15T10:00:00Z', 'label': 'Stock run'}}});
    expect(p.ownedByBusiness, isTrue);
    expect(p.goToBaseKm, 12.3);
    expect(p.goToBaseBy, isNotNull);
    expect(p.copyWith(status: 'ONLINE').goToBaseKm, 12.3, reason: 'copying keeps the hint');
    final plain = DriverProfile.fromJson({'id': 'd4', 'name': 'Ravi', 'phone': '9000000004', 'status': 'OFFLINE'});
    expect(plain.ownedByBusiness, isFalse);
    expect(plain.goToBaseKm, isNull);
  });
}
