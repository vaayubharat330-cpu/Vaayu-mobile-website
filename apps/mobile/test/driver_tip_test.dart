import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/presentation/common/widgets/vaayu_button.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/api_error.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/persistence/local_persistence_service.dart';
import 'package:vaayu_mobile/core/projection/projection_store.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/core/theme/vaayu_theme.dart';
import 'package:vaayu_mobile/domain/customer/customer_models.dart';
import 'package:vaayu_mobile/domain/customer/customer_trip_service.dart';
import 'package:vaayu_mobile/domain/driver/driver_trips_models.dart';
import 'package:vaayu_mobile/domain/wallet/wallet_service.dart';
import 'package:vaayu_mobile/presentation/screens/customer/customer_orders_screen.dart';
import 'package:vaayu_mobile/presentation/state/customer_trip_controller.dart';

Map<String, dynamic> _trip(String id, {String? driver = 'Ravi', Map<String, dynamic>? tip, String status = 'DELIVERED'}) => {
      'id': id,
      'status': status,
      'pickupAddress': 'Ameerpet',
      'dropAddress': 'Gachibowli',
      'totalFare': 150,
      'createdAt': '2026-12-07T04:10:00.000Z',
      if (driver != null) 'driver': {'name': driver},
      if (tip != null) 'tip': tip,
    };

void main() {
  test('history items: only a delivered trip with a driver and no tip can be tipped', () {
    expect(TripHistoryItem.fromJson(_trip('A')).canTip, isTrue);
    final tipped = TripHistoryItem.fromJson(_trip('B', tip: {'amountPaise': 2000}));
    expect(tipped.tipAmount, 20);
    expect(tipped.canTip, isFalse);
    expect(TripHistoryItem.fromJson(_trip('C', driver: null)).canTip, isFalse);
    expect(TripHistoryItem.fromJson(_trip('D', status: 'IN_TRANSIT')).canTip, isFalse);
    expect(TripHistoryItem.fromJson(_trip('E', status: 'CANCELLED')).canTip, isFalse);
  });

  test('driver trip rows and the summary carry tips', () {
    final s = DriverEarningsSummary.fromJson({
      'today': {'trips': 1, 'total': 170.0},
      'period': {'trips': 2, 'total': 320.0},
      'days': [],
      'trips': [
        {'tripId': 'T1', 'fare': 150, 'paymentMethod': 'CASH', 'cashCollected': 150, 'tip': 20},
        {'tripId': 'T2', 'fare': 150, 'paymentMethod': 'CASH', 'cashCollected': 150},
      ],
    });
    expect(s.trips[0].tip, 20);
    expect(s.trips[1].tip, 0);
    expect(s.periodTips, 20);
  });

  test('WalletService.tipDriver posts the trip and amount, returns the new balance, and surfaces the server message', () async {
    final bodies = <Map<String, dynamic>>[];
    var fail = false;
    final dio = Dio();
    dio.httpClientAdapter = _Adapter((o) async {
      bodies.add(Map<String, dynamic>.from(o.data as Map));
      return fail
          ? _json(402, {'success': false, 'error': {'code': 'INSUFFICIENT_WALLET_BALANCE', 'message': 'Wallet balance ₹5 is less than the tip. Top up your wallet first.'}})
          : _json(200, {'success': true, 'amount': 50, 'balance': 450});
    });
    final svc = WalletService(apiClient: ApiClient(baseUrl: 'http://test.local', tokenProvider: SessionManager(storage: InMemorySecureStorageService()), idempotencyManager: IdempotencyManager(), dio: dio));
    expect(await svc.tipDriver(tripId: 'T1', amount: 50), 450);
    expect(bodies.single, {'trip_id': 'T1', 'amount': 50.0});
    fail = true;
    await expectLater(svc.tipDriver(tripId: 'T1', amount: 50), throwsA(isA<ApiException>().having((e) => e.message, 'message', contains('Top up your wallet'))));
  });

  group('orders screen', () {
    CustomerTripController controller() {
      final dio = Dio();
      dio.httpClientAdapter = _Adapter((o) async {
        if (o.path.endsWith('/api/trips/history')) {
          return _json(200, {
            'success': true,
            'trips': [
              _trip('TRIP_OPEN'),
              _trip('TRIP_DONE', tip: {'amountPaise': 2000}),
              _trip('TRIP_NODRIVER', driver: null),
            ],
          });
        }
        return _json(404, {'success': false});
      });
      final api = ApiClient(baseUrl: 'http://test.local', tokenProvider: SessionManager(storage: InMemorySecureStorageService()), idempotencyManager: IdempotencyManager(), dio: dio);
      final store = LocalTripProjectionStore();
      final service = CustomerTripService(apiClient: api, projectionStore: store, persistenceService: InMemoryLocalPersistenceService(), idempotencyManager: IdempotencyManager());
      return CustomerTripController(tripService: service, projectionStore: store);
    }

    Future<void> open(WidgetTester tester, Future<void> Function(String, int, List<String>, String) onRate) async {
      await tester.pumpWidget(MaterialApp(theme: VaayuTheme.dark(), home: CustomerOrdersScreen(controller: controller(), onRate: onRate)));
      await tester.pumpAndSettle();
      await tester.tap(find.descendant(of: find.byType(SegmentedButton<String>), matching: find.text('Delivered')));
      await tester.pumpAndSettle();
    }

    testWidgets('delivered trips with a driver offer Rate and feedback, not a tip; a sent tip still shows', (tester) async {
      await open(tester, (_, __, ___, ____) async {});
      expect(find.byKey(const ValueKey('rate_TRIP_OPEN')), findsOneWidget);
      expect(find.byKey(const ValueKey('rate_TRIP_NODRIVER')), findsNothing);
      expect(find.text('Tip your driver'), findsNothing);
      expect(find.text('You tipped ₹20'), findsOneWidget);
    });

    testWidgets('stars, a tag and a comment are sent, and the sheet closes', (tester) async {
      final sent = <(String, int, List<String>, String)>[];
      await open(tester, (id, r, t, c) async => sent.add((id, r, t, c)));
      await tester.tap(find.byKey(const ValueKey('rate_TRIP_OPEN')));
      await tester.pumpAndSettle();
      expect(find.text('Rate Ravi'), findsOneWidget);
      // Nothing to send until a star is chosen.
      expect(tester.widget<VaayuButton>(find.byKey(const ValueKey('rate_send'))).onPressed, isNull);
      await tester.tap(find.byKey(const ValueKey('rate_star_5')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('rate_tag_On time')));
      await tester.enterText(find.byKey(const ValueKey('rate_comment')), 'Quick and careful');
      await tester.tap(find.byKey(const ValueKey('rate_send')));
      await tester.pumpAndSettle();
      expect(sent.single.$1, 'TRIP_OPEN');
      expect(sent.single.$2, 5);
      expect(sent.single.$3, ['On time']);
      expect(sent.single.$4, 'Quick and careful');
      expect(find.text('Rate Ravi'), findsNothing);
    });

    testWidgets('a refused rating stays open and shows the reason', (tester) async {
      await open(tester, (_, __, ___, ____) async => throw const ApiException('Ratings can be added for 7 days after delivery.', statusCode: 409));
      await tester.tap(find.byKey(const ValueKey('rate_TRIP_OPEN')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('rate_star_2')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('rate_send')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('rate_error')), findsOneWidget);
      expect(find.text('Rate Ravi'), findsOneWidget);
    });
  });
}

ResponseBody _json(int status, Map<String, dynamic> body) =>
    ResponseBody.fromString(jsonEncode(body), status, headers: {'content-type': ['application/json']});

class _Adapter implements HttpClientAdapter {
  final Future<ResponseBody> Function(RequestOptions) _handler;
  _Adapter(this._handler);

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<dynamic>? requestStream, Future<void>? cancelFuture) => _handler(options);

  @override
  void close({bool force = false}) {}
}
