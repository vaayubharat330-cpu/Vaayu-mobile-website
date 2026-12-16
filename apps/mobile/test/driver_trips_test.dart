import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/domain/driver/driver_trips_models.dart';
import 'package:vaayu_mobile/domain/wallet/wallet_service.dart';
import 'package:vaayu_mobile/presentation/screens/driver/driver_trips_screen.dart';

Map<String, dynamic> _earnings({bool empty = false}) => {
      'success': true,
      'earnings': {
        'today': {'trips': 2, 'walletEarnings': 120.0, 'cashCollected': 188.0, 'total': 308.0},
        'period': {'trips': 5, 'walletEarnings': 300.0, 'cashCollected': 400.0, 'total': 700.0},
        'days': [{'date': '2026-12-06', 'isToday': true, 'trips': 2, 'walletEarnings': 120.0, 'cashCollected': 188.0, 'total': 308.0}],
        'trips': empty
            ? []
            : [
                {'tripId': 'ORD-HYD-20261206-AB12CD', 'completedAt': '2026-12-06T06:30:00.000Z', 'pickupAddress': 'Cyber Towers, Madhapur', 'dropAddress': 'Charminar, Old City', 'fare': 188, 'paymentMethod': 'CASH', 'earned': null, 'cashCollected': 188},
                {'tripId': 'ORD-HYD-20261206-EF34GH', 'completedAt': '2026-12-06T04:10:00.000Z', 'pickupAddress': 'Ameerpet', 'dropAddress': 'Gachibowli', 'fare': 150, 'paymentMethod': 'WALLET', 'earned': 120, 'cashCollected': 0},
                {'tripId': 'ORD-HYD-20261205-ZZ99YY', 'completedAt': '2026-12-05T04:10:00.000Z', 'pickupAddress': 'Kukatpally', 'dropAddress': 'Uppal', 'fare': 210, 'paymentMethod': 'WALLET', 'earned': null, 'cashCollected': 0},
              ],
        'note': 'Wallet trips: what was credited to you after commission and GST.',
      },
    };

ApiClient _api(Future<ResponseBody> Function(RequestOptions) h) {
  final dio = Dio();
  dio.httpClientAdapter = _Adapter(h);
  return ApiClient(baseUrl: 'http://test.local', tokenProvider: SessionManager(storage: InMemorySecureStorageService()), idempotencyManager: IdempotencyManager(), dio: dio);
}

void main() {
  test('trip rows read cash, wallet and still-crediting trips', () {
    final s = DriverEarningsSummary.fromJson(_earnings()['earnings'] as Map<String, dynamic>, days: 7);
    expect(s.todayTotal, 308);
    expect(s.periodTrips, 5);
    expect(s.trips.length, 3);
    expect(s.trips[0].isCash, isTrue);
    expect(s.trips[0].moneyLabel, 'Cash ₹188 collected');
    expect(s.trips[1].moneyLabel, 'Wallet ₹120 earned');
    expect(s.trips[2].moneyLabel, 'Wallet payment, crediting soon');
    expect(s.trips[0].shortId, 'AB12CD');
    // Deduction = fare minus what was credited; none for cash or a credit still on its way.
    expect(s.trips[0].deduction, isNull);
    expect(s.trips[1].deduction, 30);
    expect(s.trips[2].deduction, isNull);
    expect(s.periodDeductions, 30);
    expect(s.deductionTrips, 1);
  });

  testWidgets('the screen shows totals and trips, opens a trip, and loads 30 days on request', (tester) async {
    final requested = <String>[];
    final dio = Dio();
    dio.httpClientAdapter = _Adapter((o) async {
      requested.add('${o.path}?days=${o.queryParameters['days']}');
      return ResponseBody.fromString(jsonEncode(_earnings()), 200, headers: {'content-type': ['application/json']});
    });
    final api = ApiClient(baseUrl: 'http://test.local', tokenProvider: SessionManager(storage: InMemorySecureStorageService()), idempotencyManager: IdempotencyManager(), dio: dio);
    await tester.pumpWidget(MaterialApp(home: DriverTripsScreen(walletService: WalletService(apiClient: api))));
    await tester.pumpAndSettle();

    expect(find.text('₹308'), findsOneWidget);
    expect(find.text('₹700'), findsOneWidget);
    expect(find.text('Earned, last 7 days'), findsOneWidget);
    expect(find.textContaining('Cyber Towers, Madhapur'), findsOneWidget);
    expect(find.textContaining('Wallet payment, crediting soon'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('trip_ORD-HYD-20261206-AB12CD')));
    await tester.pumpAndSettle();
    expect(find.text('Trip AB12CD'), findsOneWidget);
    expect(find.text('Cash from the customer'), findsOneWidget);
    expect(find.text('Vaayu commission and GST'), findsNothing);
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();
    expect(find.textContaining('kept from 1 wallet trip: ₹30'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('trip_ORD-HYD-20261206-EF34GH')));
    await tester.pumpAndSettle();
    expect(find.text('Vaayu commission and GST'), findsOneWidget);
    expect(find.text('− ₹30'), findsOneWidget);
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();

    await tester.tap(find.text('30 days'));
    await tester.pumpAndSettle();
    expect(requested.first, endsWith('days=7'));
    expect(requested.last, endsWith('days=30'));
  });

  testWidgets('a driver rates the customer once; the form is gone afterwards', (tester) async {
    final posted = <Map<String, dynamic>>[];
    final api = _api((o) async {
      if (o.path.endsWith('/api/feedback/submit')) {
        posted.add(Map<String, dynamic>.from(o.data as Map));
        return ResponseBody.fromString(jsonEncode({'success': true}), 200, headers: {'content-type': ['application/json']});
      }
      return ResponseBody.fromString(jsonEncode(_earnings()), 200, headers: {'content-type': ['application/json']});
    });
    await tester.pumpWidget(MaterialApp(home: DriverTripsScreen(walletService: WalletService(apiClient: api), apiClient: api, driverId: 'drv1')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('trip_ORD-HYD-20261206-AB12CD')));
    await tester.pumpAndSettle();

    // Send stays off until a star is chosen.
    expect(tester.widget<FilledButton>(find.byKey(const ValueKey('rate_send'))).onPressed, isNull);
    await tester.tap(find.byKey(const ValueKey('rate_star_4')));
    await tester.tap(find.byKey(const ValueKey('rate_tag_Polite')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('rate_send')));
    await tester.pumpAndSettle();

    expect(posted.single['trip_id'], 'ORD-HYD-20261206-AB12CD');
    expect(posted.single['rating'], 4);
    expect(posted.single['tags'], ['Polite']);
    expect(posted.single['driver_id'], 'drv1');

    await tester.tap(find.byKey(const ValueKey('trip_ORD-HYD-20261206-AB12CD')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('trip_rated')), findsOneWidget);
    expect(find.byKey(const ValueKey('rate_send')), findsNothing);
  });

  testWidgets('no trips shows a plain message and a failed load shows retry', (tester) async {
    final dio = Dio();
    dio.httpClientAdapter = _Adapter((o) async => ResponseBody.fromString(jsonEncode(_earnings(empty: true)), 200, headers: {'content-type': ['application/json']}));
    final api = ApiClient(baseUrl: 'http://test.local', tokenProvider: SessionManager(storage: InMemorySecureStorageService()), idempotencyManager: IdempotencyManager(), dio: dio);
    await tester.pumpWidget(MaterialApp(home: DriverTripsScreen(walletService: WalletService(apiClient: api))));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('trips_empty')), findsOneWidget);

    final bad = Dio();
    bad.httpClientAdapter = _Adapter((o) async => ResponseBody.fromString('{}', 500, headers: {'content-type': ['application/json']}));
    final badApi = ApiClient(baseUrl: 'http://test.local', tokenProvider: SessionManager(storage: InMemorySecureStorageService()), idempotencyManager: IdempotencyManager(), dio: bad);
    await tester.pumpWidget(MaterialApp(home: DriverTripsScreen(key: UniqueKey(), walletService: WalletService(apiClient: badApi))));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('trips_retry')), findsOneWidget);
  });
}

class _Adapter implements HttpClientAdapter {
  final Future<ResponseBody> Function(RequestOptions options) _handler;
  _Adapter(this._handler);
  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<dynamic>? requestStream, Future<void>? cancelFuture) => _handler(options);
  @override
  void close({bool force = false}) {}
}
