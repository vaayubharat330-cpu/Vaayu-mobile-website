import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/i18n/app_language.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/presentation/screens/driver/driver_guided_documents_screen.dart';

class _FakeVoice implements GuideVoice {
  final spoken = <String>[];
  int stops = 0;
  @override
  Future<void> speak(String text, String language) async => spoken.add('$language:$text');
  @override
  Future<void> stop() async => stops++;
}

Map<String, dynamic> _missing() => {
      'documents': [],
      'kyc_summary': {
        'status': 'PENDING',
        'checklist': {
          for (final g in ['license', 'pan', 'vehicle', 'selfie']) g: {'uploaded': false, 'verified': false, 'status': 'MISSING', 'messages': []},
        },
      },
    };

ApiClient _api(Future<ResponseBody> Function(RequestOptions o) handler) {
  final dio = Dio();
  dio.httpClientAdapter = _Adapter(handler);
  return ApiClient(baseUrl: 'http://test.local', tokenProvider: SessionManager(storage: InMemorySecureStorageService()), idempotencyManager: IdempotencyManager(), dio: dio);
}

ResponseBody _json(Object body, [int status = 200]) => ResponseBody.fromString(jsonEncode(body), status, headers: {'content-type': ['application/json']});

void main() {
  tearDown(() => AppLanguage.code.value = 'en');

  testWidgets('asks for consent first, then each document with a spoken prompt; a bad photo is explained and asked again', (tester) async {
    var consentSaved = false;
    var uploads = 0;
    final uploaded = <String>[];
    final api = _api((o) async {
      if (o.path.endsWith('/api/documents/consent')) {
        if (o.method == 'POST') {
          consentSaved = true;
          return _json({'success': true});
        }
        return _json({'success': true, 'consent': consentSaved ? {'version': 'v1'} : null});
      }
      if (o.path.endsWith('/api/documents/upload')) {
        uploads++;
        uploaded.add((o.data as Map)['doc_type'].toString());
        if (uploads == 1) {
          return _json({'success': false, 'status': 'RETAKE', 'messages': ['The photo is blurry. Hold the phone steady and try again.']}, 422);
        }
        return _json({'success': true, 'verification': {'decision': 'AI_APPROVED'}});
      }
      return _json(_missing());
    });
    final voice = _FakeVoice();
    await tester.pumpWidget(MaterialApp(home: DriverGuidedDocumentsScreen(apiClient: api, driverId: 'drv1', voice: voice, takePhoto: (c, t, s) async => 'data:image/jpeg;base64,AAAA')));
    await tester.pumpAndSettle();

    // Consent comes first and is read out.
    expect(find.text('Before we start'), findsOneWidget);
    expect(voice.spoken.single, startsWith('en:To approve you as a driver'));
    await tester.tap(find.byKey(const ValueKey('guide_agree')));
    await tester.pumpAndSettle();
    expect(consentSaved, isTrue);

    // First document: the licence.
    expect(find.textContaining('driving licence'), findsWidgets);
    expect(voice.spoken.last, contains('driving licence'));
    await tester.tap(find.byKey(const ValueKey('guide_take_photo')));
    await tester.pumpAndSettle();

    // Rejected: the reason is shown and spoken, and the same document is asked again.
    expect(find.text('The photo is blurry. Hold the phone steady and try again.'), findsOneWidget);
    expect(voice.spoken.last, contains('blurry'));
    expect(find.text('Try again'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('guide_take_photo')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 1500));
    await tester.pumpAndSettle();

    // Verified: on to the PAN card.
    expect(uploaded, ['DRIVING_LICENSE', 'DRIVING_LICENSE']);
    expect(find.text('PAN card'), findsOneWidget);
    expect(find.text('Step 2 / 4'), findsOneWidget);
  });

  testWidgets('the speaker button mutes the voice', (tester) async {
    final api = _api((o) async => o.path.endsWith('/consent') ? _json({'success': true, 'consent': {'version': 'v1'}}) : _json(_missing()));
    final voice = _FakeVoice();
    await tester.pumpWidget(MaterialApp(home: DriverGuidedDocumentsScreen(apiClient: api, driverId: 'drv1', voice: voice, takePhoto: (c, t, s) async => null)));
    await tester.pumpAndSettle();
    expect(voice.spoken, hasLength(1)); // already agreed: straight to the licence
    await tester.tap(find.byKey(const ValueKey('guide_mute')));
    await tester.pump();
    expect(voice.stops, greaterThan(0));
    await tester.tap(find.byKey(const ValueKey('guide_take_photo')));
    await tester.pumpAndSettle();
    expect(voice.spoken, hasLength(1)); // nothing more is spoken while muted
  });

  testWidgets('after three bad photos it offers WhatsApp help (when a number is configured)', (tester) async {
    final api = _api((o) async {
      if (o.path.endsWith('/consent')) return _json({'success': true, 'consent': {'version': 'v1'}});
      if (o.path.endsWith('/upload')) return _json({'success': false, 'status': 'RETAKE', 'messages': ['Too dark.']}, 422);
      return _json(_missing());
    });
    await tester.pumpWidget(MaterialApp(home: DriverGuidedDocumentsScreen(apiClient: api, driverId: 'drv1', voice: _FakeVoice(), takePhoto: (c, t, s) async => 'data:image/jpeg;base64,AAAA')));
    await tester.pumpAndSettle();
    for (var i = 0; i < 3; i++) {
      await tester.tap(find.byKey(const ValueKey('guide_take_photo')));
      await tester.pumpAndSettle();
    }
    expect(find.text('Still not working? A person can help you on WhatsApp.'), findsOneWidget);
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
