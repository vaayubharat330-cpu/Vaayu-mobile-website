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
import 'package:vaayu_mobile/presentation/screens/business/business_more_screens.dart';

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

Widget _app(BusinessService s) => MaterialApp(theme: VaayuTheme.dark(), home: BusinessSchedulesScreen(service: s, search: (q) async => [_place]));


void main() {
  testWidgets('no schedules shows the empty message; saving without addresses is refused and sends nothing', (tester) async {
    var posts = 0;
    final service = _service((o) async {
      if (o.path.endsWith('/api/auth/switch-profile')) return _j(200, {'success': true, 'token': 'biz-token'});
      if (o.method == 'POST') posts++;
      return _j(200, {'success': true, 'schedules': []});
    });
    await tester.pumpWidget(_app(service));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('biz_no_schedules')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('biz_new_schedule')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('sched_save')));
    await tester.pumpAndSettle();
    expect(find.text('Choose both the pickup and the drop address.'), findsOneWidget);
    expect(posts, 0);
  });

  testWidgets('a repeating schedule with no days chosen is refused', (tester) async {
    var posts = 0;
    final service = _service((o) async {
      if (o.path.endsWith('/api/auth/switch-profile')) return _j(200, {'success': true, 'token': 'biz-token'});
      if (o.method == 'POST') posts++;
      return _j(200, {'success': true, 'schedules': []});
    });
    await tester.pumpWidget(_app(service));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('biz_new_schedule')));
    await tester.pumpAndSettle();
    for (final d in ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']) {
      await tester.tap(find.byKey(ValueKey('day_$d')));
    }
    await tester.pump();
    for (final key in ['sched_pickup', 'sched_drop']) {
      await tester.tap(find.byKey(ValueKey(key)));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('address_search_field')), 'gachi');
      await tester.pumpAndSettle(const Duration(seconds: 1));
      await tester.tap(find.byKey(const ValueKey('address_result_0')));
      await tester.pumpAndSettle();
    }
    await tester.ensureVisible(find.byKey(const ValueKey('sched_save')));
    await tester.tap(find.byKey(const ValueKey('sched_save')));
    await tester.pumpAndSettle();
    expect(find.text('Choose at least one day.'), findsOneWidget);
    expect(posts, 0);
  });

  testWidgets('a saved schedule is listed and cancelling removes it', (tester) async {
    var cancelled = false;
    String? cancelBody;
    final service = _service((o) async {
      if (o.path.endsWith('/api/auth/switch-profile')) return _j(200, {'success': true, 'token': 'biz-token'});
      if (o.path.endsWith('/api/merchant/schedules/cancel')) {
        cancelled = true;
        cancelBody = jsonEncode(o.data);
        return _j(200, {'success': true});
      }
      if (o.path.endsWith('/api/merchant/schedules')) {
        return _j(200, {'success': true, 'schedules': cancelled ? [] : [
          {'id': 's1', 'type': 'RECURRING', 'timeOfDay': '08:00', 'status': 'ACTIVE', 'daysOfWeek': ['MON', 'WED'], 'vehicleName': 'Tata Ace', 'pickupAddress': 'Godown', 'dropAddress': 'Shop'},
        ]});
      }
      return _j(404, {'success': false});
    });
    await tester.pumpWidget(_app(service));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('schedule_s1')), findsOneWidget);
    expect(find.textContaining('MON, WED at 08:00'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('cancel_s1')));
    await tester.pumpAndSettle();
    expect(cancelBody, contains('s1'));
    expect(find.byKey(const ValueKey('schedule_s1')), findsNothing);
    expect(find.byKey(const ValueKey('biz_no_schedules')), findsOneWidget);
  });
}
