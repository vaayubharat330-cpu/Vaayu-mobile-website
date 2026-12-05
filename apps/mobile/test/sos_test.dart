import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/presentation/common/widgets/sos_confirm.dart';

/// SOS asks first, really sends, and says plainly whether it reached VAAYU.
void main() {
  Future<void> pump(WidgetTester tester, Future<String> Function() send) async {
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: Builder(builder: (context) => ElevatedButton(key: const Key('sos'), onPressed: () => confirmAndSendSos(context, send), child: const Text('SOS'))),
      ),
    ));
  }

  testWidgets('cancelling the confirm sends nothing', (tester) async {
    var calls = 0;
    await pump(tester, () async { calls++; return 'sent'; });
    await tester.tap(find.byKey(const Key('sos')));
    await tester.pumpAndSettle();
    expect(find.text('Send SOS?'), findsOneWidget);
    expect(find.textContaining('112'), findsOneWidget);
    await tester.tap(find.byKey(const Key('sos_cancel')));
    await tester.pumpAndSettle();
    expect(calls, 0);
  });

  testWidgets('confirming sends once and shows the server message', (tester) async {
    var calls = 0;
    await pump(tester, () async { calls++; return 'SOS sent to the VAAYU operations team. For police or ambulance, call 112 or 108.'; });
    await tester.tap(find.byKey(const Key('sos')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('sos_send')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
    expect(calls, 1);
    expect(find.byKey(const Key('sos_sent')), findsOneWidget);
    expect(find.descendant(of: find.byKey(const Key('sos_sent')), matching: find.textContaining('VAAYU operations team')), findsOneWidget);
  });

  testWidgets('a failed send says it was not sent and points to 112 and 108', (tester) async {
    await pump(tester, () async => throw Exception('No network.'));
    await tester.tap(find.byKey(const Key('sos')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('sos_send')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
    expect(find.byKey(const Key('sos_failed')), findsOneWidget);
    expect(find.descendant(of: find.byKey(const Key('sos_failed')), matching: find.textContaining('SOS not sent')), findsOneWidget);
    expect(find.descendant(of: find.byKey(const Key('sos_failed')), matching: find.textContaining('108')), findsOneWidget);
  });
}
