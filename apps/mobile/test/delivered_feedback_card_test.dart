import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/theme/vaayu_theme.dart';
import 'package:vaayu_mobile/presentation/common/widgets/vaayu_button.dart';
import 'package:vaayu_mobile/presentation/screens/customer/delivered_feedback_card.dart';

void main() {
  Future<void> pump(
    WidgetTester tester, {
    int? rated,
    double? tipped,
    Future<void> Function(int, List<String>, String)? onRate,
    Future<void> Function(double)? onTip,
  }) {
    return tester.pumpWidget(MaterialApp(
      theme: VaayuTheme.light(),
      home: Scaffold(
        body: SingleChildScrollView(
          child: DeliveredFeedbackCard(
            driverName: 'Ravi',
            existingRating: rated,
            existingTip: tipped,
            onRate: onRate ?? (_, __, ___) async {},
            onTip: onTip ?? (_) async {},
          ),
        ),
      ),
    ));
  }

  bool submitEnabled(WidgetTester tester) => tester.widget<VaayuButton>(find.byKey(const ValueKey('delivered_submit'))).onPressed != null;

  testWidgets('nothing can be sent until a star or a tip is chosen', (tester) async {
    await pump(tester);
    expect(find.text('How was your delivery with Ravi?'), findsOneWidget);
    expect(submitEnabled(tester), isFalse);
    await tester.tap(find.byKey(const ValueKey('delivered_star_4')));
    await tester.pump();
    expect(submitEnabled(tester), isTrue);
  });

  testWidgets('good tags for 4 and 5 stars, the others for 3 or fewer, and switching clears the choice', (tester) async {
    await pump(tester);
    await tester.tap(find.byKey(const ValueKey('delivered_star_5')));
    await tester.pump();
    expect(find.byKey(const ValueKey('delivered_tag_Polite')), findsOneWidget);
    expect(find.byKey(const ValueKey('delivered_tag_Late')), findsNothing);
    await tester.tap(find.byKey(const ValueKey('delivered_tag_Polite')));
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('delivered_star_2')));
    await tester.pump();
    expect(find.byKey(const ValueKey('delivered_tag_Late')), findsOneWidget);
    expect(find.byKey(const ValueKey('delivered_tag_Polite')), findsNothing);
  });

  testWidgets('rating and tip are sent together with the chosen tags and comment', (tester) async {
    int? sentRating;
    List<String>? sentTags;
    String? sentComment;
    double? sentTip;
    await pump(tester, onRate: (r, t, c) async {
      sentRating = r;
      sentTags = t;
      sentComment = c;
    }, onTip: (a) async => sentTip = a);
    await tester.tap(find.byKey(const ValueKey('delivered_star_5')));
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('delivered_tag_On time')));
    await tester.pump();
    await tester.enterText(find.byKey(const ValueKey('delivered_comment')), '  Very quick  ');
    await tester.tap(find.byKey(const ValueKey('delivered_tip_50')));
    await tester.pump();
    expect(find.text('Submit and tip ₹50'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('delivered_submit')));
    await tester.pumpAndSettle();
    expect(sentRating, 5);
    expect(sentTags, ['On time']);
    expect(sentComment, 'Very quick');
    expect(sentTip, 50);
    expect(find.byKey(const ValueKey('delivered_feedback_done')), findsOneWidget);
    expect(find.text('You tipped ₹50'), findsOneWidget);
  });

  testWidgets('a rating alone is fine: no tip is sent', (tester) async {
    var tipCalls = 0;
    await pump(tester, onTip: (_) async => tipCalls++);
    await tester.tap(find.byKey(const ValueKey('delivered_star_3')));
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('delivered_submit')));
    await tester.pumpAndSettle();
    expect(tipCalls, 0);
    // The tip is still on offer, the rating is thanked.
    expect(find.byKey(const ValueKey('delivered_rated_note')), findsOneWidget);
    expect(find.text('Send tip'), findsOneWidget);
  });

  testWidgets('a custom tip must be inside the limits', (tester) async {
    await pump(tester);
    await tester.tap(find.byKey(const ValueKey('delivered_tip_other')));
    await tester.pump();
    await tester.enterText(find.byKey(const ValueKey('delivered_tip_field')), '5');
    await tester.pump();
    expect(find.byKey(const ValueKey('delivered_tip_problem')), findsOneWidget);
    expect(submitEnabled(tester), isFalse);
    await tester.enterText(find.byKey(const ValueKey('delivered_tip_field')), '600');
    await tester.pump();
    expect(find.byKey(const ValueKey('delivered_tip_problem')), findsOneWidget);
    await tester.enterText(find.byKey(const ValueKey('delivered_tip_field')), '75');
    await tester.pump();
    expect(find.byKey(const ValueKey('delivered_tip_problem')), findsNothing);
    expect(find.text('Send ₹75 tip'), findsOneWidget);
    expect(submitEnabled(tester), isTrue);
  });

  testWidgets('if the tip fails the rating stays saved and the reason is shown', (tester) async {
    var rateCalls = 0;
    await pump(tester, onRate: (_, __, ___) async => rateCalls++, onTip: (_) async => throw Exception('Wallet balance ₹5 is less than the tip. Top up your wallet first.'));
    await tester.tap(find.byKey(const ValueKey('delivered_star_5')));
    await tester.tap(find.byKey(const ValueKey('delivered_tip_20')));
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('delivered_submit')));
    await tester.pumpAndSettle();
    expect(rateCalls, 1);
    expect(find.textContaining('Top up your wallet first'), findsOneWidget);
    // Trying again only sends the tip, not the rating twice.
    await tester.tap(find.byKey(const ValueKey('delivered_submit')));
    await tester.pumpAndSettle();
    expect(rateCalls, 1);
  });

  testWidgets('a failed rating shows the reason and nothing is marked done', (tester) async {
    await pump(tester, onRate: (_, __, ___) async => throw Exception('You can rate the driver once the trip is delivered.'));
    await tester.tap(find.byKey(const ValueKey('delivered_star_4')));
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('delivered_submit')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('delivered_feedback_error')), findsOneWidget);
    expect(find.byKey(const ValueKey('delivered_feedback_done')), findsNothing);
  });

  testWidgets('what is already done is not asked again', (tester) async {
    await pump(tester, rated: 5);
    expect(find.text('How was your delivery with Ravi?'), findsNothing);
    expect(find.text('Say thanks with a tip'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    await pump(tester, rated: 4, tipped: 20);
    await tester.pump();
    expect(find.byKey(const ValueKey('delivered_feedback_done')), findsOneWidget);
    expect(find.text('You tipped ₹20'), findsOneWidget);
  });
}
