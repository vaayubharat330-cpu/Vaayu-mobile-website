import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/domain/driver/referral_service.dart';
import 'package:vaayu_mobile/presentation/screens/driver/driver_referral_screen.dart';

Future<ReferralInfo> _load() async => const ReferralInfo(code: 'VPAB12CD', applied: 3, approved: 1);

void main() {
  testWidgets('referral screen shows the code and counts', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: DriverReferralScreen(load: _load)));
    await tester.pumpAndSettle();
    expect(find.text('VPAB12CD'), findsOneWidget);
    expect(find.text('3 applied · 1 approved'), findsOneWidget);
  });

  test('share text carries the code', () {
    expect(const ReferralInfo(code: 'VPAB12CD', applied: 0, approved: 0).shareText, contains('VPAB12CD'));
  });
}
