/// Customer Trip Service: authoritative customer operations.
/// Interacts directly with backend APIs via ApiClient.
/// Stores and projects active trips through LocalTripProjectionStore.
library customer_trip_service;

import '../../core/network/api_client.dart';
import '../../core/network/api_error.dart';
import '../../core/network/idempotency_manager.dart';
import '../../core/projection/local_trip_projection.dart';
import '../../core/projection/projection_store.dart';
import '../../core/persistence/local_persistence_service.dart';
import '../../core/persistence/pending_mutation.dart';
import 'customer_models.dart';
import '../maps/live_eta.dart';
import '../maps/map_service.dart';

class CustomerTripService {
  final ApiClient _apiClient;
  ApiClient get apiClient => _apiClient;
  final LocalTripProjectionStore _projectionStore;
  final LocalPersistenceService _persistenceService;
  final IdempotencyManager _idempotencyManager;

  CustomerTripService({
    required ApiClient apiClient,
    required LocalTripProjectionStore projectionStore,
    required LocalPersistenceService persistenceService,
    IdempotencyManager? idempotencyManager,
  })  : _apiClient = apiClient,
        _projectionStore = projectionStore,
        _persistenceService = persistenceService,
        _idempotencyManager = idempotencyManager ?? IdempotencyManager();

  /// Fetches authoritative fare estimation from the server.
  /// Customer pricing is NEVER calculated locally.
  Future<FareEstimateResult> getFareEstimate(TripEstimateRequest request) async {
    final response = await _apiClient.post(
      '/api/trips/estimate',
      body: request.toJson(),
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final data = response.data is Map<String, dynamic>
          ? response.data as Map<String, dynamic>
          : <String, dynamic>{};
      return FareEstimateResult.fromJson(data);
    } else {
      final errorMsg = apiErrorMessage(response.data, 'Could not get a fare right now. Please try again.');
      return FareEstimateResult(
        success: false,
        error: errorMsg,
      );
    }
  }

  /// Creates a trip booking with durable idempotency.
  /// Saves pending mutation intent prior to network flight.
  /// Updates local projection immediately upon authoritative response.
  Future<Map<String, dynamic>> createBooking(CreateBookingRequest request) async {
    final effKey = request.idempotencyKey.isNotEmpty
        ? request.idempotencyKey
        : _idempotencyManager.getOrCreateKey(intentId: 'create_trip_${_idempotencyManager.generateUuidV4()}');

    final effectiveRequest = request.idempotencyKey == effKey
        ? request
        : request.copyWith(idempotencyKey: effKey);
    final payload = effectiveRequest.toJson();

    // Record pending mutation intent for offline/recovery persistence
    final pendingMutation = PendingMutation(
      intentId: effKey,
      idempotencyKey: effKey,
      tripId: 'PENDING_ORDER',
      operation: 'create_trip',
      payload: payload,
      createdAt: DateTime.now(),
    );
    await _persistenceService.savePendingMutation(pendingMutation);

    try {
      final response = await _apiClient.post(
        '/api/trips/create',
        body: payload,
        idempotencyKey: effKey,
      );

      if (response.statusCode >= 200 && response.statusCode < 300) {
        final data = response.data is Map<String, dynamic>
            ? response.data as Map<String, dynamic>
            : <String, dynamic>{};
        final tripData = data['trip'] as Map<String, dynamic>? ?? data;
        final tripId = tripData['orderId']?.toString() ?? tripData['id']?.toString() ?? '';

        // Purge pending creation intent on success
        await _persistenceService.removePendingMutation(effKey);

        if (tripId.isNotEmpty) {
          // Keep the server's view of the trip, including the OTPs it chose to show
          // this customer (pickup OTP always; delivery OTP only if they are the receiver).
          final snapshot = LocalTripProjection.fromServerTrip(
            tripData,
            fallback: LocalTripProjection(
              tripId: tripId,
              status: 'CREATED',
              version: 1,
              pickupLat: request.pickupLat,
              pickupLng: request.pickupLng,
              dropLat: request.dropLat,
              dropLng: request.dropLng,
              pickupAddress: request.pickupAddress,
              dropAddress: request.dropAddress,
              receiverName: request.receiverName,
              receiverPhone: request.receiverPhone,
              totalFare: 0.0,
              updatedAt: DateTime.now(),
            ),
          );
          _projectionStore.applyAuthoritativeSnapshot(snapshot);
        }

        return data;
      } else {
        // 402: not enough wallet balance. The server's message says how much to add.
        throw ApiException.fromResponse(response.statusCode, response.data, 'Booking failed. Please try again.');
      }
    } catch (e) {
      // Intent remains in persistence if transient failure occurred
      rethrow;
    }
  }

  /// What cancelling now would cost (free window, late driver, fee up to Rs 100).
  /// How the driver search is going for a booking still waiting for one. Null if the check failed.
  Future<DriverSearchStatus?> getSearchStatus(String tripId) async {
    final response = await _apiClient.get('/api/orders/search-status', queryParameters: {'orderId': tripId});
    if (response.statusCode == 200 && response.data is Map) {
      return DriverSearchStatus.fromJson(Map<String, dynamic>.from(response.data as Map));
    }
    return null;
  }

  Future<Map<String, dynamic>> getCancelQuote(String tripId, {String? reasonCode}) async {
    final response = await _apiClient.get('/api/orders/cancel-quote', queryParameters: {
      'orderId': tripId,
      if (reasonCode != null) 'reasonCode': reasonCode,
    });
    if (response.statusCode >= 200 && response.statusCode < 300 && response.data is Map) {
      return Map<String, dynamic>.from(response.data as Map);
    }
    throw ApiException.fromResponse(response.statusCode, response.data, 'Could not check the cancellation fee.');
  }

  /// Raises an SOS for this order with the Vaayu operations team. Returns the message to show.
  Future<String> sendSos({required String tripId, double? lat, double? lng}) async {
    final response = await _apiClient.post('/api/safety/customer-sos', body: {
      'trip_id': tripId,
      if (lat != null && lng != null) 'lat': lat,
      if (lat != null && lng != null) 'lng': lng,
    });
    final data = response.data;
    if (response.isSuccess && data is Map && data['success'] == true) {
      return (data['message'] ?? 'SOS sent to the Vaayu operations team.').toString();
    }
    throw ApiException.fromResponse(response.statusCode, data, 'SOS could not be sent. Call 112 for police or 108 for an ambulance.');
  }

  /// Cancels an active trip with durable idempotency.
  Future<Map<String, dynamic>> cancelTrip({
    required String tripId,
    required String reason,
    String? reasonCode,
    String? idempotencyKey,
  }) async {
    final effKey = idempotencyKey ?? _idempotencyManager.getOrCreateKey(intentId: 'cancel_$tripId');

    final response = await _apiClient.post(
      '/api/orders/cancel',
      body: {
        'orderId': tripId,
        'reason': reason,
        if (reasonCode != null) 'reasonCode': reasonCode,
        'idempotencyKey': effKey,
      },
      idempotencyKey: effKey,
    );

    if (response.statusCode >= 200 && response.statusCode < 300) {
      final data = response.data is Map<String, dynamic>
          ? response.data as Map<String, dynamic>
          : <String, dynamic>{};
      final tripMap = data['trip'] is Map ? data['trip'] : data['order'];
      if (tripMap is Map) {
        _projectionStore.applyAuthoritativeSnapshot(LocalTripProjection.fromServerTrip(
          Map<String, dynamic>.from(tripMap),
          fallback: _projectionStore.getProjection(tripId),
        ));
      }
      return data;
    } else {
      throw ApiException.fromResponse(response.statusCode, response.data, 'Could not cancel the trip.');
    }
  }

  /// Refreshes the authoritative trip (status, driver, ETA, and this viewer's OTPs).
  Future<LocalTripProjection?> trackTrip(String tripId) async {
    final response = await _apiClient.get('/api/trips/${Uri.encodeComponent(tripId)}');
    if (response.statusCode == 200 && response.data is Map<String, dynamic>) {
      final data = response.data as Map<String, dynamic>;
      final trip = data['trip'];
      if (trip is Map) {
        final eta = data['liveEta'] is Map ? data['liveEta'] as Map : null;
        final snapshot = LocalTripProjection.fromServerTrip(
          Map<String, dynamic>.from(trip),
          fallback: _projectionStore.getProjection(tripId),
          etaMinutes: (eta?['etaMinutes'] as num?)?.round(),
        );
        _projectionStore.applyAuthoritativeSnapshot(snapshot);
        return _projectionStore.getProjection(tripId) ?? snapshot;
      }
    }
    return _projectionStore.getProjection(tripId);
  }

  /// Parcels other people booked to the signed-in user's phone number.
  /// [activeOnly] = true lists deliveries still on the way; false lists finished ones.
  Future<List<IncomingDelivery>> fetchIncomingDeliveries({bool activeOnly = true}) async {
    final response = await _apiClient.get(
      '/api/customer/incoming-deliveries',
      queryParameters: {'status': activeOnly ? 'ACTIVE' : 'COMPLETED'},
    );
    if (response.statusCode >= 200 && response.statusCode < 300 && response.data is Map) {
      final list = (response.data as Map)['deliveries'];
      if (list is List) {
        return list
            .whereType<Map>()
            .map((m) => IncomingDelivery.fromJson(Map<String, dynamic>.from(m)))
            .toList();
      }
      return const [];
    }
    throw ApiException.fromResponse(response.statusCode, response.data, 'Could not load incoming deliveries.');
  }

  /// The signed-in customer's own bookings. [status] is ACTIVE, COMPLETED or CANCELLED.
  Future<List<TripHistoryItem>> fetchTripHistory({required String status}) async {
    final response = await _apiClient.get('/api/trips/history', queryParameters: {'status': status});
    if (response.isSuccess && response.data is Map) {
      final list = (response.data as Map)['trips'];
      if (list is List) {
        final items = list
            .whereType<Map>()
            .map((m) => TripHistoryItem.fromJson(Map<String, dynamic>.from(m)))
            .toList();
        items.sort((a, b) => (b.createdAt ?? DateTime(0)).compareTo(a.createdAt ?? DateTime(0)));
        return items;
      }
      return const [];
    }
    throw ApiException.fromResponse(response.statusCode, response.data, 'Could not load your orders.');
  }

  late final MapService maps = MapService(apiClient: _apiClient);

  /// The road route between two points, or null if none could be worked out.
  Future<RouteLine?> routeBetween(double fromLat, double fromLng, double toLat, double toLng, {String? vehicleId, List<(double, double)> via = const []}) =>
      maps.route(fromLat, fromLng, toLat, toLng, vehicleId: vehicleId, via: via);

  /// The address at a point the customer pinned on the map.
  Future<PlaceResult?> addressAt(double lat, double lng) => maps.addressAt(lat, lng);
  Future<LiveEta?> liveEta(String tripId) => maps.liveEta(tripId);
  Future<List<NearbyVehicle>> nearbyVehicles(double lat, double lng, {String? vehicleId}) => maps.nearbyVehicles(lat, lng, vehicleId: vehicleId);
  Future<List<SavedPlace>> savedPlaces() => maps.savedPlaces();
  Future<List<SavedPlace>> recentPlaces() => maps.recentPlaces();
  Future<List<SavedPlace>> savePlace(String label, String address, double lat, double lng) => maps.savePlace(label, address, lat, lng);
  Future<List<SavedPlace>> deletePlace(String id) => maps.deletePlace(id);

  /// Address search on the server. Returns an empty list for queries under 2 characters.
  Future<List<PlaceResult>> searchPlaces(String query, {double? nearLat, double? nearLng}) async {
    final q = query.trim();
    if (q.length < 2) return const [];
    final response = await _apiClient.get('/api/geocoding/search', queryParameters: {
      'suggest': '1',
      'q': q,
      if (nearLat != null) 'refLat': nearLat.toString(),
      if (nearLng != null) 'refLng': nearLng.toString(),
    });
    if (response.isSuccess && response.data is Map) {
      final list = (response.data as Map)['results'];
      if (list is List) {
        return list
            .whereType<Map>()
            .map((m) => PlaceResult.fromJson(Map<String, dynamic>.from(m), resolver: (p) => _resolvePlace(p, nearLat, nearLng)))
            .whereType<PlaceResult>()
            .toList();
      }
      return const [];
    }
    throw ApiException.fromResponse(response.statusCode, response.data, 'Could not search addresses right now.');
  }

  /// The exact point of a tapped Google suggestion. Throws with the server's message at the Google test limit.
  Future<PlaceResult?> _resolvePlace(PlaceResult p, double? nearLat, double? nearLng) async {
    final response = await _apiClient.get('/api/geocoding/place', queryParameters: {
      'placeId': p.placeId ?? '',
      if (nearLat != null) 'refLat': nearLat.toString(),
      if (nearLng != null) 'refLng': nearLng.toString(),
    });
    if (response.isSuccess && response.data is Map && (response.data as Map)['place'] is Map) {
      return PlaceResult.fromJson(Map<String, dynamic>.from((response.data as Map)['place'] as Map));
    }
    throw ApiException.fromResponse(response.statusCode, response.data, 'Could not get this place right now.');
  }

  /// The vehicle types the server offers, in the server's order.
  Future<List<VehicleOption>> fetchVehicles() async {
    final response = await _apiClient.get('/api/vehicles');
    if (response.isSuccess && response.data is Map) {
      final list = (response.data as Map)['vehicles'];
      if (list is List) {
        return list
            .whereType<Map>()
            .map((m) => VehicleOption.fromJson(Map<String, dynamic>.from(m)))
            .whereType<VehicleOption>()
            .toList();
      }
    }
    throw ApiException.fromResponse(response.statusCode, response.data, 'Could not load vehicle types.');
  }
}
