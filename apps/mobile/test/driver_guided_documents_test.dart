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

const _allGroups = ['selfie', 'aadhaar', 'pan', 'bank', 'license', 'rc', 'puc', 'insurance', 'vehicle'];

/// Everything missing except the groups named in [done]; by default the first four steps are done so the licence is asked first.
Map<String, dynamic> _missing({List<String> done = const ['selfie', 'aadhaar', 'pan', 'bank']}) => {
      'documents': [],
      'kyc_summary': {
        'status': 'PENDING',
        'checklist': {
          for (final g in _allGroups)
            g: done.contains(g)
                ? {'uploaded': true, 'verified': true, 'status': 'VERIFIED', 'messages': []}
                : {'uploaded': false, 'verified': false, 'status': 'MISSING', 'messages': []},
        },
      },
    };

Map<String, dynamic> _saved() => {'success': true, 'status': 'APPLIED', 'messages': [], 'details': {'fullName': 'Ravi', 'currentAddress': {'line': 'x', 'city': 'y', 'pincode': '500001'}}};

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
      if (o.path.endsWith('/api/driver/messages')) return _json(_saved());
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
    expect(find.text('Vehicle RC'), findsOneWidget);
    expect(find.text('Step 6 / 9'), findsOneWidget);
    // Optional steps can be skipped.
    await tester.tap(find.byKey(const ValueKey('guide_skip')));
    await tester.pumpAndSettle();
    expect(find.text('Pollution certificate (PUC)'), findsOneWidget);
  });

  testWidgets('the speaker button mutes the voice', (tester) async {
    final api = _api((o) async => o.path.endsWith('/consent') ? _json({'success': true, 'consent': {'version': 'v1'}}) : o.path.endsWith('/api/driver/messages') ? _json(_saved()) : _json(_missing()));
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
      if (o.path.endsWith('/api/driver/messages')) return _json(_saved());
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

  testWidgets('asks name and address first; typed bank details replace the passbook photo', (tester) async {
    final posted = <Map>[];
    final api = _api((o) async {
      if (o.path.endsWith('/consent')) return _json({'success': true, 'consent': {'version': 'v1'}});
      if (o.path.endsWith('/api/driver/messages')) return _json({'success': true, 'status': 'APPLIED', 'messages': [], 'details': {}});
      if (o.path.endsWith('/personal-details')) {
        final body = Map<String, dynamic>.from(o.data as Map);
        posted.add(body);
        if (body['full_name'] == 'Ra') return _json({'success': false, 'error': 'Enter your full name as it is on your documents.'}, 400);
        return _json({'success': true});
      }
      return _json(_missing(done: ['selfie', 'aadhaar', 'pan']));
    });
    final voice = _FakeVoice();
    await tester.pumpWidget(MaterialApp(home: DriverGuidedDocumentsScreen(apiClient: api, driverId: 'drv1', voice: voice, takePhoto: (c, t, s) async => null)));
    await tester.pumpAndSettle();
    expect(find.text('About you'), findsOneWidget);
    expect(voice.spoken.last, contains('tell us about you'));
    await tester.enterText(find.byKey(const ValueKey('guide_name')), 'Ra');
    await tester.enterText(find.byKey(const ValueKey('guide_address')), '12 MG Road, Ameerpet');
    await tester.enterText(find.byKey(const ValueKey('guide_city')), 'Hyderabad');
    await tester.enterText(find.byKey(const ValueKey('guide_pincode')), '500016');
    await tester.drag(find.byType(ListView), const Offset(0, -500));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('guide_save_profile')));
    await tester.pumpAndSettle();
    expect(find.text('Enter your full name as it is on your documents.'), findsOneWidget);
    await tester.enterText(find.byKey(const ValueKey('guide_name')), 'Ravi Kumar Reddy');
    await tester.drag(find.byType(ListView), const Offset(0, -500));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('guide_save_profile')));
    await tester.pumpAndSettle();
    expect((posted.last['current_address'] as Map)['pincode'], '500016');

    // The next step is the bank passbook, with the typed alternative.
    expect(find.text('Bank passbook'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('guide_type_bank')));
    await tester.pumpAndSettle();
    expect(voice.spoken.last, contains('Type your bank details'));
    await tester.enterText(find.byKey(const ValueKey('guide_holder')), 'Ravi Kumar Reddy');
    await tester.enterText(find.byKey(const ValueKey('guide_ifsc')), 'SBIN0001234');
    await tester.enterText(find.byKey(const ValueKey('guide_account')), '123456789012');
    await tester.drag(find.byType(ListView), const Offset(0, -500));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('guide_save_bank')));
    await tester.pumpAndSettle();
    expect((posted.last['bank'] as Map)['ifsc'], 'SBIN0001234');
    expect(find.text('Driving licence'), findsOneWidget);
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
