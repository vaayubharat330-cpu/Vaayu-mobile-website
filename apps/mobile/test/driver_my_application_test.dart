import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/presentation/screens/driver/driver_my_application_screen.dart';

ApiClient _api(Future<ResponseBody> Function(RequestOptions o) handler) {
  final dio = Dio();
  dio.httpClientAdapter = _Adapter(handler);
  return ApiClient(baseUrl: 'http://test.local', tokenProvider: SessionManager(storage: InMemorySecureStorageService()), idempotencyManager: IdempotencyManager(), dio: dio);
}

ResponseBody _json(Object body, [int status = 200]) => ResponseBody.fromString(jsonEncode(body), status, headers: {'content-type': ['application/json']});

class _Adapter implements HttpClientAdapter {
  final Future<ResponseBody> Function(RequestOptions options) _handler;
  _Adapter(this._handler);
  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<dynamic>? requestStream, Future<void>? cancelFuture) => _handler(options);
  @override
  void close({bool force = false}) {}
}

void main() {
  testWidgets('shows the stage and messages; a bad date is explained, good details are saved', (tester) async {
    Map? sent;
    final api = _api((o) async {
      if (o.path.endsWith('/api/driver/messages')) {
        return _json({'success': true, 'status': 'POLICE_PENDING', 'messages': [{'text': 'Welcome to Vaayu.'}]});
      }
      sent = o.data as Map;
      if ((sent!['date_of_birth'] as String).startsWith('2015')) {
        return _json({'success': false, 'error': 'You must be at least 18 years old.'}, 400);
      }
      return _json({'success': true});
    });
    await tester.pumpWidget(MaterialApp(home: DriverMyApplicationScreen(apiClient: api, driverId: 'drv1')));
    await tester.pumpAndSettle();
    expect(find.text('Documents verified. Police check is next'), findsOneWidget);
    expect(find.text('Welcome to Vaayu.'), findsOneWidget);

    await tester.enterText(find.byKey(const ValueKey('app_dob')), '2015-01-01');
    await tester.enterText(find.byKey(const ValueKey('app_contact_name')), 'Lakshmi');
    await tester.enterText(find.byKey(const ValueKey('app_contact_phone')), '9000011111');
    await tester.ensureVisible(find.byKey(const ValueKey('app_save')));
    await tester.tap(find.byKey(const ValueKey('app_save')));
    await tester.pumpAndSettle();
    expect(find.text('You must be at least 18 years old.'), findsOneWidget);

    await tester.enterText(find.byKey(const ValueKey('app_dob')), '1992-02-02');
    await tester.tap(find.byKey(const ValueKey('app_save')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('app_saved')), findsOneWidget);
    expect(((sent!['emergency_contact']) as Map)['phone'], '9000011111');
  });
}
