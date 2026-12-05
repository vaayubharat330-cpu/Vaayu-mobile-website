import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/presentation/common/widgets/cancel_order_sheet.dart';

Widget _host(Widget child) => MaterialApp(home: Scaffold(body: child));

void main() {
  testWidgets('shows the quoted fee and sends the picked reason', (tester) async {
    CancelReason? sent;
    await tester.pumpWidget(_host(CancelOrderSheet(
      title: 'Cancel this order?',
      reasons: customerCancelReasons,
      loadQuote: (code) async => const CancelQuote(allowed: true, free: false, feeRupees: 45, why: 'Driver accepted more than 3 minutes ago.'),
      onConfirm: (r) async { sent = r; return null; },
    )));
    // Confirm is disabled until a reason is picked.
    expect(tester.widget<FilledButton>(find.byKey(const Key('cancel_confirm'))).onPressed, isNull);
    await tester.tap(find.byKey(const Key('cancel_reason_CHANGE_OF_PLANS')));
    await tester.pumpAndSettle();
    expect(find.textContaining('Cancellation fee ₹45'), findsOneWidget);
    expect(find.text('Cancel and pay ₹45'), findsOneWidget);
    await tester.tap(find.byKey(const Key('cancel_confirm')));
    await tester.pumpAndSettle();
    expect(sent?.code, 'CHANGE_OF_PLANS');
  });

  testWidgets('blocks cancelling when the server says it is not allowed', (tester) async {
    await tester.pumpWidget(_host(CancelOrderSheet(
      title: 'Cancel this order?',
      reasons: customerCancelReasons,
      loadQuote: (code) async => const CancelQuote(allowed: false, free: false, feeRupees: 0, why: 'The goods are already picked up.'),
      onConfirm: (r) async => null,
    )));
    await tester.tap(find.byKey(const Key('cancel_reason_OTHER')));
    await tester.pumpAndSettle();
    expect(find.text('The goods are already picked up.'), findsOneWidget);
    expect(tester.widget<FilledButton>(find.byKey(const Key('cancel_confirm'))).onPressed, isNull);
  });

  testWidgets('driver sheet shows the reason note and the server error', (tester) async {
    await tester.pumpWidget(_host(CancelOrderSheet(
      title: 'Cancel this order?',
      reasons: driverCancelReasons,
      onConfirm: (r) async => 'Wait the full free time at pickup first.',
    )));
    await tester.tap(find.byKey(const Key('cancel_reason_VEHICLE_BREAKDOWN')));
    await tester.pumpAndSettle();
    expect(find.textContaining('No penalty'), findsOneWidget);
    await tester.tap(find.byKey(const Key('cancel_confirm')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('cancel_error')), findsOneWidget);
  });
}
