import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/core/theme/vaayu_theme.dart';
import 'package:vaayu_mobile/domain/business/business_service.dart';
import 'package:vaayu_mobile/domain/customer/customer_models.dart';
import 'package:vaayu_mobile/presentation/screens/business/business_mode_screen.dart';
import 'package:vaayu_mobile/presentation/screens/business/business_wallet_fleet_screens.dart';

class _Adapter implements HttpClientAdapter {
  final Future<ResponseBody> Function(RequestOptions) h;
  _Adapter(this.h);
  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<dynamic>? s, Future<void>? c) => h(o);
  @override
  void close({bool force = false}) {}
}

ResponseBody _j(int status, Object body) => ResponseBody.fromString(jsonEncode(body), status, headers: {'content-type': ['application/json']});
Dio _dio(Future<ResponseBody> Function(RequestOptions) h) => Dio()..httpClientAdapter = _Adapter(h);

BusinessService _service(Future<ResponseBody> Function(RequestOptions) h) {
  final api = ApiClient(baseUrl: 'http://test.local', tokenProvider: SessionManager(storage: InMemorySecureStorageService()), idempotencyManager: IdempotencyManager(), dio: _dio(h));
  return BusinessService(customerClient: api, businessDio: _dio(h));
}

Widget _app(Widget w) => MaterialApp(theme: VaayuTheme.dark(), home: w);

void main() {
  testWidgets('the wallet shows the balance and statement, and adding money updates it', (tester) async {
    var balance = 1200.0;
    final entries = <Map<String, dynamic>>[
      {'id': 'e1', 'type': 'TOP_UP', 'amount': 1200, 'createdAt': '2026-12-15T08:00:00Z'},
    ];
    Map<String, dynamic>? sent;
    final service = _service((o) async {
      if (o.path.endsWith('/api/auth/switch-profile')) return _j(200, {'success': true, 'token': 'biz-token'});
      if (o.path.endsWith('/api/merchant/wallet/top-up')) {
        sent = Map<String, dynamic>.from(o.data as Map);
        balance += (sent!['amount'] as num).toDouble();
        entries.insert(0, {'id': 'e2', 'type': 'TOP_UP', 'amount': sent!['amount'], 'createdAt': '2026-12-15T09:00:00Z'});
        return _j(200, {'success': true, 'balance': balance});
      }
      if (o.path.endsWith('/api/merchant/wallet')) return _j(200, {'success': true, 'balance': balance, 'topUpAvailable': true, 'transactions': entries});
      return _j(404, {'success': false});
    });
    await tester.pumpWidget(_app(BusinessWalletScreen(service: service)));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('biz_wallet_balance')), findsOneWidget);
    expect(find.textContaining('1,200'), findsWidgets);
    await tester.tap(find.byKey(const ValueKey('biz_add_500')));
    await tester.pumpAndSettle();
    expect(sent!['amount'], 500);
    expect((sent!['idempotencyKey'] as String).length, greaterThan(8));
    expect(find.textContaining('1,700'), findsWidgets);
    expect(find.text('Money added'), findsNWidgets(2));
  });

  testWidgets('own vehicles: status is plain, only an approved vehicle can be kept for own work', (tester) async {
    bool? keep;
    final service = _service((o) async {
      if (o.path.endsWith('/api/auth/switch-profile')) return _j(200, {'success': true, 'token': 'biz-token'});
      if (o.path.endsWith('/api/merchant/vehicles/own-use')) { keep = (o.data as Map)['keepForOwnUse'] as bool; return _j(200, {'success': true}); }
      if (o.path.endsWith('/api/merchant/vehicles')) {
        return _j(200, {'success': true, 'vehicles': [
          {'id': 'a', 'vehicleId': 'v_ace', 'registrationNumber': 'TS09AB1234', 'status': 'ACTIVE', 'keepForOwnUse': false, 'gstin': null, 'driver': {'name': 'Raju'}, 'schedules': []},
          {'id': 'b', 'vehicleId': 'v_ace', 'registrationNumber': 'TS10CD5678', 'status': 'PENDING_CHECK', 'keepForOwnUse': false, 'gstin': '36ABCDE1234F1Z5', 'schedules': []},
        ]});
      }
      return _j(404, {'success': false});
    });
    await tester.pumpWidget(_app(BusinessVehiclesScreen(service: service)));
    await tester.pumpAndSettle();
    expect(find.text('Approved · free for Vaayu orders'), findsOneWidget);
    expect(find.text('Being checked'), findsOneWidget);
    expect(find.text('Keep for my own work'), findsOneWidget, reason: 'only the approved vehicle has the switch');
    await tester.tap(find.byType(Switch));
    await tester.pumpAndSettle();
    expect(keep, true);
  });

  testWidgets('GST files show the month, the claimable GST for a business with a GST number', (tester) async {
    final service = _service((o) async {
      if (o.path.endsWith('/api/auth/switch-profile')) return _j(200, {'success': true, 'token': 'biz-token'});
      if (o.path.endsWith('/api/merchant/gst/summary')) {
        return _j(200, {'success': true, 'summary': {'orders': 1, 'taxableValue': 100, 'gst': 18, 'total': 118, 'itcEligible': true, 'itcAmount': 18, 'note': 'Claim after your accountant checks it.'},
          'invoices': [{'invoiceNo': 'VBI-ABC', 'date': '2026-12-03', 'orderId': 'T1', 'taxableValue': 100, 'gst': 18, 'total': 118}]});
      }
      return _j(404, {'success': false});
    });
    await tester.pumpWidget(_app(BusinessGstScreen(service: service)));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('gst_orders')), findsOneWidget);
    expect(find.byKey(const ValueKey('gst_itc')), findsOneWidget);
    expect(find.text('VBI-ABC'), findsOneWidget);
  });

  testWidgets('Business home puts the wallet first, links to the right tabs, and shows the fleet at a glance', (tester) async {
    const merchant = {'id': 'm1', 'businessName': 'Sri Hardware', 'category': 'Retail Store', 'phone': '+919876500001', 'verificationStatus': 'VERIFIED', 'walletBalance': 2500};
    final service = _service((o) async {
      if (o.path.endsWith('/api/auth/switch-profile')) return _j(200, {'success': true, 'token': 'biz-token'});
      if (o.path.endsWith('/api/merchant/profile')) return _j(200, {'success': true, 'merchant': merchant});
      if (o.path.endsWith('/api/merchant/orders')) return _j(200, {'success': true, 'count': 0, 'completedCount': 0, 'totalSpend': 0, 'orders': []});
      if (o.path.endsWith('/api/merchant/sla-metrics')) return _j(200, {'success': true, 'metrics': {'totalOrders': 0, 'deliveredOrders': 0, 'slaTier': 'NO_DATA', 'totalBreaches': 0}});
      if (o.path.endsWith('/api/merchant/vehicles')) {
        return _j(200, {'success': true, 'vehicles': [
          {'id': 'a', 'vehicleId': 'v_ace', 'registrationNumber': 'TS09AB1234', 'status': 'ACTIVE', 'keepForOwnUse': false, 'schedules': []},
          {'id': 'b', 'vehicleId': 'v_ace', 'registrationNumber': 'TS10CD5678', 'status': 'PENDING_CHECK', 'keepForOwnUse': false, 'schedules': []},
        ]});
      }
      if (o.path.endsWith('/api/merchant/wallet')) return _j(200, {'success': true, 'balance': 2500, 'topUpAvailable': true, 'transactions': []});
      if (o.path.endsWith('/api/merchant/gst/summary')) return _j(200, {'success': true, 'summary': {'orders': 0, 'taxableValue': 0, 'gst': 0, 'total': 0, 'itcEligible': false, 'itcAmount': 0, 'note': ''}, 'invoices': []});
      return _j(404, {'success': false});
    });
    await tester.pumpWidget(MaterialApp(
      theme: VaayuTheme.dark(),
      home: Scaffold(body: BusinessModeScreen(service: service, phone: '+919876500001', search: (q) async => <PlaceResult>[], modeSwitch: const SizedBox())),
    ));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('biz_home_balance')), findsOneWidget);
    expect(find.text('₹2,500'), findsOneWidget);
    await tester.scrollUntilVisible(find.byKey(const ValueKey('biz_home_fleet_text')), 200, scrollable: find.byType(Scrollable).first);
    expect(find.byKey(const ValueKey('biz_home_fleet_text')), findsOneWidget);
    expect(find.textContaining('1 free for Vaayu orders'), findsOneWidget);
    expect(find.textContaining('1 being checked'), findsOneWidget);
    // Add money goes to the Money tab, which holds the wallet and the GST files.
    await tester.scrollUntilVisible(find.byKey(const ValueKey('biz_home_add_money')), -200, scrollable: find.byType(Scrollable).first);
    await tester.tap(find.byKey(const ValueKey('biz_home_add_money')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('money_tab_gst')), findsOneWidget);
    expect(find.byKey(const ValueKey('biz_add_500')), findsOneWidget);
    // The Fleet tab lists the vehicles.
    await tester.tap(find.text('Fleet'));
    await tester.pumpAndSettle();
    expect(find.text('TS09AB1234'), findsOneWidget);
  });
}
