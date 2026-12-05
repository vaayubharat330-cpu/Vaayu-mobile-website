import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/persistence/local_persistence_service.dart';
import 'package:vaayu_mobile/core/projection/local_trip_projection.dart';
import 'package:vaayu_mobile/core/projection/projection_store.dart';
import 'package:vaayu_mobile/core/session/auth_contracts.dart';
import 'package:vaayu_mobile/domain/customer/customer_trip_service.dart';
import 'package:vaayu_mobile/presentation/state/customer_trip_controller.dart';

class _NoToken implements ITokenProvider {
  @override
  Future<String> getValidToken() async => '';
  @override
  Future<String> refreshToken() async => '';
}

LocalTripProjection _trip(String id, String status, int version) => LocalTripProjection(
      tripId: id, status: status, version: version,
      pickupLat: 17.44, pickupLng: 78.37, dropLat: 17.43, dropLng: 78.38, totalFare: 319, updatedAt: DateTime.now(),
    );

void main() {
  late LocalTripProjectionStore store;
  late CustomerTripController controller;

  setUp(() {
    store = LocalTripProjectionStore();
    final service = CustomerTripService(
      apiClient: ApiClient(baseUrl: 'http://127.0.0.1:1', tokenProvider: _NoToken(), idempotencyManager: IdempotencyManager()),
      projectionStore: store,
      persistenceService: InMemoryLocalPersistenceService(),
    );
    controller = CustomerTripController(tripService: service, projectionStore: store);
  });
  tearDown(() => controller.dispose());

  test('a dismissed delivered order does not come back on a late update', () async {
    store.applyUpdate(_trip('A', 'IN_TRANSIT', 5));
    await Future<void>.delayed(Duration.zero);
    expect(controller.activeTripState.data?.tripId, 'A');
    store.applyUpdate(_trip('A', 'DELIVERED', 7));
    await Future<void>.delayed(Duration.zero);
    expect(controller.activeTripState.data?.status, 'DELIVERED');

    controller.clearActiveTrip();
    store.applyUpdate(_trip('A', 'DELIVERED', 8));
    await Future<void>.delayed(Duration.zero);
    expect(controller.activeTripState.data, isNull);
  });

  test('the tracked order keeps its place when another order updates', () async {
    store.applyUpdate(_trip('MINE', 'SEARCHING_DRIVER', 2));
    store.applyUpdate(_trip('OTHER', 'IN_TRANSIT', 4));
    await Future<void>.delayed(Duration.zero);
    expect(controller.activeTripState.data?.tripId, 'MINE');
  });

  test('cancelling without a tracked order does nothing', () async {
    expect(await controller.cancelActiveTrip('changed my mind'), isFalse);
  });
}
