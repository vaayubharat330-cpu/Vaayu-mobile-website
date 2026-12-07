/// Driver Partner Service: authoritative driver lifecycle transitions.
/// Interacts with backend /api/orders/* and /api/driver/* endpoints.
library driver_partner_service;

import '../../core/network/api_client.dart';
import '../../core/network/idempotency_manager.dart';
import '../../core/projection/local_trip_projection.dart';
import '../../core/projection/projection_store.dart';
import '../../core/persistence/local_persistence_service.dart';
import '../../core/persistence/pending_mutation.dart';
import 'driver_models.dart';

class DriverPartnerService {
  final ApiClient _apiClient;
  final LocalTripProjectionStore _projectionStore;
  final LocalPersistenceService _persistenceService;
  final IdempotencyManager _idempotencyManager;

  ApiClient get apiClient => _apiClient;

  DriverPartnerService({required ApiClient apiClient, required LocalTripProjectionStore projectionStore, required LocalPersistenceService persistenceService, IdempotencyManager? idempotencyManager})
      : _apiClient = apiClient,
        _projectionStore = projectionStore,
        _persistenceService = persistenceService,
        _idempotencyManager = idempotencyManager ?? IdempotencyManager();

  Future<DriverProfile> getProfile({String? driverId}) async {
    final path = driverId != null ? '/api/driver/profile?id=$driverId' : '/api/driver/profile';
    final response = await _apiClient.get(path);
    if (response.statusCode == 200 && response.data is Map<String, dynamic>) {
      final data = response.data as Map<String, dynamic>;
      // Trips this driver is in the middle of (accepted and not yet delivered). Putting them
      // in the projection store lets the dashboard reopen the active trip after an app restart.
      final activeTrips = data['activeTrips'];
      if (activeTrips is List) {
        for (final raw in activeTrips.whereType<Map>()) {
          final trip = Map<String, dynamic>.from(raw);
          final tripId = trip['id']?.toString() ?? trip['orderId']?.toString() ?? '';
          if (tripId.isEmpty) continue;
          _projectionStore.applyAuthoritativeSnapshot(
            LocalTripProjection.fromServerTrip(trip, fallback: _projectionStore.getProjection(tripId)),
          );
        }
      }
      return DriverProfile.fromJson(data);
    }
    throw Exception('Failed to fetch driver profile (${response.statusCode})');
  }

  Future<List<DriverOffer>> getOffers({String? driverId}) async {
    final path = driverId != null ? '/api/driver/offers?id=$driverId' : '/api/driver/offers';
    final response = await _apiClient.get(path);
    if (response.statusCode == 200 && response.data is Map<String, dynamic>) {
      final rawOffers = (response.data as Map<String, dynamic>)['offers'] as List<dynamic>? ?? [];
      return rawOffers.map((o) => DriverOffer.fromJson(o as Map<String, dynamic>)).toList();
    }
    // A refused or failed check is not "no offers": report it so the last good list stays on screen.
    throw Exception('offers check returned ${response.statusCode}');
  }

  Future<bool> updateDutyStatus({required String status, String? driverId}) async {
    final response = await _apiClient.post('/api/driver/update', body: {'status': status, if (driverId != null) 'driver_id': driverId});
    if (response.statusCode >= 200 && response.statusCode < 300) return response.data is! Map<String, dynamic> || (response.data as Map<String, dynamic>)['success'] == true;
    // A refusal the driver must act on (for example an account on hold) carries a message for them.
    final body = response.data;
    final err = body is Map ? body['error'] : null;
    final message = err is Map ? err['message']?.toString() : (err is String ? err : null);
    if (message != null && message.isNotEmpty) throw DutyStatusRejectedException(message);
    return false;
  }

  /// Raises an SOS with the VAAYU operations team. Returns the message to show the driver.
  Future<String> sendSos({String? tripId, double? lat, double? lng}) async {
    final response = await _apiClient.post('/api/safety/sos-trigger', body: {
      if (tripId != null) 'trip_id': tripId,
      if (lat != null && lng != null) 'lat': lat,
      if (lat != null && lng != null) 'lng': lng,
    });
    final data = response.data;
    if (response.statusCode >= 200 && response.statusCode < 300 && data is Map && data['success'] == true) {
      return (data['message'] ?? 'SOS sent to the VAAYU operations team.').toString();
    }
    final err = data is Map ? data['error'] : null;
    final msg = err is Map ? err['message']?.toString() : (err is String ? err : null);
    throw Exception(msg ?? 'SOS could not be sent. Call 112 for police or 108 for an ambulance.');
  }

  Future<Map<String, dynamic>> submitTransition({required String orderId, required String action, String? otp, Map<String, dynamic>? proof, Map<String, dynamic>? metadata, String? reasonCode, String? idempotencyKey}) async {
    final effKey = idempotencyKey ?? _idempotencyManager.getOrCreateKey(intentId: 'driver_${action}_${metadata?['stopId'] ?? ''}_$orderId');
    final payload = <String, dynamic>{'orderId': orderId, 'idempotencyKey': effKey, if (otp != null) 'otp': otp, if (proof != null) 'proof': proof, if (metadata != null) 'metadata': metadata, if (reasonCode != null) 'reasonCode': reasonCode};
    final pendingMutation = PendingMutation(intentId: effKey, idempotencyKey: effKey, tripId: orderId, operation: action, payload: payload, createdAt: DateTime.now());
    await _persistenceService.savePendingMutation(pendingMutation);
    try {
      final response = await _apiClient.post('/api/orders/$action', body: payload, idempotencyKey: effKey);
      if (response.statusCode >= 200 && response.statusCode < 300) {
        final data = response.data is Map<String, dynamic> ? response.data as Map<String, dynamic> : <String, dynamic>{};
        await _persistenceService.removePendingMutation(effKey);
        // The server returns the updated trip as `trip` (older builds used `order`).
        final tripMap = data['trip'] is Map ? data['trip'] : data['order'];
        if (tripMap is Map) {
          _projectionStore.applyAuthoritativeSnapshot(LocalTripProjection.fromServerTrip(
            Map<String, dynamic>.from(tripMap),
            fallback: _projectionStore.getProjection(orderId),
          ));
        }
        return data;
      }
      // A rejected step (wrong code, outside the geofence, wrong state) is final for this
      // attempt: drop the queued intent so it is not replayed, and surface the reason.
      await _persistenceService.removePendingMutation(effKey);
      throw TransitionRejectedException.fromResponse(action, response.statusCode, response.data);
    } catch (_) {
      rethrow;
    }
  }

  /// The server's current copy of an order this driver is on, or null when it can't be read.
  Future<Map<String, dynamic>?> getTrip(String orderId) async {
    final response = await _apiClient.get('/api/trips/${Uri.encodeComponent(orderId)}');
    final data = response.data;
    if (response.statusCode == 200 && data is Map && data['trip'] is Map) return Map<String, dynamic>.from(data['trip'] as Map);
    return null;
  }

  /// Driver cancels an accepted order with a reason. Valid reasons pass the order to another
  /// driver without penalty; the server decides any penalty or fee.
  /// Uploads the delivery photo (a JPEG data URI) and returns the server reference to send with completion.
  Future<String> uploadProofPhoto(String tripId, String imageDataUri) async {
    final response = await _apiClient.post('/api/trip/proof-photo', body: {'trip_id': tripId, 'image_data': imageDataUri});
    final data = response.data;
    if (response.isSuccess && data is Map && data['proofPhotoRef'] != null) return data['proofPhotoRef'].toString();
    final err = data is Map ? data['error'] : null;
    throw Exception((err is String ? err : null) ?? 'The delivery photo could not be uploaded. Try again, or continue without it.');
  }

  Future<Map<String, dynamic>> driverCancel(String orderId, String reasonCode) async {
    final response = await _apiClient.post('/api/orders/driver-cancel', body: {'orderId': orderId, 'reasonCode': reasonCode});
    if (response.statusCode >= 200 && response.statusCode < 300) {
      return response.data is Map ? Map<String, dynamic>.from(response.data as Map) : <String, dynamic>{};
    }
    throw TransitionRejectedException.fromResponse('driver-cancel', response.statusCode, response.data);
  }

  /// Tells the server the driver declined, so the order goes to the next driver straight away.
  Future<bool> declineOffer(String orderId, {required String driverId, String reason = 'Driver declined the offer'}) async {
    final response = await _apiClient.post('/api/dispatch/decline', body: {'orderId': orderId, 'driverId': driverId, 'reason': reason});
    return response.isSuccess;
  }

  Future<Map<String, dynamic>> acceptOffer(String orderId, {String? idempotencyKey}) => submitTransition(orderId: orderId, action: 'accept', idempotencyKey: idempotencyKey);
  Future<Map<String, dynamic>> startArriving(String orderId, {String? idempotencyKey}) => submitTransition(orderId: orderId, action: 'start-arriving', idempotencyKey: idempotencyKey);
  Future<Map<String, dynamic>> arrivedPickup(String orderId, {Map<String, dynamic>? metadata, String? idempotencyKey}) => submitTransition(orderId: orderId, action: 'arrived-pickup', metadata: metadata, idempotencyKey: idempotencyKey);
  Future<Map<String, dynamic>> confirmPickup(String orderId, String otp, {String? idempotencyKey}) => submitTransition(orderId: orderId, action: 'confirm-pickup', otp: otp, idempotencyKey: idempotencyKey);
  Future<Map<String, dynamic>> startTransit(String orderId, {String? idempotencyKey}) => submitTransition(orderId: orderId, action: 'start-transit', idempotencyKey: idempotencyKey);
  Future<Map<String, dynamic>> arrivedDropoff(String orderId, {Map<String, dynamic>? metadata, String? idempotencyKey}) => submitTransition(orderId: orderId, action: 'arrived-dropoff', metadata: metadata, idempotencyKey: idempotencyKey);
  Future<Map<String, dynamic>> completeTrip(String orderId, String otp, {Map<String, dynamic>? proof, String? idempotencyKey}) => submitTransition(orderId: orderId, action: 'complete', otp: otp, proof: proof, idempotencyKey: idempotencyKey);
}

/// A trip step the server refused. [message] is written for the driver.
class TransitionRejectedException implements Exception {
  final String action;
  final int statusCode;
  final String? code;
  final String message;

  const TransitionRejectedException({
    required this.action,
    required this.statusCode,
    required this.message,
    this.code,
  });

  factory TransitionRejectedException.fromResponse(String action, int statusCode, dynamic body) {
    String? code;
    String? serverMessage;
    if (body is Map) {
      final err = body['error'];
      if (err is Map) {
        code = err['code']?.toString();
        serverMessage = err['message']?.toString();
      } else if (err != null) {
        serverMessage = err.toString();
      }
    }
    String message;
    if (code == 'OTP_VERIFICATION_FAILED') {
      message = action == 'complete'
          ? 'Wrong delivery code. Ask the receiver to read it again from their VAAYU app or SMS.'
          : 'Wrong pickup code. Ask the sender to read it again from their VAAYU app.';
    } else if (action == 'accept' && (statusCode == 403 || statusCode == 409 || statusCode == 410)) {
      message = 'Too late: this offer has run out or gone to another driver. New offers will show here.';
    } else if (code == 'GEOFENCE_VALIDATION_FAILED') {
      message = serverMessage ?? 'You are not close enough to the location yet.';
    } else {
      message = serverMessage ?? 'Could not update the trip (error $statusCode). Try again.';
    }
    return TransitionRejectedException(action: action, statusCode: statusCode, code: code, message: message);
  }

  @override
  String toString() => message;
}

/// The server refused a duty change; [message] is written for the driver.
class DutyStatusRejectedException implements Exception {
  final String message;
  const DutyStatusRejectedException(this.message);
  @override
  String toString() => message;
}
