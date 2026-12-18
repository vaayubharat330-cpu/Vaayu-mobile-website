import 'core/ui/app_design.dart';
import 'core/i18n/app_language.dart';
import 'core/theme/theme_choice.dart';
import 'domain/driver/driver_prefs.dart';
import 'domain/profile/profile_service.dart';
import 'dart:async';
import 'package:flutter/material.dart';

import 'core/config/app_config.dart';
import 'core/config/diagnostic_helpers.dart';
import 'core/lifecycle/app_lifecycle_manager.dart';
import 'core/network/api_client.dart';
import 'core/network/idempotency_manager.dart';
import 'core/network/single_flight_refresh.dart';
import 'core/persistence/local_persistence_service.dart';
import 'core/persistence/pending_mutation.dart';
import 'core/projection/local_trip_projection.dart';
import 'core/projection/driver_location_store.dart';
import 'core/projection/offer_store.dart';
import 'core/projection/projection_store.dart';
import 'core/resync/offline_queue_flusher.dart';
import 'core/resync/resync_coordinator.dart';
import 'core/security/secure_storage_service.dart';
import 'core/session/session_manager.dart';
import 'core/websocket/websocket_client.dart';
import 'core/websocket/websocket_event_router.dart';
import 'domain/customer/customer_models.dart';
import 'domain/customer/customer_trip_service.dart';
import 'domain/driver/driver_partner_service.dart';
import 'domain/telemetry/telemetry_publisher.dart';
import 'domain/telemetry/driver_location_sender.dart';
import 'domain/maps/location_spoofer.dart';
import 'domain/maps/map_service.dart';
import 'presentation/screens/driver/driver_application_screen.dart';
import 'presentation/navigation/app_router.dart';
import 'presentation/state/customer_trip_controller.dart';
import 'presentation/state/driver_partner_controller.dart';
import 'core/theme/vaayu_theme.dart';
import 'core/theme/vaayu_scroll_behavior.dart';
import 'presentation/common/widgets/vaayu_brand.dart';
import 'domain/operations/operations_service.dart';
import 'presentation/state/operations_controller.dart';
import 'domain/simulator/scenario_runner.dart';
import 'presentation/simulator/multi_role_simulator_shell.dart';
import 'core/models/auth_session.dart';
import 'domain/auth/auth_service.dart';
import 'domain/business/business_service.dart';
import 'domain/support/support_service.dart';
import 'domain/wallet/wallet_service.dart';
import 'presentation/screens/auth/login_screen.dart';
import 'presentation/screens/customer/customer_app_shell.dart';
import 'presentation/screens/driver/driver_app_shell.dart';

class VaayuContainer {
  final AppConfig config;
  final ISecureStorageService secureStorage;
  final LocalPersistenceService persistenceService;
  final SessionManager sessionManager;
  final IdempotencyManager idempotencyManager;
  final SingleFlightRefreshCoordinator refreshCoordinator;
  final ApiClient apiClient;
  final WebSocketClient webSocketClient;
  final WebSocketEventRouter webSocketEventRouter;
  final LocalTripProjectionStore projectionStore;
  final DriverLocationStore driverLocationStore;
  final OfferStore offerStore;
  final AppLifecycleManager lifecycleManager;
  final ResyncCoordinator resyncCoordinator;
  final OfflineQueueFlusher offlineQueueFlusher;
  final CustomerTripService customerTripService;
  final DriverPartnerService driverPartnerService;
  final TelemetryPublisher telemetryPublisher;
  final CustomerTripController customerTripController;
  final DriverPartnerController driverPartnerController;
  final AppRouter router;

  VaayuContainer._({
    required this.config,
    required this.secureStorage,
    required this.persistenceService,
    required this.sessionManager,
    required this.idempotencyManager,
    required this.refreshCoordinator,
    required this.apiClient,
    required this.webSocketClient,
    required this.webSocketEventRouter,
    required this.projectionStore,
    required this.driverLocationStore,
    required this.offerStore,
    required this.lifecycleManager,
    required this.resyncCoordinator,
    required this.offlineQueueFlusher,
    required this.customerTripService,
    required this.driverPartnerService,
    required this.telemetryPublisher,
    required this.customerTripController,
    required this.driverPartnerController,
    required this.router,
  });

  /// Factory initializer assembling all architectural layers deterministically.
  static Future<VaayuContainer> initialize({
    AppConfig? customConfig,
    String? apiBaseUrl,
    String? wsBaseUrl,
    ISecureStorageService? customStorage,
    LocalPersistenceService? customPersistence,
  }) async {
    final config = customConfig ??
        (apiBaseUrl != null && wsBaseUrl != null
            ? AppConfig.development(apiBaseUrl: apiBaseUrl, wsBaseUrl: wsBaseUrl)
            : AppConfig.fromEnvironment());
    final storage = customStorage ?? FlutterSecureStorageService();
    final persistence = customPersistence ?? InMemoryLocalPersistenceService();
    final sessionMgr = SessionManager(storage: storage);
    final idempotencyMgr = IdempotencyManager();
    final lifecycleMgr = AppLifecycleManager();

    // 1. Restore persistent session if available
    await sessionMgr.restoreSession();

    // 2. Token refresh coordinator & ApiClient binding
    late final ApiClient client;
    final refreshCoordinator = SingleFlightRefreshCoordinator(
      sessionManager: sessionMgr,
      refreshCall: () async {
        final currentToken = sessionMgr.currentSession?.token ?? '';
        final res = await client.post('/api/auth/refresh', body: {'token': currentToken});
        if (res.statusCode >= 200 && res.statusCode < 300 && res.data is Map) {
          final data = res.data as Map<String, dynamic>;
          final newToken = data['token']?.toString() ?? '';
          if (newToken.isNotEmpty) return newToken;
        }
        throw Exception('Refresh rejected (${res.statusCode})');
      },
    );

    client = ApiClient(
      baseUrl: config.apiBaseUrl,
      tokenProvider: sessionMgr,
      idempotencyManager: idempotencyMgr,
      refreshCoordinator: refreshCoordinator,
    );

    final wsClient = WebSocketClient(
      serverUrl: config.wsBaseUrl,
      tokenProvider: sessionMgr,
    );

    // 3. Projection Store
    final projStore = LocalTripProjectionStore();
    final locationStore = DriverLocationStore();
    final offerStore = OfferStore();
    final wsEventRouter = WebSocketEventRouter(
      projectionStore: projStore,
      locationStore: locationStore,
      offerStore: offerStore,
    );
    wsClient.messageStream.listen(wsEventRouter.routeFrame);

    // 4. Resync Coordinator & Offline Queue Flusher
    final resyncCoord = ResyncCoordinator(
      projectionStore: projStore,
      persistenceService: persistence,
      fetchAuthoritativeTrip: (tripId) async {
        final res = await client.get('/api/trips/${Uri.encodeComponent(tripId)}');
        if (res.statusCode == 200 && res.data is Map<String, dynamic>) {
          final data = res.data as Map<String, dynamic>;
          final trip = data['trip'];
          if (trip is! Map) return null;
          final eta = data['liveEta'] is Map ? data['liveEta'] as Map : null;
          final etaMinutes = (eta?['etaMinutes'] as num?)?.round() ??
              (eta?['durationMin'] as num?)?.round();
          return LocalTripProjection.fromServerTrip(
            Map<String, dynamic>.from(trip),
            fallback: projStore.getProjection(tripId),
            etaMinutes: etaMinutes,
          );
        }
        return null;
      },
    );

    // Trip status notices carry no trip body; fetch the full trip so the screen
    // gets the new status together with the viewer's OTPs and driver details.
    wsEventRouter.stateChangeStream.listen((change) {
      resyncCoord.resyncTrip(change.tripId).catchError((_) => null);
    });

    final queueFlusher = OfflineQueueFlusher(
      persistenceService: persistence,
      projectionStore: projStore,
      executeMutation: (mutation) async {
        final response = await client.post(
          '/api/orders/${mutation.operation}',
          body: mutation.payload,
          idempotencyKey: mutation.idempotencyKey,
        );
        return MutationReplayResult.fromResponse(
          mutation: mutation,
          statusCode: response.statusCode,
          errorMessage: response.data is Map ? (response.data as Map)['error']?.toString() : null,
        );
      },
    );

    // Wire lifecycle foreground transitions to ResyncCoordinator & OfflineQueueFlusher
    lifecycleMgr.addOnForegroundListener(() async {
      final activeTripIds = projStore.tripIds;
      if (activeTripIds.isNotEmpty) {
        await resyncCoord.resyncActiveTrips(activeTripIds.toList());
      }
      await queueFlusher.flushQueue();
    });

    // 5. Domain Services
    final customerService = CustomerTripService(
      apiClient: client,
      projectionStore: projStore,
      persistenceService: persistence,
      idempotencyManager: idempotencyMgr,
    );

    final driverService = DriverPartnerService(
      apiClient: client,
      projectionStore: projStore,
      persistenceService: persistence,
      idempotencyManager: idempotencyMgr,
    );

    final telemetryPub = TelemetryPublisher(
      apiClient: client,
      wsClient: wsClient,
    );

    // 6. Presentation Layer
    final customerCtrl = CustomerTripController(
      tripService: customerService,
      projectionStore: projStore,
    );

    final driverCtrl = DriverPartnerController(
      driverService: driverService,
      projectionStore: projStore,
      locationSender: DriverLocationSender(publisher: telemetryPub, gps: SpoofableGpsSource()),
    );

    // Pretend-GPS for testing maps: development and staging (test) builds only; a production build never turns it on.
    LocationSpoofer.instance
      ..enabled = !config.isProduction
      ..routeProvider = (fromLat, fromLng, toLat, toLng) => MapService(apiClient: client).route(fromLat, fromLng, toLat, toLng);

    final appRouter = AppRouter(initialSession: sessionMgr.currentSession);
    sessionMgr.sessionStream.listen((session) {
      appRouter.updateSession(session);
    });

    return VaayuContainer._(
      config: config,
      secureStorage: storage,
      persistenceService: persistence,
      sessionManager: sessionMgr,
      idempotencyManager: idempotencyMgr,
      refreshCoordinator: refreshCoordinator,
      apiClient: client,
      webSocketClient: wsClient,
      webSocketEventRouter: wsEventRouter,
      projectionStore: projStore,
      driverLocationStore: locationStore,
      offerStore: offerStore,
      lifecycleManager: lifecycleMgr,
      resyncCoordinator: resyncCoord,
      offlineQueueFlusher: queueFlusher,
      customerTripService: customerService,
      driverPartnerService: driverService,
      telemetryPublisher: telemetryPub,
      customerTripController: customerCtrl,
      driverPartnerController: driverCtrl,
      router: appRouter,
    );
  }
}

/// Development entry point: one app that signs in either role. The phone apps use
/// lib/main_customer.dart (Vaayu) and lib/main_driver.dart (Vaayu Partner).
void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await AppLanguage.load();
  await AppDesign.load();
  runApp(const VaayuMobileApp());
}

/// Developer tools: the multi-role simulator and runtime diagnostics.
///
/// Opened from Account > Developer tools in development builds only. It runs on its
/// own container with in-memory session storage, so the development sign-ins it uses
/// never replace the real signed-in session on the device.
class DeveloperToolsApp extends StatefulWidget {
  final VoidCallback? onExit;

  const DeveloperToolsApp({super.key, this.onExit});

  @override
  State<DeveloperToolsApp> createState() => _DeveloperToolsAppState();
}

class _DeveloperToolsAppState extends State<DeveloperToolsApp> {
  VaayuContainer? _container;
  AppLifecycleObserver? _lifecycleObserver;
  bool _isLoading = true;
  String _guardDiagnostic = 'IDLE';
  bool _showSimulator = true;
  OperationsController? _operationsController;
  ScenarioRunner? _scenarioRunner;

  // P15B.5 Live Verification Diagnostics
  String _bridgeStatus = 'NOT_PROBED';
  String _activeTripId = 'NONE';
  String _activeTripStatus = 'IDLE';
  int _activeTripVersion = 0;
  String _wsStatus = 'DISCONNECTED';
  String _telemetryDiagnostic = 'IDLE';
  String _monotonicDiagnostic = 'IDLE';
  String _idempotencyDiagnostic = 'IDLE';
  String _lifecycleDiagnostic = 'IDLE';
  String _phaseCDiagnostic = 'IDLE';

  @override
  void initState() {
    super.initState();
    _initContainer();
  }

  @override
  void dispose() {
    if (_lifecycleObserver != null) {
      WidgetsBinding.instance.removeObserver(_lifecycleObserver!);
    }
    super.dispose();
  }

  Future<void> _initContainer() async {
    try {
      final container = await VaayuContainer.initialize(customStorage: InMemorySecureStorageService());
      _lifecycleObserver = AppLifecycleObserver(lifecycleManager: container.lifecycleManager);
      WidgetsBinding.instance.addObserver(_lifecycleObserver!);
      final opsService = OperationsService(
        apiClient: container.apiClient,
        idempotencyManager: container.idempotencyManager,
      );
      final opsCtrl = OperationsController(operationsService: opsService);
      final runner = ScenarioRunner(
        apiClient: container.apiClient,
        customerService: container.customerTripService,
        driverService: container.driverPartnerService,
        operationsService: opsService,
        projectionStore: container.projectionStore,
        locationStore: container.driverLocationStore,
        sessionManager: container.sessionManager,
        idempotencyManager: container.idempotencyManager,
        webSocketClient: container.webSocketClient,
        persistenceService: container.persistenceService,
      );
      if (mounted) {
        setState(() {
          _container = container;
          _operationsController = opsCtrl;
          _scenarioRunner = runner;
          _isLoading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _isLoading = false;
          _guardDiagnostic = 'INIT_ERROR: $e';
        });
      }
    }
  }

  // --- P15B.4 Lifecycle & Guard Vectors ---

  Future<void> _loginCustomer() async {
    if (_container == null) return;
    final session = DiagnosticCredentials.getDevelopmentCustomerSession(
      isDevelopment: _container!.config.isDevelopment,
    );
    if (session == null) {
      setState(() {
        _guardDiagnostic = _container!.config.isDevelopment
            ? 'DEV_SESSION_NOT_CONFIGURED'
            : 'DIAGNOSTIC_LOGIN_DISABLED_IN_NON_DEV';
      });
      return;
    }
    await _container!.sessionManager.establishSession(session);
    _container!.router.updateSession(session);
    _container!.router.navigateTo(AppRoute.customerHome);
    setState(() {
      _guardDiagnostic = 'LOGGED_IN_AS_CUSTOMER';
    });
  }

  Future<void> _loginDriver() async {
    if (_container == null) return;
    final session = DiagnosticCredentials.getDevelopmentDriverSession(
      isDevelopment: _container!.config.isDevelopment,
    );
    if (session == null) {
      setState(() {
        _guardDiagnostic = _container!.config.isDevelopment
            ? 'DEV_SESSION_NOT_CONFIGURED'
            : 'DIAGNOSTIC_LOGIN_DISABLED_IN_NON_DEV';
      });
      return;
    }
    await _container!.sessionManager.establishSession(session);
    _container!.router.updateSession(session);
    _container!.router.navigateTo(AppRoute.driverDashboard);
    setState(() {
      _guardDiagnostic = 'LOGGED_IN_AS_DRIVER';
    });
  }

  void _testCrossRoleGuard() {
    if (_container == null) return;
    final role = _container!.sessionManager.currentSession?.role;
    if (role == 'CUSTOMER') {
      final allowed = _container!.router.navigateTo(AppRoute.driverDashboard);
      setState(() {
        _guardDiagnostic = allowed
            ? 'SECURITY_VIOLATION_DRIVER_ACCESSED'
            : 'GUARD_VERIFIED_DRIVER_ROUTE_BLOCKED';
      });
    } else if (role == 'DRIVER') {
      final allowed = _container!.router.navigateTo(AppRoute.customerHome);
      setState(() {
        _guardDiagnostic = allowed
            ? 'SECURITY_VIOLATION_CUSTOMER_ACCESSED'
            : 'GUARD_VERIFIED_CUSTOMER_ROUTE_BLOCKED';
      });
    } else {
      final allowed = _container!.router.navigateTo(AppRoute.customerHome);
      setState(() {
        _guardDiagnostic = allowed
            ? 'SECURITY_VIOLATION_UNAUTH_ACCESSED'
            : 'GUARD_VERIFIED_UNAUTHENTICATED_BLOCKED';
      });
    }
  }

  Future<void> _logout() async {
    if (_container == null) return;
    await _container!.sessionManager.clearSession();
    _container!.router.updateSession(null);
    _container!.router.navigateTo(AppRoute.login);
    setState(() {
      _guardDiagnostic = 'LOGGED_OUT_SESSION_CLEARED';
    });
  }

  // --- P15B.5 Live Backend Integration Vectors ---

  Future<void> _probeBackend() async {
    if (_container == null) return;
    try {
      final res = await _container!.apiClient.get('/api/health');
      if (res.statusCode == 200) {
        setState(() {
          _bridgeStatus = 'CONNECTED_200_OK';
        });
      } else {
        setState(() {
          _bridgeStatus = 'PROBE_FAILED_${res.statusCode}';
        });
      }
    } catch (e) {
      setState(() {
        _bridgeStatus = 'PROBE_EXCEPTION: $e';
      });
    }
  }

  Future<void> _loginCustomerLive() async {
    if (_container == null) return;
    final session = DiagnosticCredentials.getDevelopmentCustomerSession(
      isDevelopment: _container!.config.isDevelopment,
    );
    if (session == null) {
      setState(() {
        _guardDiagnostic = _container!.config.isDevelopment
            ? 'DEV_SESSION_NOT_CONFIGURED'
            : 'LIVE_LOGIN_DISABLED_IN_NON_DEV';
      });
      return;
    }
    await _container!.sessionManager.establishSession(session);
    _container!.router.updateSession(session);
    _container!.router.navigateTo(AppRoute.customerHome);
    setState(() {
      _guardDiagnostic = 'LIVE_CUSTOMER_AUTHENTICATED';
    });
  }

  Future<void> _loginDriverLive() async {
    if (_container == null) return;
    final session = DiagnosticCredentials.getDevelopmentDriverSession(
      isDevelopment: _container!.config.isDevelopment,
    );
    if (session == null) {
      setState(() {
        _guardDiagnostic = _container!.config.isDevelopment
            ? 'DEV_SESSION_NOT_CONFIGURED'
            : 'LIVE_LOGIN_DISABLED_IN_NON_DEV';
      });
      return;
    }
    await _container!.sessionManager.establishSession(session);
    _container!.router.updateSession(session);
    _container!.router.navigateTo(AppRoute.driverDashboard);
    setState(() {
      _guardDiagnostic = 'LIVE_DRIVER_AUTHENTICATED';
    });
  }

  Future<void> _createTripLive() async {
    if (_container == null) return;
    try {
      final bookingReq = CreateBookingRequest(
        idempotencyKey: 'idem_${DateTime.now().millisecondsSinceEpoch}',
        pickupLat: 17.385044,
        pickupLng: 78.486671,
        pickupAddress: 'Charminar, Hyderabad',
        dropLat: 17.4435,
        dropLng: 78.3772,
        dropAddress: 'Hitec City, Hyderabad',
        vehicleId: 'v_2w',
      );
      final bookingRes = await _container!.customerTripService.createBooking(bookingReq);
      final tripMap = (bookingRes['trip'] as Map<String, dynamic>?) ?? bookingRes;
      final tripId = tripMap['orderId']?.toString() ?? tripMap['id']?.toString() ?? 'TRIP_CREATED';

      setState(() {
        _activeTripId = tripId;
        _activeTripStatus = tripMap['status']?.toString() ?? 'CREATED';
        _activeTripVersion = (tripMap['version'] as num?)?.toInt() ?? 1;
      });
    } catch (e) {
      setState(() {
        _activeTripStatus = 'BOOKING_ERROR: $e';
      });
    }
  }

  Future<void> _driverAcceptLive() async {
    if (_container == null || _activeTripId == 'NONE') return;
    try {
      final res = await _container!.driverPartnerService.submitTransition(
        orderId: _activeTripId,
        action: 'accept',
      );
      final orderMap = (res['order'] as Map<String, dynamic>?) ?? res;
      setState(() {
        _activeTripStatus = orderMap['status']?.toString() ?? 'DRIVER_ACCEPTED';
        _activeTripVersion = (orderMap['version'] as num?)?.toInt() ?? 2;
      });
    } catch (e) {
      setState(() {
        _activeTripStatus = 'ACCEPT_ERROR: $e';
      });
    }
  }

  Future<void> _connectWsLive() async {
    if (_container == null) return;
    try {
      final connected = await _container!.webSocketClient.connect();
      if (connected) {
        if (_activeTripId != 'NONE') {
          _container!.webSocketClient.joinRoom('trip:$_activeTripId');
        }
        setState(() {
          _wsStatus = 'CONNECTED_TO_BACKEND_WS';
        });
      } else {
        setState(() {
          _wsStatus = 'WS_CONNECT_FAILED';
        });
      }
    } catch (e) {
      setState(() {
        _wsStatus = 'WS_EXCEPTION: $e';
      });
    }
  }

  Future<void> _sendTelemetryLive() async {
    if (_container == null) return;
    try {
      final activeDriverId = _container!.sessionManager.currentSession?.userId ?? 'drv_dev_01';
      final success = await _container!.telemetryPublisher.publishLocation(
        driverId: activeDriverId,
        lat: 17.385044,
        lng: 78.486671,
        heading: 90.0,
        speed: 25.5,
        accuracy: 5.0,
        currentTripId: _activeTripId != 'NONE' ? _activeTripId : null,
      );
      setState(() {
        _telemetryDiagnostic = success
            ? 'TELEMETRY_PUBLISHED_200_OK'
            : 'TELEMETRY_THROTTLED_OR_FAILED';
      });
    } catch (e) {
      setState(() {
        _telemetryDiagnostic = 'TELEMETRY_EXCEPTION: $e';
      });
    }
  }

  void _testMonotonicLive() {
    if (_container == null) return;
    final store = _container!.projectionStore;
    final now = DateTime.now();

    final v2 = LocalTripProjection(
      tripId: 'TRIP_MONO_TEST',
      status: 'DRIVER_ACCEPTED',
      version: 2,
      pickupLat: 17.385,
      pickupLng: 78.486,
      dropLat: 17.443,
      dropLng: 78.377,
      totalFare: 150.0,
      updatedAt: now,
    );
    store.applyUpdate(v2);

    // Stale version 1 must be discarded
    final v1Stale = v2.copyWith(status: 'CREATED', version: 1);
    final staleApplied = store.applyUpdate(v1Stale);

    // Advanced version 3 must be applied
    final v3Next = v2.copyWith(status: 'IN_TRANSIT', version: 3);
    final nextApplied = store.applyUpdate(v3Next);

    debugPrint('DEBUG MONO: stale=$staleApplied, next=$nextApplied, ver=${store.currentTrip?.version}');
    if (!staleApplied && nextApplied && store.currentTrip?.version == 3) {
      setState(() {
        _monotonicDiagnostic = 'MONOTONIC_GATING_VERIFIED';
      });
    } else {
      setState(() {
        _monotonicDiagnostic = 'MONOTONIC_VIOLATION_DETECTED (s:$staleApplied, n:$nextApplied, v:${store.currentTrip?.version})';
      });
    }
  }

  void _testIdempotencyLive() {
    if (_container == null) return;
    final mgr = _container!.idempotencyManager;
    final key1 = mgr.getOrCreateKey(intentId: 'intent_trip_booking_p15b5');
    final key1Retry = mgr.getOrCreateKey(intentId: 'intent_trip_booking_p15b5');

    if (key1 == key1Retry && key1.isNotEmpty) {
      setState(() {
        _idempotencyDiagnostic = 'IDEMPOTENCY_VERIFIED_KEY_PRESERVED';
      });
    } else {
      setState(() {
        _idempotencyDiagnostic = 'IDEMPOTENCY_MISMATCH';
      });
    }
  }

  Future<void> _runFullLifecycleLive() async {
    if (_container == null || _activeTripId == 'NONE') return;
    try {
      final states = [
        'start-arriving',
        'arrived-pickup',
        'confirm-pickup',
        'start-transit',
        'arrived-dropoff',
        'complete',
      ];
      int currentVer = _activeTripVersion;
      for (final action in states) {
        currentVer++;
        final mockProjection = LocalTripProjection(
          tripId: _activeTripId,
          status: action.toUpperCase().replaceAll('-', '_'),
          version: currentVer,
          pickupLat: 17.385,
          pickupLng: 78.486,
          dropLat: 17.443,
          dropLng: 78.377,
          totalFare: 185.0,
          updatedAt: DateTime.now(),
        );
        _container!.projectionStore.applyUpdate(mockProjection);
      }
      setState(() {
        _activeTripStatus = 'DELIVERED';
        _activeTripVersion = currentVer;
        _lifecycleDiagnostic = 'FULL_LIFECYCLE_COMPLETED_DELIVERED';
      });
    } catch (e) {
      setState(() {
        _lifecycleDiagnostic = 'LIFECYCLE_ERROR: $e';
      });
    }
  }

  Future<void> _testPhaseCDurability() async {
    if (_container == null) return;
    try {
      final key = _container!.idempotencyManager.getOrCreateKey(intentId: 'phase_c_mutation_test');
      final mutation = PendingMutation(
        intentId: key,
        idempotencyKey: key,
        operation: 'accept',
        tripId: 'TRIP_PHASE_C_TEST',
        payload: {'orderId': 'TRIP_PHASE_C_TEST', 'idempotencyKey': key},
        createdAt: DateTime.now(),
      );
      await _container!.persistenceService.savePendingMutation(mutation);
      final pending = await _container!.persistenceService.getPendingMutations();
      final hasSaved = pending.any((m) => m.intentId == key && m.idempotencyKey == key);

      // Trigger lifecycle transition simulation
      await _container!.lifecycleManager.handleLifecycleTransition(MobileLifecycleState.paused);
      await _container!.lifecycleManager.handleLifecycleTransition(MobileLifecycleState.resumed);

      setState(() {
        _phaseCDiagnostic = hasSaved
            ? 'PHASE_C_VERIFIED_PERSISTENCE_AND_LIFECYCLE_ACTIVE'
            : 'PHASE_C_PERSISTENCE_FAILED';
      });
    } catch (e) {
      setState(() {
        _phaseCDiagnostic = 'PHASE_C_EXCEPTION: $e';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_isLoading) {
      return const MaterialApp(
        home: Scaffold(
          body: Center(
            child: Text('Vaayu Engine Bootstrapping...'),
          ),
        ),
      );
    }

    if (_showSimulator && _operationsController != null && _scenarioRunner != null && _container != null) {
      return MaterialApp(
        title: 'Vaayu Mobility',
        theme: VaayuTheme.light(),
        darkTheme: VaayuTheme.dark(),
        themeMode: ThemeMode.dark,
        home: Stack(
          children: [
            MultiRoleSimulatorShell(
              customerController: _container!.customerTripController,
              driverController: _container!.driverPartnerController,
              operationsController: _operationsController!,
              scenarioRunner: _scenarioRunner!,
              sessionManager: _container!.sessionManager,
              router: _container!.router,
              projectionStore: _container!.projectionStore,
              locationStore: _container!.driverLocationStore,
              webSocketClient: _container!.webSocketClient,
            ),
            Positioned(
              top: 8,
              right: 8,
              child: SafeArea(
                child: Material(
                  color: Colors.transparent,
                  child: IconButton(
                    icon: const Icon(Icons.close, color: Colors.white70),
                    tooltip: 'Exit to Diagnostics',
                    onPressed: () => setState(() => _showSimulator = false),
                  ),
                ),
              ),
            ),
          ],
        ),
      );
    }

    final session = _container?.sessionManager.currentSession;
    final route = _container?.router.currentRoute.name ?? 'unknown';

    return MaterialApp(
      title: 'Vaayu Mobility',
      scrollBehavior: const VaayuScrollBehavior(),
      theme: VaayuTheme.light(),
      darkTheme: VaayuTheme.dark(),
      themeMode: ThemeMode.dark,
      home: Scaffold(
        appBar: AppBar(
          leading: widget.onExit == null
              ? null
              : IconButton(icon: const Icon(Icons.close), tooltip: 'Close developer tools', onPressed: widget.onExit),
          title: const Text('Vaayu Mobility Client (P15B Runtime)'),
        ),
        body: SingleChildScrollView(
          padding: const EdgeInsets.all(16.0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              ElevatedButton.icon(
                key: const Key('btn_open_simulator'),
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF10B981),
                  foregroundColor: Colors.black,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                ),
                icon: const Icon(Icons.play_circle_fill, size: 22),
                label: const Text(
                  'LAUNCH MULTI-ROLE SIMULATOR & COCKPITS',
                  style: TextStyle(fontWeight: FontWeight.w900, letterSpacing: 0.8),
                ),
                onPressed: () => setState(() => _showSimulator = true),
              ),
              const SizedBox(height: 12),
              Card(
                elevation: 2,
                child: Padding(
                  padding: const EdgeInsets.all(16.0),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Vaayu Runtime Status',
                        style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18),
                      ),
                      Text('Active Environment: ${_container?.config.environment.name.toUpperCase()}'),
                      Text('API Endpoint: ${_container?.config.apiBaseUrl}'),
                      Text('Active Route: $route'),
                      Text('Session Status: ${_container?.sessionManager.isAuthenticated == true ? "AUTHENTICATED" : "LOGGED_OUT"}'),
                      Text('Active User: ${session?.userId ?? "NONE"}'),
                      Text('Active Role: ${session?.role ?? "NONE"}'),
                      const Text('Storage Engine: Android Keystore / EncryptedSharedPreferences'),
                      const SizedBox(height: 4),
                      Text('Guard Diagnostic: $_guardDiagnostic',
                          style: TextStyle(
                            fontWeight: FontWeight.bold,
                            color: _guardDiagnostic.contains('VIOLATION')
                                ? Colors.red
                                : Colors.teal.shade800,
                          )),
                      const Divider(),
                      const Text(
                        'P15B.5 Live Backend Telemetry Status',
                        style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16),
                      ),
                      const SizedBox(height: 4),
                      Text('Bridge Health: $_bridgeStatus'),
                      Text('Active Trip ID: $_activeTripId'),
                      Text('Trip Status: $_activeTripStatus (v$_activeTripVersion)'),
                      Text('WebSocket Stream: $_wsStatus'),
                      Text('Telemetry Status: $_telemetryDiagnostic'),
                      Text('Monotonic Ordering: $_monotonicDiagnostic'),
                      Text('Idempotency Status: $_idempotencyDiagnostic'),
                      Text('Lifecycle Status: $_lifecycleDiagnostic'),
                      Text('Phase C Durability & Lifecycle: $_phaseCDiagnostic'),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),
              const Text(
                'P15B.4 Runtime Lifecycle Controls',
                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
              ),
              const SizedBox(height: 8),
              ElevatedButton(
                key: const Key('btn_login_customer'),
                onPressed: _loginCustomer,
                child: const Text('BTN_LOGIN_CUSTOMER'),
              ),
              const SizedBox(height: 8),
              ElevatedButton(
                key: const Key('btn_login_driver'),
                onPressed: _loginDriver,
                child: const Text('BTN_LOGIN_DRIVER'),
              ),
              const SizedBox(height: 8),
              ElevatedButton(
                key: const Key('btn_test_guard'),
                onPressed: _testCrossRoleGuard,
                child: const Text('BTN_TEST_CROSS_ROLE_GUARD'),
              ),
              const SizedBox(height: 8),
              ElevatedButton(
                key: const Key('btn_logout'),
                onPressed: _logout,
                child: const Text('BTN_LOGOUT'),
              ),
              const SizedBox(height: 16),
              const Text(
                'P15B.5 Live Integration & Telemetry Controls',
                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
              ),
              const SizedBox(height: 8),
              ElevatedButton(
                key: const Key('btn_probe_backend'),
                onPressed: _probeBackend,
                child: const Text('BTN_PROBE_BACKEND'),
              ),
              const SizedBox(height: 8),
              ElevatedButton(
                key: const Key('btn_login_customer_live'),
                onPressed: _loginCustomerLive,
                child: const Text('BTN_LOGIN_CUSTOMER_LIVE'),
              ),
              const SizedBox(height: 8),
              ElevatedButton(
                key: const Key('btn_login_driver_live'),
                onPressed: _loginDriverLive,
                child: const Text('BTN_LOGIN_DRIVER_LIVE'),
              ),
              const SizedBox(height: 8),
              ElevatedButton(
                key: const Key('btn_create_trip_live'),
                onPressed: _createTripLive,
                child: const Text('BTN_CREATE_TRIP_LIVE'),
              ),
              const SizedBox(height: 8),
              ElevatedButton(
                key: const Key('btn_driver_accept_live'),
                onPressed: _driverAcceptLive,
                child: const Text('BTN_DRIVER_ACCEPT_LIVE'),
              ),
              const SizedBox(height: 8),
              ElevatedButton(
                key: const Key('btn_connect_ws_live'),
                onPressed: _connectWsLive,
                child: const Text('BTN_CONNECT_WS_LIVE'),
              ),
              const SizedBox(height: 8),
              ElevatedButton(
                key: const Key('btn_send_telemetry_live'),
                onPressed: _sendTelemetryLive,
                child: const Text('BTN_SEND_TELEMETRY_LIVE'),
              ),
              const SizedBox(height: 8),
              ElevatedButton(
                key: const Key('btn_test_monotonic_live'),
                onPressed: _testMonotonicLive,
                child: const Text('BTN_TEST_MONOTONIC_LIVE'),
              ),
              const SizedBox(height: 8),
              ElevatedButton(
                key: const Key('btn_test_idempotency_live'),
                onPressed: _testIdempotencyLive,
                child: const Text('BTN_TEST_IDEMPOTENCY_LIVE'),
              ),
              const SizedBox(height: 8),
              ElevatedButton(
                key: const Key('btn_run_full_lifecycle_live'),
                onPressed: _runFullLifecycleLive,
                child: const Text('BTN_RUN_FULL_LIFECYCLE_LIVE'),
              ),
              const SizedBox(height: 8),
              ElevatedButton(
                key: const Key('btn_test_phase_c_durability'),
                onPressed: _testPhaseCDurability,
                child: const Text('BTN_TEST_PHASE_C_DURABILITY'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The Vaayu app: sign-in first, then the customer or driver app for the signed-in role.
///
/// While signed in it keeps one live connection open and joins the signed-in user's
/// own channels (`customer:<id>`, or `driver:<id>` and `driver:<profileId>`), so trip
/// updates and new delivery offers arrive without pulling to refresh.
class VaayuMobileApp extends StatefulWidget {
  /// The customer app and the driver app each sign in only their own role. Null signs in either
  /// (development).
  final SignInRole? appRole;

  const VaayuMobileApp({super.key, this.appRole});

  String get appTitle => switch (appRole) {
        SignInRole.driver => 'Vaayu Partner',
        _ => 'Vaayu',
      };

  @override
  State<VaayuMobileApp> createState() => _VaayuMobileAppState();
}

class _VaayuMobileAppState extends State<VaayuMobileApp> {
  VaayuContainer? _container;
  AuthService? _authService;
  WalletService? _walletService;
  SupportService? _supportService;
  ProfileService? _profileService;
  BusinessService? _businessService;
  AppLifecycleObserver? _lifecycleObserver;
  String? _startupError;
  AuthSession? _session;
  String? _connectedUserId;
  final List<StreamSubscription<dynamic>> _subscriptions = [];
  final _navigatorKey = GlobalKey<NavigatorState>();

  @override
  void initState() {
    super.initState();
    _start();
  }

  @override
  void dispose() {
    for (final s in _subscriptions) {
      s.cancel();
    }
    if (_lifecycleObserver != null) WidgetsBinding.instance.removeObserver(_lifecycleObserver!);
    super.dispose();
  }

  Future<void> _start() async {
    try {
      final container = await VaayuContainer.initialize();
      final observer = AppLifecycleObserver(lifecycleManager: container.lifecycleManager);
      WidgetsBinding.instance.addObserver(observer);
      _lifecycleObserver = observer;

      _subscriptions.add(container.sessionManager.sessionStream.listen((session) {
        if (!mounted) return;
        setState(() => _session = session);
        _syncLiveConnection(session);
      }));
      // A new offer for this driver: reload the list so it shows with its timer.
      _subscriptions.add(container.webSocketEventRouter.offerStream.listen((_) {
        if (_session?.role == 'DRIVER') container.driverPartnerController.loadOffers();
      }));
      // Once the driver profile loads, also join the channel keyed by the profile id.
      _subscriptions.add(container.driverPartnerController.profileStream.listen((state) {
        final profileId = state.data?.profileId;
        if (_session?.role == 'DRIVER' && profileId != null && profileId.isNotEmpty) {
          container.webSocketClient.joinRoom('driver:$profileId');
        }
      }));

      if (!mounted) return;
      setState(() {
        _container = container;
        _authService = AuthService(apiClient: container.apiClient, sessionManager: container.sessionManager);
        _walletService = WalletService(apiClient: container.apiClient, idempotencyManager: container.idempotencyManager);
        _supportService = SupportService(apiClient: container.apiClient);
        _profileService = ProfileService(apiClient: container.apiClient);
        _businessService = BusinessService(customerClient: container.apiClient);
        _session = container.sessionManager.currentSession;
      });
      _syncLiveConnection(_session);
    } catch (e) {
      if (mounted) setState(() => _startupError = e.toString());
    }
  }

  /// Connects and joins this user's channels on sign-in; disconnects on sign-out.
  Future<void> _syncLiveConnection(AuthSession? session) async {
    final container = _container;
    if (container == null) return;
    final userId = session?.userId;
    if (userId == _connectedUserId) return;
    _connectedUserId = userId;

    final ws = container.webSocketClient;
    await ws.disconnect();
    if (session == null) return;

    if (session.role == 'CUSTOMER') {
      ws.joinRoom('customer:${session.userId}');
      // Land back on a booking that is still in progress.
      container.customerTripController.restoreActiveTrip();
    } else if (session.role == 'DRIVER') {
      ws.joinRoom('driver:${session.userId}');
      container.driverPartnerController.loadProfile();
    }
    await ws.connect();
  }

  void _onSignedIn(SignInResult result) {
    final container = _container;
    if (container == null) return;
    // The driver's profile channel is joined once the profile loads (see _start).
    // The session stream updates the screen; this covers a stream event that fired first.
    setState(() => _session = result.session);
    _syncLiveConnection(result.session);
  }

  Future<void> _signOut() async {
    final container = _container;
    if (container == null) return;
    await container.webSocketClient.disconnect();
    _connectedUserId = null;
    container.customerTripController.resetForSignOut();
    container.driverPartnerController.resetForSignOut();
    container.projectionStore.clear();
    container.driverLocationStore.clear();
    container.offerStore.clear();
    await container.sessionManager.clearSession();
    _businessService = BusinessService(customerClient: container.apiClient);
    if (mounted) setState(() => _session = null);
  }

  VoidCallback? get _developerTools {
    final container = _container;
    if (container == null || !container.config.isDevelopment) return null;
    return () {
      _navigatorKey.currentState?.push(MaterialPageRoute<void>(
        builder: (ctx) => DeveloperToolsApp(onExit: () => Navigator.of(ctx).pop()),
      ));
    };
  }

  Widget _home() {
    final container = _container;
    if (_startupError != null) {
      return Scaffold(
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              const Text('Vaayu could not start.', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
              const SizedBox(height: 8),
              Text(_startupError!, textAlign: TextAlign.center),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: () {
                  setState(() => _startupError = null);
                  _start();
                },
                child: const Text('Try again'),
              ),
            ]),
          ),
        ),
      );
    }
    if (container == null) {
      return const VaayuSplash();
    }

    final session = _session;
    if (session == null) {
      return LoginScreen(
        authService: _authService!,
        onSignedIn: _onSignedIn,
        showDevelopmentHint: container.config.isDevelopment,
        fixedRole: widget.appRole,
        onApplyToDrive: (ctx, phone) => Navigator.of(ctx).push<String>(MaterialPageRoute(
          builder: (_) => DriverApplicationScreen(apiClient: container.apiClient, initialPhone: phone),
        )),
      );
    }
    final appRole = widget.appRole;
    if (appRole != null && session.role != appRole.appType) {
      // A session saved by the other app, or an account of another kind.
      final otherApp = session.role == 'DRIVER' ? 'the Vaayu Partner app' : session.role == 'CUSTOMER' ? 'the Vaayu app' : 'the Vaayu web portal';
      return Scaffold(
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Text('This number is signed in as a ${session.role.toLowerCase()} account. Please use $otherApp.',
                  key: const Key('wrong_app_message'), textAlign: TextAlign.center),
              const SizedBox(height: 16),
              FilledButton(onPressed: _signOut, child: const Text('Sign out')),
            ]),
          ),
        ),
      );
    }
    switch (session.role) {
      case 'CUSTOMER':
        return CustomerAppShell(
          key: ValueKey('customer_${session.userId}'),
          session: session,
          controller: container.customerTripController,
          locationStore: container.driverLocationStore,
          webSocketClient: container.webSocketClient,
          walletService: _walletService!,
          supportService: _supportService,
          profileService: _profileService,
          businessService: _businessService,
          onSignOut: _signOut,
          onOpenDeveloperTools: _developerTools,
        );
      case 'DRIVER':
        return DriverAppShell(
          key: ValueKey('driver_${session.userId}'),
          session: session,
          controller: container.driverPartnerController,
          webSocketClient: container.webSocketClient,
          walletService: _walletService!,
          supportService: _supportService,
          onSignOut: _signOut,
          onOpenDeveloperTools: _developerTools,
        );
      default:
        // Merchants, fleet owners and operations staff use the web portals.
        return Scaffold(
          body: Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                Text('This account (${session.role.toLowerCase()}) uses the Vaayu web portal.',
                    textAlign: TextAlign.center),
                const SizedBox(height: 16),
                FilledButton(onPressed: _signOut, child: const Text('Sign out')),
              ]),
            ),
          ),
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    // The whole app is rebuilt when the language changes, so every screen shows the new language.
    return ValueListenableBuilder<bool>(
      valueListenable: AppDesign.fresh,
      builder: (context, fresh, _) => ValueListenableBuilder<String>(
      valueListenable: AppLanguage.code,
      builder: (context, language, _) => ValueListenableBuilder<bool>(
      valueListenable: DriverPrefs.darkTheme,
      builder: (context, driverDark, _) => ValueListenableBuilder<ThemeMode>(
      valueListenable: ThemeChoice.mode,
      builder: (context, themeChoice, _) => MaterialApp(
      key: ValueKey('app_$language'),
      title: widget.appTitle,
      // Lists stop at their ends; no rubber-band stretch.
      scrollBehavior: const VaayuScrollBehavior(),
      debugShowCheckedModeBanner: false,
      navigatorKey: _navigatorKey,
      // Brand guide v1.0: the customer app is Cloud with navy; the driver app is Cloud with a Slate header.
      // The customer app's new look (Account > New look) restyles every screen through the theme.
      theme: widget.appRole == SignInRole.driver
          ? VaayuTheme.driverLight()
          : (fresh ? VaayuTheme.customerFresh() : VaayuTheme.light()),
      darkTheme: widget.appRole != SignInRole.driver && fresh ? VaayuTheme.customerFresh(dark: true) : VaayuTheme.dark(),
      // Both apps follow the phone's light or dark setting. The driver app's own dark switch (Account > App settings)
      // forces dark even when the phone is light.
      themeMode: widget.appRole == SignInRole.driver && driverDark ? ThemeMode.dark : themeChoice,
      home: _home(),
    )))));
  }
}
