import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/persistence/local_persistence_service.dart';
import 'package:vaayu_mobile/core/projection/local_trip_projection.dart';
import 'package:vaayu_mobile/core/projection/projection_store.dart';
import 'package:vaayu_mobile/core/session/auth_contracts.dart';
import 'package:vaayu_mobile/domain/driver/driver_partner_service.dart';
import 'package:vaayu_mobile/presentation/state/driver_partner_controller.dart';

class _NoToken implements ITokenProvider {
  @override
  Future<String> getValidToken() async => '';
  @override
  Future<String> refreshToken() async => '';
}

/// Answers the order lookup with whatever [trip] holds, as the server would.
class _FakeService extends DriverPartnerService {
  Map<String, dynamic>? trip;
  _FakeService(LocalTripProjectionStore store)
      : super(
          apiClient: ApiClient(baseUrl: 'http://127.0.0.1:1', tokenProvider: _NoToken(), idempotencyManager: IdempotencyManager()),
          projectionStore: store,
          persistenceService: InMemoryLocalPersistenceService(),
        );
  @override
  Future<Map<String, dynamic>?> getTrip(String orderId) async => trip;
}

void main() {
  test('a cancellation whose live push was missed is picked up from the server', () async {
    final store = LocalTripProjectionStore();
    final service = _FakeService(store);
    final controller = DriverPartnerController(driverService: service, projectionStore: store);
    store.applyUpdate(LocalTripProjection(
      tripId: 'ORD-1', status: 'DRIVER_ARRIVING', version: 4,
      pickupLat: 17.44, pickupLng: 78.37, dropLat: 17.43, dropLng: 78.38, totalFare: 288, updatedAt: DateTime.now(),
    ));
    await Future<void>.delayed(Duration.zero);
    expect(controller.activeDeliveryState.data?.status, 'DRIVER_ARRIVING');

    service.trip = {
      'id': 'ORD-1', 'status': 'CANCELLED', 'version': 5, 'totalFare': 288,
      'pickup': {'lat': 17.44, 'lng': 78.37}, 'drop': {'lat': 17.43, 'lng': 78.38},
    };
    await controller.refreshActiveDelivery();
    expect(controller.activeDeliveryState.data?.tripId, 'ORD-1');
    expect(controller.activeDeliveryState.data?.status, 'CANCELLED');
  });

  test('no active order means no lookup and no change', () async {
    final store = LocalTripProjectionStore();
    final controller = DriverPartnerController(driverService: _FakeService(store), projectionStore: store);
    await controller.refreshActiveDelivery();
    expect(controller.activeDeliveryState.data, isNull);
  });
}
