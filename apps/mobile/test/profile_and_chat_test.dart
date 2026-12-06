import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/domain/chat/trip_chat_service.dart';
import 'package:vaayu_mobile/domain/profile/profile_service.dart';
import 'package:vaayu_mobile/presentation/screens/common/profile_screen.dart';
import 'package:vaayu_mobile/presentation/screens/common/trip_chat_screen.dart';

/// "My details" (profile and notification choices) and the chat between sender and driver.
void main() {
  late List<RequestOptions> requests;
  late Map<String, dynamic> profile;
  late List<Map<String, dynamic>> messages;
  var failSave = false;

  ApiClient api() {
    final dio = Dio();
    dio.httpClientAdapter = _Adapter((o) async {
      requests.add(o);
      final p = o.path;
      Map<String, dynamic> body() => o.data is Map ? Map<String, dynamic>.from(o.data as Map) : jsonDecode(o.data.toString()) as Map<String, dynamic>;
      if (p.endsWith('/api/customer/profile') && o.method == 'GET') return _json(200, {'success': true, 'profile': profile});
      if (p.endsWith('/api/customer/profile') && o.method == 'POST') {
        if (failSave) return _json(400, {'success': false, 'error': 'Your email address cannot be removed: your sign-in codes are sent there.'});
        final b = body();
        profile = {...profile, 'name': b['name'], 'email': b['email'], 'city': b['city'], 'preferences': b['preferences']};
        return _json(200, {'success': true, 'profile': profile});
      }
      if (p.endsWith('/api/chat/messages')) return _json(200, {'success': true, 'messages': messages});
      if (p.endsWith('/api/chat/send')) {
        final m = {'id': 'msg_${messages.length + 1}', 'senderRole': 'CUSTOMER', 'senderName': 'Asha', 'messageText': body()['messageText'], 'timestamp': '2026-12-06T10:00:00.000Z'};
        messages.add(m);
        return _json(200, {'success': true, 'message': m});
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
    failSave = false;
    profile = {
      'name': 'Asha Rao',
      'phone': '9876500001',
      'email': 'asha@example.com',
      'city': 'Hyderabad',
      'preferences': {'language': 'en', 'notifySms': true, 'notifyWhatsapp': false},
    };
    messages = [
      {'id': 'msg_0', 'senderRole': 'DRIVER', 'senderName': 'Ravi', 'messageText': 'I am at the gate', 'timestamp': '2026-12-06T09:58:00.000Z'},
    ];
  });

  testWidgets('My details shows the saved values and saves a change', (tester) async {
    await tester.pumpWidget(MaterialApp(home: ProfileScreen(service: ProfileService(apiClient: api()))));
    await tester.pumpAndSettle();
    expect(find.widgetWithText(TextField, 'Asha Rao'), findsOneWidget);
    expect(find.text('9876500001'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('profile_name')), 'Asha R');
    await tester.tap(find.byKey(const Key('profile_whatsapp')));
    await tester.pump();
    await tester.tap(find.byKey(const Key('profile_save')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('profile_saved')), findsOneWidget);
    final post = requests.lastWhere((r) => r.method == 'POST');
    final sent = post.data is Map ? post.data as Map : jsonDecode(post.data.toString()) as Map;
    expect(sent['name'], 'Asha R');
    expect((sent['preferences'] as Map)['notifyWhatsapp'], true);
  });

  testWidgets('My details refuses a bad email before asking the server, and shows the server\'s own message', (tester) async {
    await tester.pumpWidget(MaterialApp(home: ProfileScreen(service: ProfileService(apiClient: api()))));
    await tester.pumpAndSettle();

    await tester.enterText(find.byKey(const Key('profile_email')), 'not-an-email');
    await tester.tap(find.byKey(const Key('profile_save')));
    await tester.pump();
    expect(find.text('Please enter a valid email address.'), findsOneWidget);
    expect(requests.where((r) => r.method == 'POST'), isEmpty);

    failSave = true;
    await tester.enterText(find.byKey(const Key('profile_email')), '');
    await tester.tap(find.byKey(const Key('profile_save')));
    await tester.pumpAndSettle();
    expect(find.textContaining('cannot be removed'), findsOneWidget);
  });

  testWidgets('Chat shows both sides, sends a message and keeps it on the right', (tester) async {
    await tester.pumpWidget(MaterialApp(
      home: TripChatScreen(service: TripChatService(apiClient: api()), tripId: 'ORD1', myRole: 'CUSTOMER', pollEvery: const Duration(minutes: 5)),
    ));
    await tester.pumpAndSettle();
    expect(find.text('I am at the gate'), findsOneWidget);
    expect(find.text('Ravi'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('chat_input')), 'Coming down now');
    await tester.tap(find.byKey(const Key('chat_send')));
    await tester.pumpAndSettle();
    expect(find.text('Coming down now'), findsOneWidget);
    expect(find.text('Ravi'), findsOneWidget);
    final sentReq = requests.lastWhere((r) => r.path.endsWith('/api/chat/send'));
    final sent = sentReq.data is Map ? sentReq.data as Map : jsonDecode(sentReq.data.toString()) as Map;
    expect(sent['tripId'], 'ORD1');
    expect(sent['messageText'], 'Coming down now');
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('Chat with no messages invites the first one; empty text is not sent', (tester) async {
    messages = [];
    await tester.pumpWidget(MaterialApp(
      home: TripChatScreen(service: TripChatService(apiClient: api()), tripId: 'ORD1', myRole: 'DRIVER', otherPartyLabel: 'the sender', pollEvery: const Duration(minutes: 5)),
    ));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('chat_empty')), findsOneWidget);
    await tester.enterText(find.byKey(const Key('chat_input')), '   ');
    await tester.tap(find.byKey(const Key('chat_send')));
    await tester.pumpAndSettle();
    expect(requests.where((r) => r.path.endsWith('/api/chat/send')), isEmpty);
    await tester.pumpWidget(const SizedBox());
  });
}

class _Adapter implements HttpClientAdapter {
  final Future<ResponseBody> Function(RequestOptions options) _handler;
  _Adapter(this._handler);

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<dynamic>? requestStream, Future<void>? cancelFuture) => _handler(options);

  @override
  void close({bool force = false}) {}
}

ResponseBody _json(int status, Map<String, dynamic> body) =>
    ResponseBody.fromString(jsonEncode(body), status, headers: {
      'content-type': ['application/json'],
    });
