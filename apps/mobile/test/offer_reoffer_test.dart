import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/theme/vaayu_theme.dart';
import 'package:vaayu_mobile/domain/driver/driver_models.dart';
import 'package:vaayu_mobile/presentation/screens/driver/driver_incoming_offer_sheet.dart';

DriverOffer _offer(DateTime expiresAt) => DriverOffer(
      orderId: 'ORD-1', pickupLat: 17.4, pickupLng: 78.4, pickupAddress: 'Inorbit Mall',
      dropLat: 17.44, dropLng: 78.37, dropAddress: 'Cyber Towers', estimatedFare: 228, distanceKm: 2.4,
      expiresAt: expiresAt,
    );

Widget _host(DriverOffer offer) => MaterialApp(
      theme: VaayuTheme.dark(),
      home: Scaffold(
        body: DriverIncomingOfferSheet(key: const ValueKey('ORD-1'), offer: offer, enableTimer: false, onAccept: () {}, onDecline: () {}),
      ),
    );

void main() {
  testWidgets('a second offer of the same order restarts the countdown', (tester) async {
    await tester.pumpWidget(_host(_offer(DateTime.now().subtract(const Duration(seconds: 5)))));
    // An already-expired offer at first build falls back to the full window; force it to expired:
    await tester.pumpWidget(_host(_offer(DateTime.now().subtract(const Duration(seconds: 40)))));
    expect(find.text('Offer expired'), findsOneWidget);
    await tester.pumpWidget(_host(_offer(DateTime.now().add(const Duration(seconds: 28)))));
    expect(find.text('New delivery request'), findsOneWidget);
  });
}
