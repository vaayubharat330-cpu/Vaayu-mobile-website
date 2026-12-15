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

const _place = PlaceResult(title: 'Gachibowli', subtitle: 'Hyderabad', address: 'Gachibowli, Hyderabad', lat: 17.44, lng: 78.35);

Widget _app(BusinessService s) => MaterialApp(
      theme: VaayuTheme.dark(),
      home: Scaffold(
        body: BusinessModeScreen(
          service: s,
          phone: '+919876500001',
          contactName: 'Test',
          search: (q) async => [_place],
          modeSwitch: const SizedBox(),
        ),
      ),
    );

const _merchant = {'id': 'm1', 'businessName': 'Sri Hardware', 'category': 'Retail Store', 'phone': '+919876500001', 'verificationStatus': 'PENDING_REVIEW', 'walletBalance': 1200};

void main() {
  testWidgets('a number with no business shows the setup form and registers it', (tester) async {
    Map<String, dynamic>? sent;
    final service = _service((o) async {
      if (o.path.endsWith('/api/auth/switch-profile')) return _j(404, {'success': false, 'code': 'PROFILE_NOT_REGISTERED', 'error': 'none'});
      if (o.path.endsWith('/api/merchant/register')) {
        sent = Map<String, dynamic>.from(o.data as Map);
        return _j(200, {'success': true, 'merchant': _merchant, 'token': 'biz-token'});
      }
      if (o.path.endsWith('/api/merchant/orders')) return _j(200, {'success': true, 'count': 0, 'completedCount': 0, 'totalSpend': 0, 'orders': []});
      if (o.path.endsWith('/api/merchant/sla-metrics')) return _j(200, {'success': true, 'metrics': {'totalOrders': 0, 'deliveredOrders': 0, 'slaTier': 'NO_DATA', 'totalBreaches': 0}});
      if (o.path.endsWith('/api/merchant/profile')) return _j(200, {'success': true, 'merchant': _merchant});
      return _j(404, {'success': false});
    });
    await tester.pumpWidget(_app(service));
    await tester.pumpAndSettle();
    expect(find.text('Set up your business'), findsOneWidget);

    await tester.enterText(find.byKey(const ValueKey('biz_name')), 'Sri Hardware');
    await tester.enterText(find.byKey(const ValueKey('biz_gstin')), 'BADGST');
    await tester.ensureVisible(find.byKey(const ValueKey('biz_submit')));
    await tester.tap(find.byKey(const ValueKey('biz_submit')));
    await tester.pump();
    expect(find.byKey(const ValueKey('biz_error')), findsOneWidget);
    expect(sent, isNull);

    await tester.enterText(find.byKey(const ValueKey('biz_gstin')), '36ABCDE1234F1Z5');
    await tester.ensureVisible(find.byKey(const ValueKey('biz_submit')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('biz_submit')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('biz_error')), findsNothing);
    expect(sent!['businessName'], 'Sri Hardware');
    expect(sent!['phone'], '+919876500001');
    expect(find.text('Sri Hardware'), findsWidgets);
    expect(find.text('In review'), findsOneWidget);
    // Home is longer now: performance sits below the wallet and quick actions.
    await tester.scrollUntilVisible(find.byKey(const ValueKey('biz_sla_none')), 200, scrollable: find.byType(Scrollable).first);
    expect(find.byKey(const ValueKey('biz_sla_none')), findsOneWidget);
  });

  testWidgets('pasting a list finds each address and books the deliveries once', (tester) async {
    Map<String, dynamic>? booked;
    final service = _service((o) async {
      if (o.path.endsWith('/api/auth/switch-profile')) return _j(200, {'success': true, 'token': 'biz-token'});
      expect(o.headers['Authorization'], 'Bearer biz-token');
      if (o.path.endsWith('/api/merchant/profile')) return _j(200, {'success': true, 'merchant': {..._merchant, 'verificationStatus': 'VERIFIED'}});
      if (o.path.endsWith('/api/merchant/orders')) return _j(200, {'success': true, 'count': 0, 'completedCount': 0, 'totalSpend': 0, 'orders': []});
      if (o.path.endsWith('/api/merchant/sla-metrics')) return _j(200, {'success': true, 'metrics': {'totalOrders': 0, 'deliveredOrders': 0, 'slaTier': 'NO_DATA', 'totalBreaches': 0}});
      if (o.path.endsWith('/api/merchant/parse-csv')) {
        return _j(200, {'success': true, 'validRows': [
          {'rowNumber': 1, 'pickupAddress': 'Kukatpally', 'dropAddress': 'Gachibowli', 'recipientPhone': '9876543210', 'weightKg': 40, 'vehicleCategory': 'v_ace', 'errors': []},
        ], 'invalidRows': [
          {'rowNumber': 2, 'pickupAddress': '', 'dropAddress': 'x', 'recipientPhone': '12', 'weightKg': 0, 'vehicleCategory': '', 'errors': ['Phone number is not valid']},
        ]});
      }
      if (o.path.endsWith('/api/merchant/batch-booking')) {
        booked = Map<String, dynamic>.from(o.data as Map);
        return _j(200, {'success': true, 'count': 1, 'totalFare': 420, 'trips': [], 'dispatch': {}});
      }
      return _j(404, {'success': false});
    });
    await tester.pumpWidget(_app(service));
    await tester.pumpAndSettle();
    expect(find.text('Verified'), findsOneWidget);

    await tester.tap(find.text('Book'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('biz_csv_tile')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('biz_csv')), 'Kukatpally, Gachibowli, 9876543210, 40, v_ace');
    await tester.tap(find.byKey(const ValueKey('biz_csv_import')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('draft_0')), findsOneWidget);
    expect(find.textContaining('Row 2', skipOffstage: false), findsOneWidget);

    await tester.ensureVisible(find.byKey(const ValueKey('biz_book')));
    await tester.tap(find.byKey(const ValueKey('biz_book')));
    await tester.pumpAndSettle();
    final list = booked!['bookings'] as List;
    expect(list.length, 1);
    expect((list.first as Map)['dropLat'], 17.44);
    expect((list.first as Map)['recipientPhone'], '9876543210');
    expect(booked!['idempotencyKey'], isNotNull);
  });
}
