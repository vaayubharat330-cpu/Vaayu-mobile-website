import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/projection/local_trip_projection.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/core/theme/vaayu_theme.dart';
import 'package:vaayu_mobile/presentation/screens/customer/share_tracking_button.dart';

class _Adapter implements HttpClientAdapter {
  final Future<ResponseBody> Function(RequestOptions) h;
  _Adapter(this.h);
  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<dynamic>? s, Future<void>? c) => h(o);
  @override
  void close({bool force = false}) {}
}

ApiClient _api(Object body, {int status = 200}) => ApiClient(
      baseUrl: 'http://test.local',
      tokenProvider: SessionManager(storage: InMemorySecureStorageService()),
      idempotencyManager: IdempotencyManager(),
      dio: Dio()
        ..httpClientAdapter = _Adapter((o) async =>
            ResponseBody.fromString(jsonEncode(body), status, headers: {'content-type': ['application/json']})),
    );

void main() {
  test('the link uses the public address the server names and keeps the token secret-safe', () async {
    final api = _api({'success': true, 'links': [{'kind': 'public', 'url': 'https://vaayu.example/'}]});
    expect(await buildTrackingLink(api, 'abc-DEF_123'), 'https://vaayu.example/t/abc-DEF_123');
  });

  test('no link when the server gives no address', () async {
    expect(await buildTrackingLink(_api({'success': true, 'links': []}), 'tok'), isNull);
    expect(await buildTrackingLink(_api({'success': false}, status: 500), 'tok'), isNull);
  });

  testWidgets('tapping Share opens WhatsApp and Copy choices', (tester) async {
    final api = _api({'success': true, 'links': [{'kind': 'public', 'url': 'https://vaayu.example'}]});
    await tester.pumpWidget(MaterialApp(
      theme: VaayuTheme.light(),
      home: Scaffold(body: ShareTrackingButton(apiClient: api, token: 'tok', receiverName: 'Asha')),
    ));
    await tester.tap(find.byKey(const Key('trip_share_open')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('share_whatsapp')), findsOneWidget);
    expect(find.byKey(const Key('share_copy')), findsOneWidget);
    expect(find.textContaining('Asha'), findsOneWidget);
  });

  test('the tracking token survives saving and loading a trip', () {
    final t = LocalTripProjection.fromServerTrip({'id': 'T1', 'status': 'DRIVER_ASSIGNED', 'version': 1, 'trackingToken': 'secret-1'});
    expect(t.trackingToken, 'secret-1');
    expect(LocalTripProjection.fromJson(t.toJson()).trackingToken, 'secret-1');
  });
}
