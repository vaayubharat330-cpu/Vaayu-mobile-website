import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/core/theme/vaayu_theme.dart';
import 'package:vaayu_mobile/domain/auth/auth_service.dart';
import 'package:vaayu_mobile/presentation/screens/auth/login_screen.dart';

/// Sign-in codes go by email while SMS is not set up. A number with no email on file is asked for one.
void main() {
  late List<Map<String, dynamic>> sentBodies;

  AuthService authServiceAnswering() {
    final dio = Dio();
    dio.httpClientAdapter = _Adapter((options) async {
      final body = options.data is Map ? Map<String, dynamic>.from(options.data as Map) : <String, dynamic>{};
      sentBodies.add(body);
      if (options.path.endsWith('/api/auth/send-otp')) {
        if (body['email'] == null) {
          return _json(400, {
            'success': false,
            'code': 'EMAIL_REQUIRED',
            'error': 'Enter your email address. We will send the sign-in code there.',
          });
        }
        return _json(200, {
          'success': true,
          'challengeId': 'otp_1',
          'maskedPhone': '+91 98******10',
          'maskedEmail': 's****@gmail.com',
          'channel': 'EMAIL',
          'resendAfterSeconds': 30,
        });
      }
      return _json(404, {'success': false, 'error': 'not found'});
    });
    final sessions = SessionManager(storage: InMemorySecureStorageService());
    final api = ApiClient(baseUrl: 'http://test.local', tokenProvider: sessions, idempotencyManager: IdempotencyManager(), dio: dio);
    return AuthService(apiClient: api, sessionManager: sessions);
  }

  Widget host(AuthService auth, {SignInRole? fixedRole}) => MaterialApp(
        theme: VaayuTheme.dark(),
        home: LoginScreen(authService: auth, onSignedIn: (_) {}, fixedRole: fixedRole),
      );

  setUp(() => sentBodies = []);

  testWidgets('asks for an email once when the number has none, then shows where the code went', (tester) async {
    await tester.pumpWidget(host(authServiceAnswering()));

    expect(find.byKey(const Key('login_email')), findsNothing);
    await tester.enterText(find.byKey(const Key('login_phone')), '9876543210');
    await tester.tap(find.byKey(const Key('login_send_code')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('login_email')), findsOneWidget);
    expect(find.textContaining('Enter your email address'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('login_email')), 'not-an-email');
    await tester.tap(find.byKey(const Key('login_send_code')));
    await tester.pumpAndSettle();
    expect(sentBodies.length, 1, reason: 'an invalid email is caught before calling the server');

    await tester.enterText(find.byKey(const Key('login_email')), 'suraj@gmail.com');
    await tester.tap(find.byKey(const Key('login_send_code')));
    await tester.pumpAndSettle();

    expect(sentBodies.last['email'], 'suraj@gmail.com');
    expect(find.text('Sent to s****@gmail.com'), findsOneWidget);
  });

  testWidgets('sign in accepts the account email instead of a mobile number', (tester) async {
    await tester.pumpWidget(host(authServiceAnswering()));
    expect(find.text('Mobile number or email'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('login_phone')), 'Suraj@Gmail.com');
    await tester.tap(find.byKey(const Key('login_send_code')));
    await tester.pumpAndSettle();
    // The server is told the email as the identifier; no mobile number is invented.
    expect(sentBodies.first['identifier'], 'suraj@gmail.com');
    expect(sentBodies.first.containsKey('phone'), isFalse);
  });

  test('sign in identity: email or number, sign up needs the number', () {
    expect(AuthService.loginIdentity('a@b.com', isSignUp: false), {'identifier': 'a@b.com'});
    expect(AuthService.loginIdentity('98765 43210', isSignUp: false), {'phone': '9876543210'});
    expect(() => AuthService.loginIdentity('a@b', isSignUp: false), throwsA(anything));
    expect(() => AuthService.loginIdentity('a@b.com', isSignUp: true), throwsA(anything));
  });

  testWidgets('a new account asks for an email up front', (tester) async {
    await tester.pumpWidget(host(authServiceAnswering()));
    await tester.tap(find.text('New to VAAYU? Create an account'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('login_email')), findsOneWidget);
  });

  testWidgets('an app with a fixed role hides the customer / driver choice', (tester) async {
    await tester.pumpWidget(host(authServiceAnswering(), fixedRole: SignInRole.driver));
    expect(find.text('Driver partner'), findsNothing);
    expect(find.text('Customer'), findsNothing);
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
