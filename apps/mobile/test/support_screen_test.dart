import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/domain/support/support_service.dart';
import 'package:vaayu_mobile/presentation/screens/common/support_screen.dart';

/// Help & support: list my requests with replies, raise a new one, ask for a call back.
void main() {
  late List<RequestOptions> requests;
  late List<Map<String, dynamic>> tickets;

  ApiClient api() {
    final dio = Dio();
    dio.httpClientAdapter = _Adapter((o) async {
      requests.add(o);
      final p = o.path;
      if (p.endsWith('/api/support/tickets') && o.method == 'GET') {
        return _json(200, {'success': true, 'tickets': tickets});
      }
      if (p.endsWith('/api/support/tickets/create')) {
        final body = o.data is Map ? Map<String, dynamic>.from(o.data as Map) : jsonDecode(o.data.toString()) as Map<String, dynamic>;
        final t = {
          'id': 'TICK_abc123def456',
          'subject': body['subject'],
          'description': body['description'],
          'category': body['category'],
          'status': 'OPEN',
          'createdAt': '2026-12-05T15:00:00.000Z',
          'replies': [],
        };
        tickets.insert(0, t);
        return _json(200, {'success': true, 'ticket': t});
      }
      if (p.endsWith('/api/support/callback-request')) {
        return _json(200, {'success': true, 'message': 'Request sent. Our team will call you back.'});
      }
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
    tickets = [
      {
        'id': 'TICK_111111aaaaaa',
        'subject': 'Driver was late',
        'category': 'Problem with an order',
        'status': 'IN_PROGRESS',
        'createdAt': '2026-12-04T10:00:00.000Z',
        'replies': [
          {'reply': 'Sorry about that. We have added ₹50 to your wallet.', 'timestamp': '2026-12-04T11:00:00.000Z'},
        ],
      },
    ];
  });

  testWidgets('shows my requests with the support reply', (tester) async {
    await tester.pumpWidget(MaterialApp(home: SupportScreen(service: SupportService(apiClient: api()))));
    await tester.pumpAndSettle();
    expect(find.text('Driver was late'), findsOneWidget);
    expect(find.text('Being looked at'), findsOneWidget);
    expect(find.textContaining('added ₹50 to your wallet'), findsOneWidget);
  });

  testWidgets('raises a new request and it appears in the list', (tester) async {
    await tester.pumpWidget(MaterialApp(home: SupportScreen(service: SupportService(apiClient: api()))));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('support_new_request')));
    await tester.pumpAndSettle();

    // Send stays off until a topic and a short description are given.
    await tester.tap(find.byKey(const Key('support_send')));
    await tester.pumpAndSettle();
    expect(requests.where((r) => r.path.endsWith('/create')), isEmpty);

    await tester.tap(find.byKey(const Key('support_topic_Payment or wallet')));
    await tester.enterText(find.byKey(const Key('support_subject')), 'Wallet charged twice');
    await tester.enterText(find.byKey(const Key('support_details')), 'Order ...571410');
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('support_send')));
    await tester.pumpAndSettle();

    final create = requests.firstWhere((r) => r.path.endsWith('/api/support/tickets/create'));
    final body = Map<String, dynamic>.from(create.data as Map);
    expect(body['category'], 'Payment or wallet');
    expect(body['subject'], 'Wallet charged twice');
    expect(body['description'], 'Order ...571410');
    expect(find.text('Wallet charged twice'), findsOneWidget);
    expect(find.text('Open'), findsOneWidget);
  });

  testWidgets('driver sees driver topics and can ask for a call back', (tester) async {
    await tester.pumpWidget(MaterialApp(home: SupportScreen(service: SupportService(apiClient: api()), isDriver: true)));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('support_call_back')));
    await tester.pumpAndSettle();
    expect(requests.any((r) => r.path.endsWith('/api/support/callback-request')), isTrue);
    expect(find.text('Request sent. Our team will call you back.'), findsOneWidget);

    await tester.tap(find.byKey(const Key('support_new_request')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('support_topic_Earnings or payout')), findsOneWidget);
    expect(find.byKey(const Key('support_topic_Payment or wallet')), findsNothing);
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
