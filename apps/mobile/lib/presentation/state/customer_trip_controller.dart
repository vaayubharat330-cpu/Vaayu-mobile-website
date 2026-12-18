/// Customer Trip Controller: manages UI state for customer booking and active tracking.
/// Binds strictly to CustomerTripService and LocalTripProjectionStore.
/// Does NOT contain any pricing or state transition logic.
library customer_trip_controller;

import '../../core/network/api_client.dart';
import 'dart:async';
import 'package:flutter/foundation.dart';
import '../../core/projection/local_trip_projection.dart';
import '../../core/projection/projection_store.dart';
import '../../domain/customer/customer_models.dart';
import '../../domain/customer/offers_service.dart';
import '../../domain/maps/live_eta.dart';
import '../../domain/maps/map_service.dart';
import '../../domain/customer/customer_trip_service.dart';
import 'view_state.dart';
import '../common/widgets/cancel_order_sheet.dart';

class CustomerTripController {
  final CustomerTripService _tripService;
  final LocalTripProjectionStore _projectionStore;

  ViewState<FareEstimateResult> _estimateState = ViewState.initial();
  ViewState<LocalTripProjection> _activeTripState = ViewState.initial();

  final _estimateStreamController = StreamController<ViewState<FareEstimateResult>>.broadcast();
  final _activeTripStreamController = StreamController<ViewState<LocalTripProjection>>.broadcast();

  StreamSubscription? _projectionSubscription;
  String? _currentTrackedTripId;
  Timer? _tripPoll;
  /// How often a booking in progress is re-read from the server. Live updates also arrive over the
  /// WebSocket; this catches anything missed, such as the server cancelling when no driver was found.
  Duration tripPollInterval = const Duration(seconds: 5);
  /// Orders the server listed as in progress at launch; null until that list has been read.
  Set<String>? _serverActiveIds;
  static const _finished = {'DELIVERED', 'CANCELLED', 'FAILED', 'COMPLETED'};

  void _keepTripFresh() {
    if (_tripPoll != null) return;
    _tripPoll = Timer.periodic(tripPollInterval, (_) {
      final status = _activeTripState.data?.status;
      if (_currentTrackedTripId == null || (status != null && _finished.contains(status))) {
        stopTripRefresh();
        return;
      }
      refreshActiveTrip().then((_) => refreshSearchStatus());
    });
  }

  /// Stops re-reading the booking (finished, dismissed, signed out, or tests).
  void stopTripRefresh() { _tripPoll?.cancel(); _tripPoll = null; }

  CustomerTripController({
    required CustomerTripService tripService,
    required LocalTripProjectionStore projectionStore,
  })  : _tripService = tripService,
        _projectionStore = projectionStore {
    // Listen to projection changes to update active trip view reactively
    _projectionSubscription = _projectionStore.projectionsStream.listen(_onProjectionUpdated);
  }

  ApiClient get apiClient => _tripService.apiClient;
  ViewState<FareEstimateResult> get estimateState => _estimateState;
  ViewState<LocalTripProjection> get activeTripState => _activeTripState;

  Stream<ViewState<FareEstimateResult>> get estimateStream => _estimateStreamController.stream;
  Stream<ViewState<LocalTripProjection>> get activeTripStream => _activeTripStreamController.stream;

  void _onProjectionUpdated(LocalTripProjection projection) {
    // With nothing tracked, a late update for a finished order (after the customer dismissed it)
    // must not bring that order back over the booking form.
    // After launch the server's list of orders in progress is known: an old order that is no longer on it
    // (kept in the phone's local store) must not come back as "Finding a driver".
    final adopt = _currentTrackedTripId == null &&
        !_finished.contains(projection.status.toUpperCase()) &&
        (_serverActiveIds == null || _serverActiveIds!.contains(projection.tripId));
    if (adopt || projection.tripId == _currentTrackedTripId) {
      _currentTrackedTripId = projection.tripId;
      _activeTripState = ViewState.success(projection);
      _activeTripStreamController.add(_activeTripState);
    }
  }

  /// Partner offers for the strip above the booking form. Empty when there are none or the server cannot say.
  Future<List<Offer>> activeOffers() => OffersService(apiClient: apiClient).active();
  void offerOpened(Offer offer) => unawaited(OffersService(apiClient: apiClient).clicked(offer.id));

  /// Address search for the pickup and drop fields.
  Future<List<PlaceResult>> searchPlaces(String query, {double? nearLat, double? nearLng}) =>
      _tripService.searchPlaces(query, nearLat: nearLat, nearLng: nearLng);

  /// Road route for the map. Null when it can't be worked out; the map then shows just the pins.
  Future<RouteLine?> routeBetween(double fromLat, double fromLng, double toLat, double toLng, {String? vehicleId, List<(double, double)> via = const []}) async {
    try {
      return await _tripService.routeBetween(fromLat, fromLng, toLat, toLng, vehicleId: vehicleId, via: via);
    } catch (_) {
      return null;
    }
  }

  /// The address under a pin on the map.
  Future<PlaceResult?> addressAt(double lat, double lng) => _tripService.addressAt(lat, lng);

  /// Live arrival time for an order. Null when the server cannot say right now.
  Future<LiveEta?> liveEta(String tripId) async {
    try {
      return await _tripService.liveEta(tripId);
    } catch (_) {
      return null;
    }
  }

  /// Free vehicles near a point, for the map. Empty on any failure: the map simply shows none.
  Future<List<NearbyVehicle>> nearbyVehicles(double lat, double lng, {String? vehicleId}) async {
    try {
      return await _tripService.nearbyVehicles(lat, lng, vehicleId: vehicleId);
    } catch (_) {
      return const [];
    }
  }

  Future<List<SavedPlace>> savedPlaces() async {
    try {
      return await _tripService.savedPlaces();
    } catch (_) {
      return const [];
    }
  }

  Future<List<SavedPlace>> recentPlaces() async {
    try {
      return await _tripService.recentPlaces();
    } catch (_) {
      return const [];
    }
  }

  /// Saves a place; throws with the reason when it cannot.
  Future<List<SavedPlace>> savePlace(String label, String address, double lat, double lng) => _tripService.savePlace(label, address, lat, lng);
  Future<List<SavedPlace>> deletePlace(String id) => _tripService.deletePlace(id);

  /// Vehicle types the server offers.
  Future<List<VehicleOption>> loadVehicles() => _tripService.fetchVehicles();

  /// Solicits authoritative fare estimate from backend.
  /// Forgets the last price, e.g. when a new booking starts with empty addresses.
  void clearEstimate() { _estimateState = ViewState.initial(); _estimateStreamController.add(_estimateState); }

  Future<void> requestEstimate(TripEstimateRequest request) async {
    _estimateState = ViewState.loading(_estimateState.data);
    _estimateStreamController.add(_estimateState);

    try {
      final result = await _tripService.getFareEstimate(request);
      if (result.success) {
        _estimateState = ViewState.success(result);
      } else {
        _estimateState = ViewState.failure(result.error ?? 'Unable to estimate fare', _estimateState.data);
      }
    } catch (e) {
      _estimateState = ViewState.failure(e.toString(), _estimateState.data);
    }
    _estimateStreamController.add(_estimateState);
  }

  /// Dispatches booking creation intent with durable idempotency.
  Future<bool> bookTrip(CreateBookingRequest request) async {
    _activeTripState = ViewState.loading(_activeTripState.data);
    _activeTripStreamController.add(_activeTripState);

    try {
      final response = await _tripService.createBooking(request);
      final tripData = response['trip'] as Map<String, dynamic>? ?? response;
      final tripId = tripData['orderId']?.toString() ?? tripData['id']?.toString() ?? '';

      if (tripId.isNotEmpty) {
        _serverActiveIds?.add(tripId);
        _currentTrackedTripId = tripId;
        _keepTripFresh();
        unawaited(refreshSearchStatus());
        final proj = _projectionStore.getProjection(tripId);
        if (proj != null) {
          _activeTripState = ViewState.success(proj);
          _activeTripStreamController.add(_activeTripState);
        }
      }
      return true;
    } catch (e) {
      _activeTripState = ViewState.failure(e.toString(), _activeTripState.data);
      _activeTripStreamController.add(_activeTripState);
      return false;
    }
  }

  /// Message from the last failed cancel (for example "cannot cancel after pickup").
  String? lastCancelError;

  /// Fee preview for cancelling the tracked order with [reasonCode].
  Future<CancelQuote?> cancelQuote(String reasonCode) async {
    final tripId = _currentTrackedTripId;
    if (tripId == null) return null;
    return CancelQuote.fromJson(await _tripService.getCancelQuote(tripId, reasonCode: reasonCode));
  }

  /// Cancels currently tracked active trip.
  /// Sends an SOS for the active order. Returns the message to show.
  Future<String> sendSos() async {
    final tripId = _activeTripState.data?.tripId;
    if (tripId == null || tripId.isEmpty) throw Exception('No active order. For an emergency call 112.');
    return _tripService.sendSos(tripId: tripId);
  }

  Future<bool> cancelActiveTrip(String reason, {String? reasonCode}) async {
    lastCancelError = null;
    if (_currentTrackedTripId == null) return false;

    _activeTripState = ViewState.loading(_activeTripState.data);
    _activeTripStreamController.add(_activeTripState);

    try {
      await _tripService.cancelTrip(tripId: _currentTrackedTripId!, reason: reason, reasonCode: reasonCode);
      return true;
    } catch (e) {
      lastCancelError = e.toString();
      _activeTripState = ViewState.failure(e.toString(), _activeTripState.data);
      _activeTripStreamController.add(_activeTripState);
      return false;
    }
  }

  /// Pulls the latest trip from the server (status, driver, ETA, and the codes this
  /// user is allowed to see). Used on screen open and pull-to-refresh.
  /// How the driver search is going, while the booking waits for one (null otherwise).
  final ValueNotifier<DriverSearchStatus?> searchStatus = ValueNotifier<DriverSearchStatus?>(null);
  static const _searchingStates = {'CREATED', 'REQUESTED', 'SEARCHING', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED'};

  /// Re-reads the search status if the booking is still waiting for a driver; clears it otherwise.
  Future<void> refreshSearchStatus() async {
    final tripId = _currentTrackedTripId;
    final status = _activeTripState.data?.status.toUpperCase();
    if (tripId == null || status == null || !_searchingStates.contains(status)) { searchStatus.value = null; return; }
    try {
      final latest = await _tripService.getSearchStatus(tripId);
      if (tripId != _currentTrackedTripId) return;
      if (latest != null) searchStatus.value = latest.searching ? latest : null;
    } catch (_) {
      // Keep the last status; the next check tries again.
    }
  }

  Future<void> refreshActiveTrip() async {
    final tripId = _currentTrackedTripId;
    if (tripId == null) return;
    try {
      final latest = await _tripService.trackTrip(tripId);
      if (latest != null && latest.tripId == _currentTrackedTripId) {
        _activeTripState = ViewState.success(latest);
        _activeTripStreamController.add(_activeTripState);
      }
    } catch (_) {
      // Keep showing the last known state; live updates will catch up.
    }
  }

  /// Parcels other people are sending to this user's phone number.
  Future<List<IncomingDelivery>> loadIncomingDeliveries({bool activeOnly = true}) {
    return _tripService.fetchIncomingDeliveries(activeOnly: activeOnly);
  }

  /// The customer's own bookings, newest first. [status] is ACTIVE, COMPLETED or CANCELLED.
  Future<List<TripHistoryItem>> loadTripHistory({required String status}) {
    return _tripService.fetchTripHistory(status: status);
  }

  /// Starts following [tripId] on the home screen (used when reopening an order).
  Future<void> resumeTrip(String tripId) async {
    _currentTrackedTripId = tripId;
    _keepTripFresh();
    unawaited(refreshSearchStatus());
    final cached = _projectionStore.getProjection(tripId);
    if (cached != null) {
      _activeTripState = ViewState.success(cached);
      _activeTripStreamController.add(_activeTripState);
    }
    await refreshActiveTrip();
  }

  /// On app launch, picks up a booking that is still in progress so the customer
  /// lands back on its live tracking instead of an empty booking form.
  Future<String?> restoreActiveTrip() async {
    try {
      final active = await _tripService.fetchTripHistory(status: 'ACTIVE');
      _serverActiveIds = active.map((t) => t.tripId).toSet();
      final tracked = _currentTrackedTripId;
      if (tracked != null && _serverActiveIds!.contains(tracked)) return tracked;
      // What the phone was showing is no longer in progress on the server (cancelled, expired or finished
      // while the app was closed): drop it instead of showing a search that never ends.
      if (tracked != null) clearActiveTrip();
      if (active.isEmpty) return null;
      await resumeTrip(active.first.tripId);
      return active.first.tripId;
    } catch (_) {
      return _currentTrackedTripId;
    }
  }

  /// Forgets the signed-in customer's estimate and tracked trip (used on sign-out).
  void resetForSignOut() {
    _estimateState = ViewState.initial();
    _estimateStreamController.add(_estimateState);
    clearActiveTrip();
  }

  /// Clears active tracking state upon completion or dismissal.
  void clearActiveTrip() {
    stopTripRefresh();
    _currentTrackedTripId = null;
    _activeTripState = ViewState.initial();
    _activeTripStreamController.add(_activeTripState);
  }

  void dispose() {
    stopTripRefresh();
    _projectionSubscription?.cancel();
    _estimateStreamController.close();
    _activeTripStreamController.close();
  }
}
