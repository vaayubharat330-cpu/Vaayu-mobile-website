import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/domain/driver/driver_kyc_models.dart';
import 'package:vaayu_mobile/presentation/screens/driver/driver_kyc_status_screen.dart';

Map<String, dynamic> _entry(String status, {List<String> messages = const [], String? by}) =>
    {'uploaded': status != 'MISSING', 'verified': status == 'VERIFIED', 'inReview': status == 'IN_REVIEW', 'status': status, 'messages': messages, 'verifiedBy': by};

void main() {
  test('checklist reads each document status, reasons and the headline', () {
    final c = DriverKycChecklist.fromSummary({
      'status': 'PENDING',
      'checklist': {
        'license': _entry('VERIFIED', by: 'AI'),
        'rc': _entry('ACTION_REQUIRED', messages: ['The vehicle number could not be read correctly. Take the photo again.']),
        'aadhaar': _entry('IN_REVIEW'),
        'pan': _entry('MISSING'),
        'selfie': _entry('IN_REVIEW'),
      },
    });
    expect(c.verifiedCount, 1);
    expect(c.requiredCount, 5);
    expect(c.headline, 'Action needed');
    final rc = c.items.firstWhere((i) => i.group == 'rc');
    expect(rc.needsAction, isTrue);
    expect(rc.messages.single, contains('Take the photo again'));
    expect(c.items.firstWhere((i) => i.group == 'license').verifiedByAi, isTrue);
    expect(c.items.firstWhere((i) => i.group == 'insurance').required, isFalse);
  });

  test('headlines for in-review, upload-more and approved drivers', () {
    final review = DriverKycChecklist.fromSummary({'checklist': {for (final g in ['license', 'rc', 'aadhaar', 'pan', 'selfie']) g: _entry('IN_REVIEW')}});
    expect(review.headline, 'Documents in review');
    final missing = DriverKycChecklist.fromSummary({'checklist': {'license': _entry('VERIFIED')}});
    expect(missing.headline, 'Upload your documents');
    expect(missing.subline, contains('1 of 5'));
    final approved = DriverKycChecklist.fromSummary({'status': 'APPROVED', 'checklist': {for (final g in ['license', 'rc', 'aadhaar', 'pan', 'selfie']) g: _entry('VERIFIED')}});
    expect(approved.headline, 'You are verified');
    expect(approved.subline, contains('All your documents are checked'));
    final byTeam = DriverKycChecklist.fromSummary({'status': 'APPROVED', 'checklist': {'license': _entry('VERIFIED')}});
    expect(byTeam.subline, contains('approved you'));
  });

  testWidgets('the screen lists documents with their status and reasons', (tester) async {
    final dio = Dio();
    dio.httpClientAdapter = _Adapter((o) async => ResponseBody.fromString(jsonEncode({
          'documents': [],
          'kyc_summary': {
            'status': 'PENDING',
            'checklist': {
              'license': _entry('VERIFIED', by: 'AI'),
              'rc': _entry('ACTION_REQUIRED', messages: ['We could not read all the details. Place the document flat in good light and take the photo again.']),
              'aadhaar': _entry('MISSING'),
              'pan': _entry('MISSING'),
              'selfie': _entry('IN_REVIEW'),
            },
          },
        }), 200, headers: {'content-type': ['application/json']}));
    final api = ApiClient(baseUrl: 'http://test.local', tokenProvider: SessionManager(storage: InMemorySecureStorageService()), idempotencyManager: IdempotencyManager(), dio: dio);
    await tester.pumpWidget(MaterialApp(home: DriverKycStatusScreen(apiClient: api, driverId: 'drv1')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('kyc_headline')), findsOneWidget);
    expect(find.text('Action needed'), findsWidgets);
    expect(find.text('Driving licence'), findsOneWidget);
    expect(find.text('Checked automatically'), findsOneWidget);
    expect(find.textContaining('take the photo again'), findsOneWidget);
    expect(find.text('Vehicle insurance (recommended)', skipOffstage: false), findsOneWidget);
    expect(find.text('1 of 5 verified', skipOffstage: false), findsOneWidget);
  });

  testWidgets('a failed load shows a retry button', (tester) async {
    final dio = Dio();
    dio.httpClientAdapter = _Adapter((o) async => ResponseBody.fromString('{}', 500, headers: {'content-type': ['application/json']}));
    final api = ApiClient(baseUrl: 'http://test.local', tokenProvider: SessionManager(storage: InMemorySecureStorageService()), idempotencyManager: IdempotencyManager(), dio: dio);
    await tester.pumpWidget(MaterialApp(home: DriverKycStatusScreen(apiClient: api, driverId: 'drv1')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('kyc_retry')), findsOneWidget);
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
