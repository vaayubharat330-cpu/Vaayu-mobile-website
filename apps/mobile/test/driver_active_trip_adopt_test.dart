import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/persistence/local_persistence_service.dart';
import 'package:vaayu_mobile/core/projection/local_trip_projection.dart';
import 'package:vaayu_mobile/core/projection/projection_store.dart';
import 'package:vaayu_mobile/core/session/auth_contracts.dart';
import 'package:vaayu_mobile/domain/driver/driver_models.dart';
import 'package:vaayu_mobile/domain/driver/driver_partner_service.dart';
import 'package:vaayu_mobile/presentation/state/driver_partner_controller.dart';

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
  late DriverPartnerController controller;

  setUp(() {
    store = LocalTripProjectionStore();
    final service = DriverPartnerService(
      apiClient: ApiClient(baseUrl: 'http://127.0.0.1:1', tokenProvider: _NoToken(), idempotencyManager: IdempotencyManager()),
      projectionStore: store,
      persistenceService: InMemoryLocalPersistenceService(),
    );
    controller = DriverPartnerController(driverService: service, projectionStore: store);
  });

  test('an order the driver never accepted does not become the active trip', () async {
    store.applyUpdate(_trip('OLD', 'DRIVER_ASSIGNED', 2));
    store.applyUpdate(_trip('OLD', 'CANCELLED', 5));
    await Future<void>.delayed(Duration.zero);
    expect(controller.activeDeliveryState.data, isNull);
  });

  test('an accepted order becomes the active trip and its cancellation stays visible until dismissed', () async {
    store.applyUpdate(_trip('MINE', 'DRIVER_ACCEPTED', 3));
    await Future<void>.delayed(Duration.zero);
    expect(controller.activeDeliveryState.data?.tripId, 'MINE');

    store.applyUpdate(_trip('OTHER', 'IN_TRANSIT', 6));
    store.applyUpdate(_trip('MINE', 'CANCELLED', 4));
    await Future<void>.delayed(Duration.zero);
    expect(controller.activeDeliveryState.data?.tripId, 'MINE');
    expect(controller.activeDeliveryState.data?.status, 'CANCELLED');

    controller.clearActiveDelivery();
    expect(controller.activeDeliveryState.data, isNull);
  });

  test('the offer countdown uses the time left by the server, not the phone clock', () {
    final offer = DriverOffer.fromJson({
      'orderId': 'O1',
      // Phone clock 25 s ahead of the server: the absolute deadline already looks past.
      'offerExpiresAt': DateTime.now().subtract(const Duration(seconds: 5)).millisecondsSinceEpoch,
      'offerExpiresInMs': 20000,
    });
    final left = offer.expiresAt.difference(DateTime.now()).inSeconds;
    expect(left, inInclusiveRange(18, 20));
  });
}
