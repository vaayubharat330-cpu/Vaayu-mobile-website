import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/projection/local_trip_projection.dart';
import 'package:vaayu_mobile/core/projection/projection_store.dart';
import 'package:vaayu_mobile/core/websocket/websocket_event_router.dart';
import 'package:vaayu_mobile/core/websocket/websocket_events.dart';
import 'package:vaayu_mobile/domain/customer/customer_models.dart';

void main() {
  group('Two-OTP model: server trip parsing and live status notices', () {
    test('fromServerTrip keeps OTPs, receiver and real driver rating; null rating stays null', () {
      final p = LocalTripProjection.fromServerTrip({
        'id': 'ORD-CUS-EXP-HYD-20261204-ABCDE',
        'status': 'DRIVER_ASSIGNED',
        'version': 3,
        'pickupLat': 17.38, 'pickupLng': 78.48, 'dropLat': 17.44, 'dropLng': 78.37,
        'totalFare': 120,
        'pickupOtp': '4821',
        'receiverName': 'Anita', 'receiverPhone': '9876543210',
        'driver': {'id': 'drv_1', 'name': 'Ravi', 'phone': '9000000001', 'rating': null, 'vehicleNumber': 'TS09AB1234'},
        'createdAt': '2026-12-04T05:00:00.000Z',
      });
      expect(p.tripId, 'ORD-CUS-EXP-HYD-20261204-ABCDE');
      expect(p.pickupOtp, '4821');
      expect(p.deliveryOtp, isNull);
      expect(p.receiverPhone, '9876543210');
      expect(p.driverName, 'Ravi');
      expect(p.driverRating, isNull);
      expect(p.driverVehicleNumber, 'TS09AB1234');
      // Survives the app's own persistence round-trip.
      final back = LocalTripProjection.fromJson(p.toJson());
      expect(back.pickupOtp, '4821');
      expect(back.receiverName, 'Anita');
    });

    test('decoder turns delivery:state_changed into TripStateChangedEvent and router exposes it', () async {
      final router = WebSocketEventRouter(projectionStore: LocalTripProjectionStore());
      final received = <TripStateChangedEvent>[];
      final sub = router.stateChangeStream.listen(received.add);
      final routed = router.routeFrame({
        'event': 'delivery:state_changed',
        'data': {'orderId': 'ORD-X', 'fromState': 'DRIVER_AT_PICKUP', 'toState': 'PICKUP_CONFIRMED', 'version': 6},
      });
      await Future<void>.delayed(Duration.zero);
      expect(routed, isTrue);
      expect(received.single.tripId, 'ORD-X');
      expect(received.single.toState, 'PICKUP_CONFIRMED');
      expect(received.single.version, 6);
      await sub.cancel();
    });

    test('receiver phone normalisation matches the backend rule', () {
      expect(normalizeIndianMobile('+91 98765 43210'), '9876543210');
      expect(normalizeIndianMobile('09876543210'), '9876543210');
      expect(normalizeIndianMobile('12345'), isNull);
      expect(normalizeIndianMobile('5876543210'), isNull);
    });

    test('IncomingDelivery parses the incoming-deliveries response', () {
      final d = IncomingDelivery.fromJson({
        'id': 'ORD-1', 'status': 'DRIVER_AT_DROPOFF', 'senderName': 'Suraj',
        'deliveryOtp': '7788', 'driver': {'name': 'Ravi', 'phone': null, 'vehicleNumber': 'TS09'},
      });
      expect(d.isActive, isTrue);
      expect(d.deliveryOtp, '7788');
      expect(d.driverName, 'Ravi');
      expect(d.driverPhone, isNull);
    });
  });
}
