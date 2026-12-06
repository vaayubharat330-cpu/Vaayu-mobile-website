import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/core/theme/vaayu_theme.dart';
import 'package:vaayu_mobile/domain/fleet/fleet_service.dart';
import 'package:vaayu_mobile/presentation/screens/driver/driver_fleet_screen.dart';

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

FleetService _service(Future<ResponseBody> Function(RequestOptions) h) => FleetService(driverClient: _api(h), fleetDio: _dio(h));

ApiClient _api(Future<ResponseBody> Function(RequestOptions) h) {
  final dio = _dio(h);
  return ApiClient(baseUrl: 'http://test.local', tokenProvider: SessionManager(storage: InMemorySecureStorageService()), idempotencyManager: IdempotencyManager(), dio: dio);
}

void main() {
  testWidgets('a fleet owner sees totals and drivers and can assign a vehicle', (tester) async {
    final calls = <String>[];
    Map<String, dynamic>? assigned;
    final service = _service((o) async {
      calls.add('${o.method} ${o.path}');
      if (o.path.endsWith('/api/auth/switch-profile')) return _j(200, {'success': true, 'token': 'fleet-token'});
      expect(o.headers['Authorization'], 'Bearer fleet-token');
      if (o.path.endsWith('/api/fleet/profile')) return _j(200, {'success': true, 'fleetOwner': {'companyName': 'Sri Lakshmi Movers', 'verificationStatus': 'VERIFIED'}});
      if (o.path.endsWith('/api/fleet/summary')) return _j(200, {'success': true, 'summary': {'totalVehicles': 2, 'totalDrivers': 2, 'onlineDrivers': 1, 'earningsToday': 840, 'totalTrips': 12, 'city': 'Hyderabad'}});
      if (o.path.endsWith('/api/fleet/drivers')) {
        return _j(200, {'success': true, 'drivers': [
          {'id': 'drv_1', 'name': 'Ravi', 'phone': '+91 98765 00004', 'status': 'ONLINE', 'vehicleId': 'v_ace', 'vehicleName': 'VAAYU Ace', 'vehicleNumber': 'TS09AB1234', 'kycStatus': 'APPROVED', 'todayEarnings': 540},
          {'id': 'drv_2', 'name': 'Sita', 'phone': '+91 98765 00005', 'status': 'OFFLINE', 'kycStatus': 'PENDING', 'todayEarnings': 300},
        ]});
      }
      if (o.path.endsWith('/api/fleet/assign-driver')) {
        assigned = Map<String, dynamic>.from(o.data as Map);
        return _j(200, {'success': true, 'message': 'Vehicle assignment saved.'});
      }
      return _j(404, {'success': false});
    });
    await tester.pumpWidget(MaterialApp(theme: VaayuTheme.dark(), home: DriverFleetScreen(service: service)));
    await tester.pumpAndSettle();

    expect(find.text('Sri Lakshmi Movers'), findsOneWidget);
    expect(find.text('Verified'), findsOneWidget);
    expect(find.text('1 / 2'), findsOneWidget);
    expect(find.text('₹840'), findsOneWidget);
    expect(find.textContaining('Vehicle not assigned'), findsOneWidget);
    expect(find.textContaining('KYC pending'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('assign_btn_drv_2')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('assign_v_3w')));
    await tester.pumpAndSettle();

    expect(assigned, {'driver_id': 'drv_2', 'vehicle_id': 'v_3w'});
    expect(find.text('Vehicle assignment saved.'), findsOneWidget);
    // The driver token is swapped once, not on every call.
    expect(calls.where((c) => c.contains('switch-profile')).length, 1);
  });

  testWidgets('a number with no fleet can register one from the app', (tester) async {
    Map<String, dynamic>? sent;
    var registered = false;
    final service = _service((o) async {
      if (o.path.endsWith('/api/auth/switch-profile')) return _j(404, {'success': false, 'code': 'PROFILE_NOT_REGISTERED', 'error': 'none'});
      if (o.path.endsWith('/api/auth/register-fleet')) {
        sent = Map<String, dynamic>.from(o.data as Map);
        registered = true;
        return _j(201, {'success': true, 'token': 'fleet-token', 'fleetOwner': {'companyName': 'Sri Movers'}});
      }
      if (registered && o.path.endsWith('/api/fleet/profile')) return _j(200, {'success': true, 'fleetOwner': {'companyName': 'Sri Movers', 'verificationStatus': 'PENDING_REVIEW'}});
      if (registered && o.path.endsWith('/api/fleet/summary')) return _j(200, {'success': true, 'summary': {'totalVehicles': 0, 'totalDrivers': 0, 'onlineDrivers': 0, 'earningsToday': 0, 'totalTrips': 0}});
      if (registered && o.path.endsWith('/api/fleet/drivers')) return _j(200, {'success': true, 'drivers': []});
      return _j(404, {'success': false});
    });
    await tester.pumpWidget(MaterialApp(theme: VaayuTheme.dark(), home: DriverFleetScreen(service: service)));
    await tester.pumpAndSettle();
    expect(find.text('Register your fleet'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('fleet_register')));
    await tester.pump();
    expect(find.byKey(const ValueKey('fleet_register_error')), findsOneWidget);
    expect(sent, isNull);

    await tester.enterText(find.byKey(const ValueKey('fleet_company')), 'Sri Movers');
    await tester.tap(find.byKey(const ValueKey('fleet_register')));
    await tester.pumpAndSettle();
    expect(sent!['companyName'], 'Sri Movers');
    expect(sent!['fleetSize'], 2);
    expect(find.text('Sri Movers'), findsOneWidget);
    expect(find.text('In review'), findsOneWidget);
  });

  testWidgets('a fleet waiting for approval says so', (tester) async {
    final service = _service((o) async {
      if (o.path.endsWith('/api/auth/switch-profile')) return _j(200, {'success': true, 'token': 't'});
      return _j(403, {'success': false, 'error': {'code': 'FLEET_NOT_APPROVED', 'message': 'Your fleet is still in review.'}});
    });
    await tester.pumpWidget(MaterialApp(theme: VaayuTheme.dark(), home: DriverFleetScreen(service: service)));
    await tester.pumpAndSettle();
    expect(find.text('Your fleet is still in review.'), findsOneWidget);
  });
}
