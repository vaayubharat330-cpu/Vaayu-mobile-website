/// Driver Partner Controller: manages UI view state for driver dashboard, offers, and active deliveries.
library driver_partner_controller;

import 'package:flutter/foundation.dart';

import 'dart:async';
import '../../core/network/api_client.dart';
import '../../core/projection/local_trip_projection.dart';
import '../../core/projection/projection_store.dart';
import '../../domain/driver/driver_models.dart';
import '../../domain/driver/driver_partner_service.dart';
import '../../domain/telemetry/driver_location_sender.dart';
import 'view_state.dart';
import '../../domain/maps/live_eta.dart';
import '../../domain/maps/map_service.dart';

class DriverPartnerController {
  final DriverPartnerService _driverService;
  final LocalTripProjectionStore _projectionStore;
  ViewState<DriverProfile> _profileState = ViewState.initial();
  ViewState<List<DriverOffer>> _offersState = ViewState.initial();
  ViewState<LocalTripProjection> _activeDeliveryState = ViewState.initial();
  final _profileStreamController = StreamController<ViewState<DriverProfile>>.broadcast();
  final _offersStreamController = StreamController<ViewState<List<DriverOffer>>>.broadcast();
  final _activeDeliveryStreamController = StreamController<ViewState<LocalTripProjection>>.broadcast();
  StreamSubscription? _projectionSubscription;
  String? _currentActiveOrderId;
  /// Shares the phone's GPS position while on duty; the server only offers orders to drivers it can locate.
  final DriverLocationSender? locationSender;

  DriverPartnerController({required DriverPartnerService driverService, required LocalTripProjectionStore projectionStore, this.locationSender}) : _driverService = driverService, _projectionStore = projectionStore {
    _projectionSubscription = _projectionStore.projectionsStream.listen(_onProjectionUpdated);
  }

  ApiClient get apiClient => _driverService.apiClient;

  /// Road route for the trip map. Null when it can't be worked out; the map then shows just the pins.
  Future<RouteLine?> routeBetween(double fromLat, double fromLng, double toLat, double toLng, {List<(double, double)> via = const []}) async {
    try {
      return await MapService(apiClient: _driverService.apiClient).route(fromLat, fromLng, toLat, toLng, via: via);
    } catch (_) {
      return null;
    }
  }

  /// Live arrival time for the order the driver is on.
  Future<LiveEta?> liveEta(String tripId) async {
    try {
      return await MapService(apiClient: _driverService.apiClient).liveEta(tripId);
    } catch (e) {
      debugPrint('VAAYU live-eta error: $e');
      return null;
    }
  }
  ViewState<DriverProfile> get profileState => _profileState;
  ViewState<List<DriverOffer>> get offersState => _offersState;
  ViewState<LocalTripProjection> get activeDeliveryState => _activeDeliveryState;
  String? get currentActiveOrderId => _currentActiveOrderId;
  bool get isOnline => _profileState.data?.status == 'ONLINE';
  Stream<ViewState<DriverProfile>> get profileStream => _profileStreamController.stream;
  Stream<ViewState<List<DriverOffer>>> get offersStream => _offersStreamController.stream;
  Stream<ViewState<LocalTripProjection>> get activeDeliveryStream => _activeDeliveryStreamController.stream;

  /// States in which the order belongs to this driver: accepted and not yet finished.
  static const Set<String> _driverOwnedStates = {'DRIVER_ACCEPTED', 'DRIVER_ARRIVING', 'DRIVER_AT_PICKUP', 'PICKUP_CONFIRMED', 'PICKED_UP', 'IN_TRANSIT', 'DRIVER_AT_DROPOFF', 'RETURNING_TO_SENDER'};

  void _onProjectionUpdated(LocalTripProjection projection) {
    // A trip becomes "my trip" only once accepted; an offer that timed out or a cancelled
    // order must not take over the dashboard and hide new offers.
    final adopt = _currentActiveOrderId == null && _driverOwnedStates.contains(projection.status.toUpperCase());
    if (adopt || projection.tripId == _currentActiveOrderId) {
      _currentActiveOrderId = projection.tripId;
      _activeDeliveryState = ViewState.success(projection);
      _activeDeliveryStreamController.add(_activeDeliveryState);
    }
  }

  /// Why the last duty change was refused, when the server gave a reason (shown to the driver).
  String? lastDutyError;

  Future<bool> setDutyStatus(String status, {String? driverId}) async {
    lastDutyError = null;
    try {
      final success = await _driverService.updateDutyStatus(status: status, driverId: driverId);
      if (success) {
        if (_profileState.data != null) {
          _profileState = ViewState.success(_profileState.data!.copyWith(status: status));
          _profileStreamController.add(_profileState);
        } else {
          await loadProfile(driverId: driverId);
        }
        await _syncLocationSharing();
      }
      return success;
    } on DutyStatusRejectedException catch (e) { lastDutyError = e.message; return false; }
    catch (_) { return false; }
  }

  Future<void> loadProfile({String? driverId}) async {
    _profileState = ViewState.loading(_profileState.data); _profileStreamController.add(_profileState);
    try { _profileState = ViewState.success(await _driverService.getProfile(driverId: driverId)); }
    catch (e) { _profileState = ViewState.failure(e.toString(), _profileState.data); }
    _profileStreamController.add(_profileState);
    await _syncLocationSharing();
  }

  Timer? _offerPoll;
  /// How often the offer list is re-checked while online. Offers are also pushed over the WebSocket;
  /// this catches any push that was missed (app in the background, connection dropped).
  Duration offerPollInterval = const Duration(seconds: 5);

  /// Stops the offer re-check (used on sign-out and in tests).
  void stopDutyTimers() { _offerPoll?.cancel(); _offerPoll = null; }

  /// On duty (online or on a trip): share location and keep checking for offers. Offline: stop both.
  Future<void> _syncLocationSharing() async {
    final profile = _profileState.data;
    if (profile == null || profile.id.isEmpty) return;
    final onDuty = profile.status == 'ONLINE' || profile.status == 'ON_TRIP' || profile.status == 'BUSY';
    if (onDuty) {
      _offerPoll ??= Timer.periodic(offerPollInterval, (_) { loadOffers(quiet: true); refreshActiveDelivery(); });
    } else {
      _offerPoll?.cancel();
      _offerPoll = null;
    }
    final sender = locationSender;
    if (sender == null) return;
    if (onDuty) {
      await sender.start(profile.id, currentTripId: () => _activeDeliveryState.data?.tripId, nextTarget: _nextTarget);
    } else if (sender.isRunning) {
      await sender.stop();
    }
  }

  /// The next place the driver is heading: the pickup before and at pickup (and when taking a parcel
  /// back), then the first stop not done yet, then the drop. Null when there is no active trip.
  (double, double)? _nextTarget() {
    final p = _activeDeliveryState.data;
    if (p == null) return null;
    final status = p.status.toUpperCase();
    if (status == 'DELIVERED' || status == 'COMPLETED' || status == 'CANCELLED' || status == 'FAILED') return null;
    final headingToPickup = status == 'DRIVER_ACCEPTED' || status == 'DRIVER_ARRIVING' || status == 'DRIVER_AT_PICKUP';
    if (headingToPickup) return (p.pickupLat, p.pickupLng);
    final open = p.stops.where((x) => !x.done);
    if (open.isNotEmpty) return (open.first.lat, open.first.lng);
    return (p.dropLat, p.dropLng);
  }

  /// When the offer list was last read from the server, and what came back. Shown under
  /// "Listening for offers" so a driver (and support) can see the phone is really checking.
  DateTime? lastOffersCheck;
  String lastOffersResult = '';

  Future<void> loadOffers({String? driverId, bool quiet = false}) async {
    if (!quiet) { _offersState = ViewState.loading(_offersState.data); _offersStreamController.add(_offersState); }
    try {
      final all = await _driverService.getOffers(driverId: driverId);
      lastOffersCheck = DateTime.now();
      lastOffersResult = all.isEmpty ? 'no offers' : '${all.length} offer${all.length == 1 ? '' : 's'}';
      final now = DateTime.now();
      _offersState = ViewState.success(all.where((o) => !_declined.contains(o.orderId) && o.expiresAt.isAfter(now)).toList());
      if (all.isNotEmpty) debugPrint('VAAYU offers: ${all.length} from server, ${_offersState.data!.length} shown');
    } catch (e) {
      debugPrint('VAAYU offers check failed: $e');
      lastOffersCheck = DateTime.now();
      lastOffersResult = 'check failed, trying again'; // the technical reason stays in the debug log above
      _offersState = ViewState.failure(e.toString(), _offersState.data);
    }
    _offersStreamController.add(_offersState);
  }

  /// Re-reads the active order from the server. Catches a change whose live push was missed (for
  /// example the customer cancelling while the connection was down), so a cancelled order does
  /// not stay on the driver's screen.
  Future<void> refreshActiveDelivery() async {
    final orderId = _currentActiveOrderId;
    if (orderId == null) return;
    try {
      final trip = await _driverService.getTrip(orderId);
      if (trip == null || _currentActiveOrderId != orderId) return;
      final snapshot = LocalTripProjection.fromServerTrip(trip, fallback: _projectionStore.getProjection(orderId));
      _projectionStore.applyAuthoritativeSnapshot(snapshot);
      if ((_activeDeliveryState.data?.status ?? '') != snapshot.status) {
        _activeDeliveryState = ViewState.success(_projectionStore.getProjection(orderId)?.status == snapshot.status ? _projectionStore.getProjection(orderId)! : snapshot);
        _activeDeliveryStreamController.add(_activeDeliveryState);
      }
    } catch (e) {
      debugPrint('VAAYU active order check failed: $e');
    }
  }

  final Set<String> _declined = {};

  /// Hides the offer at once and tells the server, which passes the order to the next driver.
  Future<void> declineOffer(String orderId) async {
    _declined.add(orderId);
    if (_offersState.data != null) {
      _offersState = ViewState.success(_offersState.data!.where((o) => o.orderId != orderId).toList());
      _offersStreamController.add(_offersState);
    }
    final driverId = _profileState.data?.profileId ?? _profileState.data?.id;
    if (driverId == null || driverId.isEmpty) return;
    try { await _driverService.declineOffer(orderId, driverId: driverId); } catch (_) {}
  }

  Future<bool> acceptOffer(String orderId) async {
    _activeDeliveryState = ViewState.loading(_activeDeliveryState.data); _activeDeliveryStreamController.add(_activeDeliveryState);
    try {
      await _driverService.acceptOffer(orderId);
      _currentActiveOrderId = orderId;
      if (_offersState.data != null) {
        _offersState = ViewState.success(_offersState.data!.where((o) => o.orderId != orderId).toList());
        _offersStreamController.add(_offersState);
      }
      final proj = _projectionStore.getProjection(orderId);
      if (proj != null) {
        _activeDeliveryState = ViewState.success(proj);
      } else {
        final fallback = LocalTripProjection(tripId: orderId, status: 'DRIVER_ACCEPTED', version: 2, pickupLat: 0, pickupLng: 0, dropLat: 0, dropLng: 0, totalFare: 0, updatedAt: DateTime.now());
        _projectionStore.applyAuthoritativeSnapshot(fallback);
        _activeDeliveryState = ViewState.success(fallback);
      }
      _activeDeliveryStreamController.add(_activeDeliveryState);
      return true;
    } catch (e) {
      // Too late, or another driver got it: say why, take the card away, and re-read the list so
      // the next offer (or this one, if the server offers it again) shows up at once.
      lastAcceptError = e is TransitionRejectedException ? e.message : 'This offer could not be accepted. It may have expired or gone to another driver.';
      if (_offersState.data != null) {
        _offersState = ViewState.success(_offersState.data!.where((o) => o.orderId != orderId).toList());
        _offersStreamController.add(_offersState);
      }
      _activeDeliveryState = ViewState.failure(e.toString(), _activeDeliveryState.data); _activeDeliveryStreamController.add(_activeDeliveryState);
      unawaited(loadOffers(quiet: true));
      return false;
    }
  }

  /// Why the last Accept failed, written for the driver.
  String? lastAcceptError;

  Future<bool> advanceState({required String action, String? otp, Map<String, dynamic>? proof, Map<String, dynamic>? metadata, String? reasonCode}) async {
    if (_currentActiveOrderId == null) return false;
    _activeDeliveryState = ViewState.loading(_activeDeliveryState.data); _activeDeliveryStreamController.add(_activeDeliveryState);
    try {
      await _driverService.submitTransition(orderId: _currentActiveOrderId!, action: action, otp: otp, proof: proof, metadata: metadata, reasonCode: reasonCode);
      final proj = _projectionStore.getProjection(_currentActiveOrderId!);
      if (proj != null) { _activeDeliveryState = ViewState.success(proj); _activeDeliveryStreamController.add(_activeDeliveryState); }
      return true;
    } catch (e) {
      _activeDeliveryState = ViewState.failure(e.toString(), _activeDeliveryState.data); _activeDeliveryStreamController.add(_activeDeliveryState); return false;
    }
  }

  /// Cancels the active order with a reason. Returns null on success, otherwise the message to show.
  /// Sends an SOS with the current order and the last GPS fix. Returns the message to show.
  Future<String> uploadProofPhoto(String imageDataUri) async {
    final id = _currentActiveOrderId;
    if (id == null) throw Exception('No active order.');
    return _driverService.uploadProofPhoto(id, imageDataUri);
  }

  Future<String> sendSos() async {
    final fix = locationSender?.latest;
    return _driverService.sendSos(tripId: _activeDeliveryState.data?.tripId, lat: fix?.lat, lng: fix?.lng);
  }

  Future<String?> cancelActiveDelivery(String reasonCode) async {
    final orderId = _currentActiveOrderId;
    if (orderId == null) return 'No active order.';
    try {
      await _driverService.driverCancel(orderId, reasonCode);
      _declined.add(orderId);
      clearActiveDelivery();
      unawaited(loadProfile());
      return null;
    } catch (e) {
      return e.toString();
    }
  }

  /// Forgets everything about the signed-in driver (used on sign-out).
  void resetForSignOut() {
    stopDutyTimers();
    _declined.clear();
    locationSender?.stop();
    _profileState = ViewState.initial(); _profileStreamController.add(_profileState);
    _offersState = ViewState.initial(); _offersStreamController.add(_offersState);
    clearActiveDelivery();
  }

  /// Leaves a finished or cancelled order and re-reads the duty status from the server, which
  /// puts the driver back ONLINE after a trip (the cached profile still says ON_TRIP).
  void finishActiveDelivery() { clearActiveDelivery(); unawaited(loadProfile()); }

  void clearActiveDelivery() { _currentActiveOrderId = null; _activeDeliveryState = ViewState.initial(); _activeDeliveryStreamController.add(_activeDeliveryState); }

  void dispose() { _offerPoll?.cancel(); _projectionSubscription?.cancel(); _profileStreamController.close(); _offersStreamController.close(); _activeDeliveryStreamController.close(); }
}
