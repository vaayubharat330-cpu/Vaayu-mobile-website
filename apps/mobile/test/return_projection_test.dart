import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/projection/local_trip_projection.dart';

/// A parcel on its way back to the sender must survive an app restart (saved projection) on both phones.
void main() {
  Map<String, dynamic> serverTrip(String status, {Map<String, dynamic>? rts}) => {
        'id': 'ORD-RTS-1',
        'status': status,
        'totalFare': 262,
        'pickupOtp': '4178',
        'pickupLat': 17.436, 'pickupLng': 78.384, 'dropLat': 17.45, 'dropLng': 78.381,
        'driver': {'id': 'd1', 'name': 'Ravi', 'phone': '+91 9876500004'},
        if (rts != null) 'returnToSender': rts,
      };
  const plan = {
    'reasonCode': 'RECEIVER_NOT_AVAILABLE',
    'reasonLabel': 'Receiver not available',
    'startedAt': '2026-12-05T15:02:00.000Z',
    'returnCharge': 250,
    'paymentMethod': 'CASH',
    'collectFromSender': 512,
    'addedToNextBooking': 0,
    'message': 'The parcel is coming back to you. Pay the driver ₹512.',
  };

  test('returning: read from the server, saved, and read back after a restart', () {
    final p = LocalTripProjection.fromServerTrip(serverTrip('RETURNING_TO_SENDER', rts: plan));
    expect(p.isReturning, isTrue);
    expect(p.wasReturned, isFalse);
    expect(p.returnCollectFromSender, 512);
    expect(p.returnCharge, 250);
    expect(p.returnReason, 'Receiver not available');
    final back = LocalTripProjection.fromJson(p.toJson());
    expect(back.isReturning, isTrue);
    expect(back.returnCollectFromSender, 512);
    expect(back.returnMessage, contains('₹512'));
  });

  test('returned: only a FAILED order with a return time counts as returned', () {
    final done = LocalTripProjection.fromServerTrip(serverTrip('FAILED', rts: {...plan, 'returnedAt': '2026-12-05T15:10:00.000Z'}));
    expect(done.wasReturned, isTrue);
    expect(done.isReturning, isFalse);
    final plainFail = LocalTripProjection.fromServerTrip(serverTrip('FAILED'));
    expect(plainFail.wasReturned, isFalse);
    final stillOut = LocalTripProjection.fromServerTrip(serverTrip('FAILED', rts: plan));
    expect(stillOut.wasReturned, isFalse);
  });

  test('a server update without the plan keeps the plan already known', () {
    final first = LocalTripProjection.fromServerTrip(serverTrip('RETURNING_TO_SENDER', rts: plan));
    final next = LocalTripProjection.fromServerTrip(serverTrip('RETURNING_TO_SENDER'), fallback: first);
    expect(next.returnCollectFromSender, 512);
  });

  test('amounts sent as text are still read', () {
    final p = LocalTripProjection.fromServerTrip(serverTrip('RETURNING_TO_SENDER', rts: {...plan, 'collectFromSender': '512', 'returnCharge': '250.5'}));
    expect(p.returnCollectFromSender, 512);
    expect(p.returnCharge, 250.5);
  });
}
