import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/domain/driver/driver_application_service.dart';
import 'package:vaayu_mobile/presentation/screens/driver/driver_application_screen.dart';

/// A new driver applies from the Partner app with the same steps as the web driver page.
void main() {
  late List<RequestOptions> requests;
  late bool failFirstUpload;

  ApiClient api() {
    final dio = Dio();
    dio.httpClientAdapter = _Adapter((o) async {
      requests.add(o);
      final p = o.path;
      if (p.endsWith('/api/vehicles')) {
        return _json(200, {'success': true, 'vehicles': [
          {'id': 'v_2w', 'name': 'VAAYU Express (2W)', 'capacityKg': 20},
          {'id': 'v_ace', 'name': 'VAAYU Ace', 'capacityKg': 750},
        ]});
      }
      if (p.endsWith('/api/auth/send-otp')) return _json(200, {'success': true, 'maskedEmail': 'ra***@gmail.com'});
      if (p.endsWith('/api/driver/register/verify-phone')) return _json(200, {'success': true, 'verificationId': 'ver_1'});
      if (p.endsWith('/api/driver/register/document')) {
        if (failFirstUpload) {
          failFirstUpload = false;
          return _json(500, {'success': false, 'error': 'Storage is busy. Try again.'});
        }
        return _json(200, {'success': true});
      }
      if (p.endsWith('/api/driver/register')) return _json(201, {'success': true, 'application': {'id': 'app_77', 'status': 'PENDING'}});
      return _json(404, {'success': false, 'error': 'not found'});
    });
    return ApiClient(
      baseUrl: 'http://test.local',
      tokenProvider: SessionManager(storage: InMemorySecureStorageService()),
      idempotencyManager: IdempotencyManager(),
      dio: dio,
    );
  }

  setUp(() {
    requests = [];
    failFirstUpload = false;
  });

  Future<void> fillToVerify(WidgetTester tester) async {
    await tester.pumpWidget(MaterialApp(
      home: DriverApplicationScreen(apiClient: api(), takePhoto: (_, title, selfie) async => 'data:image/jpeg;base64,AAAA'),
    ));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('apply_name')), 'Ravi Kumar');
    await tester.enterText(find.byKey(const Key('apply_phone')), '9876500003');
    await tester.enterText(find.byKey(const Key('apply_email')), 'ravi@gmail.com');
    await tester.tap(find.byKey(const Key('apply_vehicle')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('VAAYU Ace (up to 750 kg)').last);
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('apply_licence')), 'TS0920190001234');
    await tester.ensureVisible(find.byKey(const Key('apply_continue')));
    await tester.tap(find.byKey(const Key('apply_continue')));
    await tester.pumpAndSettle();

    await tester.enterText(find.byKey(const Key('apply_plate')), 'ts 09 ea 4589');
    await tester.tap(find.byKey(const Key('apply_continue')));
    await tester.pumpAndSettle();

    // Continue without photos is refused.
    await tester.tap(find.byKey(const Key('apply_continue')));
    await tester.pumpAndSettle();
    expect(find.textContaining('Add these photos first'), findsOneWidget);
    for (final key in driverApplicationPhotos.keys) {
      await tester.tap(find.byKey(Key('apply_photo_$key')));
      await tester.pumpAndSettle();
    }
    await tester.ensureVisible(find.byKey(const Key('apply_continue')));
    await tester.tap(find.byKey(const Key('apply_continue')));
    await tester.pumpAndSettle();
    expect(find.textContaining('ra***@gmail.com'), findsOneWidget);
  }

  testWidgets('details, vehicle, photos and code produce a pending application', (tester) async {
    await fillToVerify(tester);
    await tester.enterText(find.byKey(const Key('apply_code')), '123456');
    await tester.tap(find.byKey(const Key('apply_submit')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('apply_done')), findsOneWidget);
    expect(find.textContaining('app_77'), findsOneWidget);
    final sendOtp = Map<String, dynamic>.from(requests.firstWhere((r) => r.path.endsWith('/send-otp')).data as Map);
    expect(sendOtp['appType'], 'DRIVER');
    expect(requests.where((r) => r.path.endsWith('/register/document')).length, 4);
    final register = Map<String, dynamic>.from(requests.lastWhere((r) => r.path.endsWith('/api/driver/register')).data as Map);
    expect(register['vehicleNumber'], 'TS09EA4589');
    expect(register['vehicleId'], 'v_ace');
    expect(register['ownershipType'], 'SELF');
    expect(register['verificationId'], 'ver_1');
  });

  testWidgets('a failed photo upload can be retried without a new code', (tester) async {
    failFirstUpload = true;
    await fillToVerify(tester);
    await tester.enterText(find.byKey(const Key('apply_code')), '123456');
    await tester.tap(find.byKey(const Key('apply_submit')));
    await tester.pumpAndSettle();
    expect(find.text('Storage is busy. Try again.'), findsOneWidget);

    await tester.tap(find.byKey(const Key('apply_submit')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('apply_done')), findsOneWidget);
    expect(requests.where((r) => r.path.endsWith('/verify-phone')).length, 1);
  });

  test('vehicle number check matches the server rule', () {
    expect(DriverApplicationService.validVehicleNumber('TS09EA4589'), isTrue);
    expect(DriverApplicationService.validVehicleNumber('ts 9 e 4589'), isTrue);
    expect(DriverApplicationService.validVehicleNumber('4589'), isFalse);
    expect(DriverApplicationService.cleanPhone('+91 98765 00003'), '9876500003');
    expect(DriverApplicationService.cleanPhone('12345'), isNull);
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
