import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/presentation/common/widgets/vaayu_button.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/persistence/local_persistence_service.dart';
import 'package:vaayu_mobile/core/projection/projection_store.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/core/theme/vaayu_theme.dart';
import 'package:vaayu_mobile/domain/customer/customer_trip_service.dart';
import 'package:vaayu_mobile/presentation/screens/customer/customer_booking_sheet.dart';
import 'package:vaayu_mobile/presentation/state/customer_trip_controller.dart';

/// The booking screen uses the server's address search and vehicle list; nothing is pre-filled.
/// Every estimate request the fake server received, in order.
final estimateBodies = <Map<String, dynamic>>[];

void main() {
  late List<RequestOptions> requests;

  CustomerTripController controllerAgainst({bool connectionFails = false, bool bikeBlocked = false}) {
    final dio = Dio();
    dio.httpClientAdapter = _Adapter((options) async {
      requests.add(options);
      if (connectionFails) {
        throw DioException(requestOptions: options, type: DioExceptionType.connectionTimeout);
      }
      if (options.path.endsWith('/api/vehicles')) {
        return _json(200, {
          'success': true,
          'vehicles': [
            {'id': 'v_2w', 'name': 'VAAYU Express (2W)', 'capacityKg': 20, 'description': 'Documents and small parcels'},
            {'id': 'v_ace', 'name': 'VAAYU Ace (Tata Ace 7ft)', 'capacityKg': 750, 'description': 'Home shifting'},
          ],
        });
      }
      if (options.path.endsWith('/api/geocoding/search')) {
        final q = options.queryParameters['q'].toString().toLowerCase();
        final place = q.contains('kuk')
            ? {'name': 'KPHB Colony, Kukatpally, Hyderabad', 'title': 'KPHB Colony', 'subtitle': 'Kukatpally, Hyderabad', 'lat': 17.485, 'lng': 78.404}
            : {'name': 'Charminar, Old City, Hyderabad', 'title': 'Charminar', 'subtitle': 'Old City, Hyderabad', 'lat': 17.361, 'lng': 78.474};
        return _json(200, {'success': true, 'results': [place]});
      }
      if (options.path.endsWith('/api/trips/estimate')) {
        estimateBodies.add(Map<String, dynamic>.from(options.data as Map));
        if (bikeBlocked) {
          final asked = Map<String, dynamic>.from(options.data as Map)['vehicleId'];
          return _json(200, {
            'success': true,
            'estimatedFare': asked == 'v_ace' ? 4017.0 : 1515.0,
            'distanceKm': 109.5,
            'durationMins': 107.0,
            'estimates': [
              {'vehicleId': 'v_2w', 'totalFare': 1515, 'serviceable': false, 'unavailableReason': 'VAAYU Express (2W) is for city deliveries only.'},
              {'vehicleId': 'v_ace', 'totalFare': 4017, 'serviceable': true},
            ],
          });
        }
        return _json(200, {'success': true, 'estimatedFare': 212.0, 'distanceKm': 16.2, 'durationMins': 41.0});
      }
      return _json(404, {'success': false, 'error': 'not found'});
    });
    final api = ApiClient(
      baseUrl: 'http://test.local',
      tokenProvider: SessionManager(storage: InMemorySecureStorageService()),
      idempotencyManager: IdempotencyManager(),
      dio: dio,
    );
    final store = LocalTripProjectionStore();
    final service = CustomerTripService(
      apiClient: api,
      projectionStore: store,
      persistenceService: InMemoryLocalPersistenceService(),
      idempotencyManager: IdempotencyManager(),
    );
    return CustomerTripController(tripService: service, projectionStore: store);
  }

  Widget host(CustomerTripController c) => MaterialApp(
        theme: VaayuTheme.dark(),
        home: Scaffold(body: CustomerBookingSheet(controller: c)),
      );

  setUp(() => requests = []);

  Future<void> pick(WidgetTester tester, Key row, String typed) async {
    await tester.tap(find.byKey(row));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('address_search_field')), typed);
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('address_result_0')));
    await tester.pumpAndSettle();
  }

  Future<void> next(WidgetTester tester) async {
    await tester.ensureVisible(find.byKey(const Key('booking_next')));
    await tester.tap(find.byKey(const Key('booking_next')));
    await tester.pumpAndSettle();
  }

  Future<void> fillParcel(WidgetTester tester, {String weight = 'weight_15'}) async {
    for (final k in [weight, 'goods_Documents', 'prohibited_declaration']) {
      await tester.ensureVisible(find.byKey(ValueKey(k)));
      await tester.tap(find.byKey(ValueKey(k)));
      await tester.pumpAndSettle();
    }
  }

  /// Both addresses, then through people and parcel to the vehicle step.
  Future<void> toVehicles(WidgetTester tester, {String weight = 'weight_15'}) async {
    await pick(tester, const ValueKey('pickup_address_row'), 'charminar');
    await pick(tester, const ValueKey('drop_address_row'), 'kukatpally');
    await next(tester);
    await next(tester);
    await fillParcel(tester, weight: weight);
    await next(tester);
  }

  testWidgets('starts empty, lists the server vehicles, and prices only after both addresses are chosen', (tester) async {
    await tester.pumpWidget(host(controllerAgainst()));
    await tester.pumpAndSettle();

    expect(find.text('Where should the driver collect the parcel?'), findsOneWidget);
    expect(find.text('Where should it be delivered?'), findsOneWidget);
    expect(find.byKey(const ValueKey('booking_step_header')), findsOneWidget);
    expect(find.text('Where to?'), findsOneWidget);
    expect(find.text('Step 1 of 5'), findsNothing, reason: 'the step number is no longer shown');
    expect(tester.widget<VaayuButton>(find.byKey(const Key('booking_next'))).onPressed, isNull,
        reason: 'cannot continue without addresses');
    expect(find.textContaining('Charminar'), findsNothing);
    expect(requests.where((r) => r.path.endsWith('/api/trips/estimate')), isEmpty);

    await pick(tester, const ValueKey('pickup_address_row'), 'charminar');
    expect(find.text('Charminar, Old City, Hyderabad'), findsOneWidget);
    expect(requests.where((r) => r.path.endsWith('/api/trips/estimate')), isEmpty);

    await pick(tester, const ValueKey('drop_address_row'), 'kukatpally');
    expect(find.text('KPHB Colony, Kukatpally, Hyderabad'), findsOneWidget);
    await next(tester);
    await next(tester);
    await fillParcel(tester);
    await next(tester);
    expect(find.text('Choose a vehicle'), findsOneWidget);
    expect(find.text('Vaayu Express (2W)'), findsOneWidget);
    expect(find.text('Up to 750 kg • Home shifting'), findsOneWidget);

    final estimate = requests.lastWhere((r) => r.path.endsWith('/api/trips/estimate'));
    final body = Map<String, dynamic>.from(estimate.data as Map);
    expect(body['vehicleId'], 'v_2w');
    expect(find.text('₹212'), findsWidgets);
  });

  testWidgets('step 1: a line between pickup and drop, shortcuts below, and no "none free nearby" line', (tester) async {
    await tester.pumpWidget(host(controllerAgainst()));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('pickup_drop_divider')), findsOneWidget);
    expect(find.byKey(const ValueKey('quick_book_later')), findsOneWidget);
    expect(find.byKey(const ValueKey('quick_outstation')), findsOneWidget);
    expect(find.textContaining('free near the pickup'), findsNothing);

    await tester.tap(find.byKey(const ValueKey('quick_book_later')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('quick_later_note')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('quick_book_later')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('quick_later_note')), findsNothing);
  });

  testWidgets('when the default bike cannot do the trip, the next vehicle that can is chosen and priced', (tester) async {
    await tester.pumpWidget(host(controllerAgainst(bikeBlocked: true)));
    await tester.pumpAndSettle();
    await toVehicles(tester);
    await tester.pumpAndSettle();

    final last = requests.lastWhere((r) => r.path.endsWith('/api/trips/estimate'));
    expect(Map<String, dynamic>.from(last.data as Map)['vehicleId'], 'v_ace');
    expect(find.text('₹1515'), findsNothing);
    expect(find.text('₹4017'), findsWidgets);
    expect(find.byKey(const Key('booking_vehicle_blocked')), findsNothing);
  });

  testWidgets('a parcel heavier than a bike can carry moves the choice to a vehicle that can', (tester) async {
    await tester.pumpWidget(host(controllerAgainst()));
    await tester.pumpAndSettle();
    await pick(tester, const ValueKey('pickup_address_row'), 'charminar');
    await pick(tester, const ValueKey('drop_address_row'), 'kukatpally');
    await next(tester);
    await next(tester);
    expect(find.byKey(const Key('booking_weight_needed')), findsOneWidget);

    await fillParcel(tester, weight: 'weight_100');
    expect(find.byKey(const Key('booking_weight_needed')), findsNothing);
    await next(tester);
    expect(find.textContaining('carries up to 20 kg'), findsOneWidget, reason: 'the bike card says why it is greyed out');
    final last = requests.lastWhere((r) => r.path.endsWith('/api/trips/estimate'));
    expect(Map<String, dynamic>.from(last.data as Map)['vehicleId'], 'v_ace');
  });

  testWidgets('the price names its vehicle and booking waits for the goods type', (tester) async {
    await tester.pumpWidget(host(controllerAgainst()));
    await tester.pumpAndSettle();
    await pick(tester, const ValueKey('pickup_address_row'), 'charminar');
    await pick(tester, const ValueKey('drop_address_row'), 'kukatpally');
    await next(tester);
    await next(tester);
    await tester.ensureVisible(find.byKey(const ValueKey('weight_15')));
    await tester.tap(find.byKey(const ValueKey('weight_15')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('booking_goods_needed')), findsOneWidget);
    await tester.ensureVisible(find.byKey(const ValueKey('goods_Electronics')));
    await tester.tap(find.byKey(const ValueKey('goods_Electronics')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('booking_goods_needed')), findsNothing);
    await fillParcel(tester);
    await next(tester);
    expect(find.text('for Vaayu Express (2W)'), findsOneWidget);
  });

  testWidgets('booking waits for the no-prohibited-items tick, and the banned list opens', (tester) async {
    await tester.pumpWidget(host(controllerAgainst()));
    await tester.pumpAndSettle();
    await pick(tester, const ValueKey('pickup_address_row'), 'charminar');
    await pick(tester, const ValueKey('drop_address_row'), 'kukatpally');
    await next(tester);
    await next(tester);
    await tester.ensureVisible(find.byKey(const ValueKey('weight_15')));
    await tester.tap(find.byKey(const ValueKey('weight_15')));
    await tester.ensureVisible(find.byKey(const ValueKey('goods_Documents')));
    await tester.tap(find.byKey(const ValueKey('goods_Documents')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('booking_declaration_needed')), findsOneWidget);

    await tester.ensureVisible(find.byKey(const ValueKey('prohibited_list_button')));
    await tester.tap(find.byKey(const ValueKey('prohibited_list_button')));
    await tester.pumpAndSettle();
    expect(find.textContaining('Gas cylinders'), findsOneWidget);
    Navigator.of(tester.element(find.byKey(const ValueKey('prohibited_list_sheet')))).pop();
    await tester.pumpAndSettle();

    await tester.ensureVisible(find.byKey(const ValueKey('prohibited_declaration')));
    await tester.tap(find.byKey(const ValueKey('prohibited_declaration')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('booking_declaration_needed')), findsNothing);
  });

  testWidgets('a new booking does not show the price left from the previous one', (tester) async {
    final c = controllerAgainst();
    await tester.pumpWidget(host(c));
    await tester.pumpAndSettle();
    await toVehicles(tester);
    expect(find.text('₹212'), findsWidgets);

    // The customer finishes that booking and opens a fresh sheet with empty addresses.
    await tester.pumpWidget(const MaterialApp(home: SizedBox()));
    await tester.pumpWidget(host(c));
    await tester.pumpAndSettle();
    expect(find.text('Where should the driver collect the parcel?'), findsOneWidget);
    expect(find.text('₹212'), findsNothing);
  });

  testWidgets('a server that cannot be reached gives a plain message, not a technical one', (tester) async {
    await tester.pumpWidget(host(controllerAgainst(connectionFails: true)));
    await tester.pumpAndSettle();

    expect(find.textContaining("Can't reach Vaayu right now"), findsOneWidget);
    expect(find.textContaining('RequestOptions'), findsNothing);
  });

  testWidgets('helpers: hidden until priced, 0 to 2, and each change asks the server for a new price', (tester) async {
    estimateBodies.clear();
    final c = controllerAgainst();
    await tester.pumpWidget(host(c));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('booking_helpers_row')), findsNothing);
    await toVehicles(tester);
    await tester.ensureVisible(find.byKey(const Key('booking_helpers_row')));
    expect(find.byKey(const Key('booking_helpers_row')), findsOneWidget);
    expect(estimateBodies.last['helperCount'], 0);
    // Cannot go below zero.
    expect(tester.widget<IconButton>(find.byKey(const Key('booking_helpers_minus'))).onPressed, isNull);

    await tester.tap(find.byKey(const Key('booking_helpers_plus')));
    await tester.pumpAndSettle();
    expect(estimateBodies.last['helperCount'], 1);
    expect(find.text('1 helper to load and unload'), findsOneWidget);
    await tester.tap(find.byKey(const Key('booking_helpers_plus')));
    await tester.pumpAndSettle();
    expect(estimateBodies.last['helperCount'], 2);
    expect(find.text('2 helpers to load and unload'), findsOneWidget);
    // Cannot go above two.
    expect(tester.widget<IconButton>(find.byKey(const Key('booking_helpers_plus'))).onPressed, isNull);

    await tester.tap(find.byKey(const Key('booking_helpers_minus')));
    await tester.pumpAndSettle();
    expect(estimateBodies.last['helperCount'], 1);
  });
}

ResponseBody _json(int status, Map<String, dynamic> body) =>
    ResponseBody.fromString(jsonEncode(body), status, headers: {
      'content-type': ['application/json'],
    });

class _Adapter implements HttpClientAdapter {
  final Future<ResponseBody> Function(RequestOptions options) _handler;
  _Adapter(this._handler);

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<dynamic>? requestStream, Future<void>? cancelFuture) =>
      _handler(options);

  @override
  void close({bool force = false}) {}
}
