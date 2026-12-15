import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/domain/wallet/wallet_service.dart';
import 'package:vaayu_mobile/presentation/screens/driver/driver_earnings_screen.dart';

class _Adapter implements HttpClientAdapter {
  final Map<String, Object> routes;
  _Adapter(this.routes);
  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<dynamic>? requestStream, Future<void>? cancelFuture) async {
    final body = routes.entries.firstWhere((e) => options.path.contains(e.key), orElse: () => const MapEntry('', {'success': true})).value;
    return ResponseBody.fromString(jsonEncode(body), 200, headers: {'content-type': ['application/json']});
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  testWidgets('Driver Earnings: week total, pocket, tips and the four statements', (tester) async {
    tester.view.physicalSize = const Size(1080, 3000);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);

    final dio = Dio();
    dio.httpClientAdapter = _Adapter({
      '/api/driver/wallet': {
        'success': true,
        'wallet': {
          'withdrawable': 853.45, 'heldForPayout': 0, 'gateway': 'SIMULATED',
          'limits': {'payoutMin': 100, 'payoutMax': 50000},
          'transactions': [],
          'payouts': [
            {'id': 'p1', 'amount': 500, 'status': 'PAID', 'upiId': 'ravi@upi', 'createdAt': '2026-12-08T06:00:00Z'},
            {'id': 'p0', 'amount': 300, 'status': 'PAID', 'upiId': 'ravi@upi', 'createdAt': '2026-12-01T06:00:00Z'},
          ],
        },
      },
      '/api/driver/earnings': {
        'success': true,
        'earnings': {
          'days': [
            {'date': '2026-12-12', 'isToday': true, 'trips': 2, 'walletEarnings': 160, 'cashCollected': 200, 'tips': 20, 'total': 380},
            {'date': '2026-12-06', 'isToday': false, 'trips': 1, 'walletEarnings': 0, 'cashCollected': 150, 'tips': 0, 'total': 150},
          ],
          'today': {'trips': 2, 'total': 380},
          'period': {'trips': 3, 'total': 530},
          'trips': [
            {'tripId': 'TRIP_AAA111', 'completedAt': '2026-12-12T05:00:00Z', 'pickupAddress': 'Madhapur, Hyd', 'dropAddress': 'Kondapur, Hyd', 'fare': 200, 'paymentMethod': 'WALLET', 'earned': 160, 'cashCollected': 0, 'tip': 20, 'customerRating': 5},
            {'tripId': 'TRIP_BBB222', 'completedAt': '2026-12-12T04:00:00Z', 'fare': 200, 'paymentMethod': 'CASH', 'earned': null, 'cashCollected': 200, 'tip': 0},
            {'tripId': 'TRIP_CCC333', 'completedAt': '2026-12-06T04:00:00Z', 'fare': 150, 'paymentMethod': 'CASH', 'earned': null, 'cashCollected': 150, 'tip': 0},
          ],
          'note': '',
        },
      },
    });
    final api = ApiClient(baseUrl: 'http://127.0.0.1:9', tokenProvider: SessionManager(storage: InMemorySecureStorageService()), idempotencyManager: IdempotencyManager(), dio: dio);
    await tester.pumpWidget(MaterialApp(
      home: DriverEarningsScreen(walletService: WalletService(apiClient: api), cashLimit: 500, cashInHand: 200, now: DateTime(2026, 12, 12, 19)),
    ));
    await tester.pumpAndSettle();

    expect(find.text('Earnings: 7 Dec - 13 Dec →'), findsOneWidget);
    expect(find.text('₹380'), findsOneWidget); // only this week's day counts
    expect(find.text('₹853.45'), findsOneWidget);
    expect(find.text('₹500'), findsWidgets); // cash limit and this week's payout
    expect(find.text('Customer tips this week'), findsNothing); // the tips row was removed from the page

    Future<void> open(String key) async {
      await tester.tap(find.byKey(ValueKey(key)));
      await tester.pumpAndSettle();
    }

    Future<void> back() async {
      await tester.pageBack();
      await tester.pumpAndSettle();
    }

    await open('driver_payout_tile');
    expect(find.byKey(const Key('payout_statement')), findsOneWidget);
    expect(find.byKey(const ValueKey('payout_row_0')), findsOneWidget);
    expect(find.text('Earlier'), findsOneWidget);
    await back();

    await open('driver_pocket_statement');
    expect(find.byKey(const ValueKey('pocket_row_4')), findsOneWidget); // 3 trips + 2 payouts
    await back();

    await open('driver_deduction_statement');
    expect(find.byKey(const Key('statement_total')), findsOneWidget);
    expect(find.text('₹40'), findsOneWidget); // fare 200 - credited 160
    expect(find.byKey(const ValueKey('deduction_row_1')), findsNothing);
    await back();

    await open('driver_tips_statement');
    expect(find.byKey(const ValueKey('tip_row_0')), findsOneWidget);
    expect(find.byKey(const ValueKey('tip_row_1')), findsNothing);
    await back();

    await open('driver_deposit');
    expect(find.byKey(const Key('driver_deposit_sheet')), findsOneWidget);
  });
}
