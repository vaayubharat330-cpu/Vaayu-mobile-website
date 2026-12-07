import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/domain/wallet/wallet_service.dart';
import 'package:vaayu_mobile/presentation/screens/customer/customer_wallet_screen.dart';

class _Adapter implements HttpClientAdapter {
  final Future<ResponseBody> Function(RequestOptions options) _handler;
  _Adapter(this._handler);
  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<dynamic>? requestStream, Future<void>? cancelFuture) => _handler(options);
  @override
  void close({bool force = false}) {}
}

ResponseBody _json(Object body, [int status = 200]) => ResponseBody.fromString(jsonEncode(body), status, headers: {'content-type': ['application/json']});

Map<String, dynamic> _wallet({double balance = 120, bool topUp = true}) => {
      'success': true,
      'wallet': {
        'balance': balance,
        'gateway': 'SIMULATED',
        'topUpAvailable': topUp,
        'limits': {'topUpMin': 10, 'topUpMax': 10000, 'walletMax': 50000},
        'transactions': [],
      },
    };

WalletService _service(Future<ResponseBody> Function(RequestOptions) h) {
  final dio = Dio()..httpClientAdapter = _Adapter(h);
  final api = ApiClient(baseUrl: 'http://test.local', tokenProvider: SessionManager(storage: InMemorySecureStorageService()), idempotencyManager: IdempotencyManager(), dio: dio);
  return WalletService(apiClient: api);
}

Future<void> _open(WidgetTester tester, WalletService s) async {
  await tester.pumpWidget(MaterialApp(home: CustomerWalletScreen(walletService: s)));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('shows the balance and lets the customer add money; the balance is read again afterwards', (tester) async {
    var balance = 120.0;
    final posts = <Map<String, dynamic>>[];
    final s = _service((o) async {
      if (o.path.endsWith('/top-up')) {
        posts.add(Map<String, dynamic>.from(o.data as Map));
        balance += 200;
        return _json({'success': true, 'balance': balance});
      }
      return _json(_wallet(balance: balance));
    });
    await _open(tester, s);
    expect(find.text('₹120.00'), findsOneWidget);
    await tester.tap(find.byKey(const Key('customer_wallet_add_money')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('customer_wallet_topup_amount')), '200');
    await tester.tap(find.byKey(const Key('customer_wallet_topup_submit')));
    await tester.pumpAndSettle();
    expect(posts.length, 1);
    expect(posts.first['amount'], 200);
    expect((posts.first['idempotencyKey'] as String).startsWith('topup_'), isTrue);
    expect(find.text('₹320.00'), findsOneWidget);
  });

  testWidgets('an amount outside the limits is refused with a plain message and nothing is sent', (tester) async {
    var sent = 0;
    final s = _service((o) async {
      if (o.path.endsWith('/top-up')) sent++;
      return _json(_wallet());
    });
    await _open(tester, s);
    await tester.tap(find.byKey(const Key('customer_wallet_add_money')));
    await tester.pumpAndSettle();
    for (final bad in ['5', '20000', '']) {
      await tester.enterText(find.byKey(const Key('customer_wallet_topup_amount')), bad);
      await tester.tap(find.byKey(const Key('customer_wallet_topup_submit')));
      await tester.pumpAndSettle();
    }
    expect(sent, 0);
    expect(find.textContaining('₹10'), findsWidgets);
  });

  testWidgets('when adding money is switched off the button is disabled and says why', (tester) async {
    final s = _service((o) async => _json(_wallet(topUp: false)));
    await _open(tester, s);
    expect(find.text('Adding money is not available right now.'), findsOneWidget);
    await tester.tap(find.byKey(const Key('customer_wallet_add_money')), warnIfMissed: false);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('customer_wallet_topup_amount')), findsNothing);
  });

  testWidgets('a wallet that cannot load shows Try again, and Try again works', (tester) async {
    var fail = true;
    final s = _service((o) async => fail ? _json({'success': false, 'error': 'down'}, 500) : _json(_wallet()));
    await _open(tester, s);
    expect(find.text('Try again'), findsOneWidget);
    fail = false;
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(find.text('₹120.00'), findsOneWidget);
  });
}
