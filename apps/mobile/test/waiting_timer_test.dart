import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/projection/local_trip_projection.dart';
import 'package:vaayu_mobile/presentation/common/widgets/waiting_timer.dart';

void main() {
  test('waiting charge matches the server rule', () {
    final ace = WaitingRule.forVehicle('v_ace');
    expect(ace.chargeFor(const Duration(minutes: 20)), 0);
    expect(ace.chargeFor(const Duration(minutes: 24)), 10);
    expect(ace.chargeFor(const Duration(hours: 10)), 250);
  });

  testWidgets('shows free time left, then the charge', (tester) async {
    final arrived = DateTime(2026, 12, 5, 10, 0);
    var now = arrived.add(const Duration(minutes: 3, seconds: 30));
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: WaitingTimer(arrivedAt: arrived, vehicleId: 'v_2w', now: () => now))));
    expect(find.textContaining('1:30 left of 5 min'), findsOneWidget);
    now = arrived.add(const Duration(minutes: 9));
    await tester.pump(const Duration(seconds: 1));
    expect(find.textContaining('Waiting charge ₹6'), findsOneWidget);
  });

  test('arrival time is read from the server trip milestones', () {
    final p = LocalTripProjection.fromServerTrip({
      'id': 'T1', 'status': 'DRIVER_AT_PICKUP', 'version': 3, 'vehicleId': 'v_ace',
      'customerName': 'Asha', 'updatedAt': '2026-12-05T10:05:00.000Z',
      'milestones': {'DRIVER_AT_PICKUP': '2026-12-05T10:00:00.000Z'},
    });
    expect(p.vehicleId, 'v_ace');
    expect(p.customerName, 'Asha');
    expect(p.arrivedPickupAt, DateTime.parse('2026-12-05T10:00:00.000Z'));
    final back = LocalTripProjection.fromJson(p.toJson());
    expect(back.arrivedPickupAt, p.arrivedPickupAt);
  });
}
