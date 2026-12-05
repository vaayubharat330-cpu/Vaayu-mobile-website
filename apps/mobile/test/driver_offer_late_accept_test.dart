import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/persistence/local_persistence_service.dart';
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

DriverOffer _offer(String id, Duration left) => DriverOffer(
      orderId: id, pickupLat: 17.45, pickupLng: 78.38, pickupAddress: 'Cyber Towers',
      dropLat: 17.36, dropLng: 78.47, dropAddress: 'Charminar', estimatedFare: 500, distanceKm: 18,
      expiresAt: DateTime.now().add(left),
    );

/// Serves [offers]; refuses Accept the way the server does once the offer has run out.
class _FakeService extends DriverPartnerService {
  List<DriverOffer> offers = [];
  int offerReads = 0;
  bool failOffers = false;
  _FakeService(LocalTripProjectionStore store)
      : super(
          apiClient: ApiClient(baseUrl: 'http://127.0.0.1:1', tokenProvider: _NoToken(), idempotencyManager: IdempotencyManager()),
          projectionStore: store,
          persistenceService: InMemoryLocalPersistenceService(),
        );
  @override
  Future<List<DriverOffer>> getOffers({String? driverId}) async {
    offerReads++;
    if (failOffers) throw Exception('offers check returned 429');
    return offers;
  }
  @override
  Future<Map<String, dynamic>> acceptOffer(String orderId, {String? idempotencyKey}) async =>
      throw const TransitionRejectedException(action: 'accept', statusCode: 403, code: 'OFFER_EXPIRED', message: 'This offer has expired.');
}

void main() {
  test('a refused Accept says why, removes the card and re-reads the offers', () async {
    final store = LocalTripProjectionStore();
    final service = _FakeService(store)..offers = [_offer('ORD-1', const Duration(seconds: 20))];
    final controller = DriverPartnerController(driverService: service, projectionStore: store);
    await controller.loadOffers(quiet: true);
    expect(controller.offersState.data!.map((o) => o.orderId), ['ORD-1']);

    service.offers = [];
    final reads = service.offerReads;
    expect(await controller.acceptOffer('ORD-1'), isFalse);
    await Future<void>.delayed(Duration.zero);
    expect(controller.lastAcceptError, 'This offer has expired.');
    expect(controller.offersState.data, isEmpty);
    expect(controller.activeDeliveryState.data, isNull);
    expect(service.offerReads, greaterThan(reads));
  });

  test('an offer whose time is already up is not shown', () async {
    final store = LocalTripProjectionStore();
    final service = _FakeService(store)
      ..offers = [_offer('OLD', const Duration(seconds: -1)), _offer('NEW', const Duration(seconds: 30))];
    final controller = DriverPartnerController(driverService: service, projectionStore: store);
    await controller.loadOffers(quiet: true);
    expect(controller.offersState.data!.map((o) => o.orderId), ['NEW']);
  });

  test('a failed check keeps the offer on screen and records the failure', () async {
    final store = LocalTripProjectionStore();
    final service = _FakeService(store)..offers = [_offer('ORD-2', const Duration(seconds: 30))];
    final controller = DriverPartnerController(driverService: service, projectionStore: store);
    await controller.loadOffers(quiet: true);
    service.failOffers = true;
    await controller.loadOffers(quiet: true);
    expect(controller.offersState.data!.map((o) => o.orderId), ['ORD-2']);
    expect(controller.lastOffersResult, startsWith('check failed'));
  });

  test('the server refusing a late Accept becomes a plain message for the driver', () {
    final e = TransitionRejectedException.fromResponse('accept', 403, {'success': false, 'error': {'code': 'FORBIDDEN_OBJECT_ACCESS', 'message': 'Unauthorized object-level access attempt (BOLA/IDOR protection)'}});
    expect(e.message, contains('Too late'));
    expect(e.message, isNot(contains('BOLA')));
  });
}
