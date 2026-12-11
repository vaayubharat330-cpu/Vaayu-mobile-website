import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/domain/support/support_service.dart';
import 'package:vaayu_mobile/presentation/screens/customer/assistant_screen.dart';

/// The Vaayu assistant: opens with the order on the go, answers, and its buttons act in the app.
void main() {
  late List<RequestOptions> requests;
  late bool offline;

  ApiClient api() {
    final dio = Dio();
    dio.httpClientAdapter = _Adapter((o) async {
      requests.add(o);
      if (offline) throw DioException.connectionError(requestOptions: o, reason: 'offline');
      final p = o.path;
      if (p.contains('/api/support/assistant/start')) {
        return _json(200, {
          'success': true,
          'reply': 'Hi Suraj. Your Tata Ace order ORD-1 is on the way to the drop.',
          'actions': [{'type': 'open_tracking', 'label': 'Track live', 'tripId': 'ORD-1'}],
          'suggestions': ['Where is my driver?', 'Show my codes'],
        });
      }
      if (p.endsWith('/api/support/ai-chat')) {
        final body = o.data is Map ? Map<String, dynamic>.from(o.data as Map) : jsonDecode(o.data.toString()) as Map<String, dynamic>;
        return _json(200, {
          'success': true,
          'reply': 'You asked: ${body['query']}. Driver: Ravi.',
          'actions': [
            {'type': 'call', 'label': 'Call driver', 'phone': '9876500000'},
            {'type': 'call_back', 'label': 'Call me back', 'tripId': 'ORD-1'},
            {'type': 'book', 'label': 'Book later', 'start': 'later'},
          ],
          'suggestions': ['Can I cancel?'],
        });
      }
      if (p.endsWith('/api/support/callback-request')) {
        return _json(200, {'success': true, 'message': 'Request sent. Our team will call you back.'});
      }
      return _json(404, {'success': false});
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
    offline = false;
  });

  Future<void> settle(WidgetTester tester) async {
    for (var i = 0; i < 10; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
  }

  testWidgets('opens on the order, answers, and the buttons act', (tester) async {
    final client = api();
    final opened = <String>[];
    final booked = <String>[];
    final dialled = <Uri>[];
    await tester.pumpWidget(MaterialApp(
      home: AssistantScreen(
        service: AssistantService(apiClient: client),
        supportService: SupportService(apiClient: client),
        onOpenTrip: opened.add,
        onBook: booked.add,
        launcher: (u) async {
          dialled.add(u);
          return true;
        },
      ),
    ));
    await settle(tester);
    expect(find.textContaining('Your Tata Ace order ORD-1'), findsOneWidget);
    await tester.tap(find.byKey(const Key('assistant_action_open_tracking')));
    expect(opened, ['ORD-1']);

    await tester.tap(find.text('Show my codes'));
    await settle(tester);
    expect(find.textContaining('You asked: Show my codes'), findsOneWidget);
    final sent = requests.lastWhere((r) => r.path.endsWith('/api/support/ai-chat'));
    final body = sent.data is Map ? sent.data as Map : jsonDecode(sent.data.toString()) as Map;
    expect((body['history'] as List).first['from'], 'bot', reason: 'the chat so far goes along for the team');

    await tester.enterText(find.byKey(const Key('assistant_input')), 'where is my driver');
    await tester.tap(find.byKey(const Key('assistant_send')));
    await settle(tester);
    expect(find.textContaining('You asked: where is my driver'), findsOneWidget);

    await tester.tap(find.byKey(const Key('assistant_action_call')).last);
    await settle(tester);
    expect(dialled.single.toString(), 'tel:9876500000');

    await tester.tap(find.byKey(const Key('assistant_action_book')).last);
    expect(booked, ['later']);

    await tester.tap(find.byKey(const Key('assistant_action_call_back')).last);
    await settle(tester);
    expect(find.text('Request sent. Our team will call you back.'), findsOneWidget);
  });

  testWidgets('offline: says so and lets you try again', (tester) async {
    final client = api();
    await tester.pumpWidget(MaterialApp(home: AssistantScreen(service: AssistantService(apiClient: client))));
    await settle(tester);
    offline = true;
    await tester.enterText(find.byKey(const Key('assistant_input')), 'my bill');
    await tester.tap(find.byKey(const Key('assistant_send')));
    await settle(tester);
    expect(find.textContaining('Could not reach Vaayu'), findsOneWidget);
    offline = false;
    await tester.tap(find.byKey(const Key('assistant_retry')));
    await settle(tester);
    expect(find.textContaining('You asked: my bill'), findsOneWidget);
    expect(find.textContaining('Could not reach Vaayu'), findsNothing);
  });
}

class _Adapter implements HttpClientAdapter {
  final Future<ResponseBody> Function(RequestOptions options) _handler;
  _Adapter(this._handler);

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<dynamic>? requestStream, Future<void>? cancelFuture) =>
      _handler(options);

  @override
  void close({bool force = false}) {}
}

ResponseBody _json(int status, Map<String, dynamic> body) =>
    ResponseBody.fromString(jsonEncode(body), status, headers: {
      Headers.contentTypeHeader: ['application/json'],
    });
