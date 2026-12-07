import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/models/auth_session.dart';
import 'package:vaayu_mobile/domain/maps/live_eta.dart';
import 'package:vaayu_mobile/presentation/screens/common/account_screen.dart';
import 'package:vaayu_mobile/presentation/screens/common/partner_faq_screen.dart';
import 'package:vaayu_mobile/presentation/screens/customer/saved_places_screen.dart';

SavedPlace _p(String id, String label, String address) => SavedPlace(id: id, label: label, address: address, at: (17.4, 78.4));

void main() {
  testWidgets('saved places: empty message, list, remove asks first and updates the list', (tester) async {
    var list = [_p('a1', 'Home', 'Madhapur, Hyderabad'), _p('a2', 'Work', 'Gachibowli, Hyderabad')];
    final deleted = <String>[];
    await tester.pumpWidget(MaterialApp(
      home: SavedPlacesScreen(
        load: () async => list,
        delete: (id) async { deleted.add(id); list = list.where((p) => p.id != id).toList(); return list; },
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.text('Home'), findsOneWidget);
    expect(find.text('Madhapur, Hyderabad'), findsOneWidget);

    // Keeping it removes nothing.
    await tester.tap(find.byKey(const ValueKey('saved_delete_a1')));
    await tester.pumpAndSettle();
    expect(find.text('Remove Home?'), findsOneWidget);
    await tester.tap(find.byKey(const Key('saved_remove_cancel')));
    await tester.pumpAndSettle();
    expect(deleted, isEmpty);
    expect(find.text('Home'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('saved_delete_a1')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('saved_remove_confirm')));
    await tester.pumpAndSettle();
    expect(deleted, ['a1']);
    expect(find.text('Home'), findsNothing);
    expect(find.text('Work'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('saved_delete_a2')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('saved_remove_confirm')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('saved_empty')), findsOneWidget);
  });

  testWidgets('saved places: a failed load shows Try again, and a failed remove keeps the place', (tester) async {
    var fail = true;
    await tester.pumpWidget(MaterialApp(
      home: SavedPlacesScreen(
        load: () async { if (fail) throw Exception('down'); return [_p('a1', 'Home', 'Madhapur')]; },
        delete: (id) async => throw Exception('Could not remove the place.'),
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('saved_error')), findsOneWidget);
    expect(find.textContaining('Exception'), findsNothing);
    fail = false;
    await tester.tap(find.byKey(const Key('saved_retry')));
    await tester.pumpAndSettle();
    expect(find.text('Home'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('saved_delete_a1')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('saved_remove_confirm')));
    await tester.pumpAndSettle();
    expect(find.text('Could not remove the place.'), findsOneWidget);
    expect(find.text('Home'), findsOneWidget);
  });

  testWidgets('Account shows Saved places for customers and Partner FAQ for drivers only', (tester) async {
    AuthSession session(String role) => AuthSession(userId: 'u', role: role, name: 'Test', phone: '9876543210', city: 'Hyderabad', issuedAt: DateTime.now(), expiresAt: DateTime.now().add(const Duration(hours: 1)), token: 't');
    Future<List<SavedPlace>> load() async => [];
    Future<List<SavedPlace>> del(String id) async => [];

    await tester.pumpWidget(MaterialApp(home: AccountScreen(session: session('CUSTOMER'), onSignOut: () async {}, loadSavedPlaces: load, deleteSavedPlace: del)));
    expect(find.byKey(const Key('account_saved_places')), findsOneWidget);
    expect(find.byKey(const Key('account_partner_faq')), findsNothing);
    await tester.tap(find.byKey(const Key('account_saved_places')));
    await tester.pumpAndSettle();
    expect(find.text('Saved places'), findsWidgets);
    expect(find.byKey(const Key('saved_empty')), findsOneWidget);

    // A fresh app, so the screen pushed above is gone.
    await tester.pumpWidget(const SizedBox());
    await tester.pumpWidget(MaterialApp(home: AccountScreen(session: session('DRIVER'), onSignOut: () async {})));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('account_saved_places')), findsNothing);
    expect(find.byKey(const Key('account_partner_faq')), findsOneWidget);
  });

  testWidgets('Partner FAQ lists every question and opens an answer', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: PartnerFaqScreen()));
    for (var i = 0; i < PartnerFaqScreen.entries.length; i++) {
      await tester.ensureVisible(find.byKey(ValueKey('faq_$i')));
      expect(find.byKey(ValueKey('faq_$i')), findsOneWidget);
    }
    await tester.tap(find.byKey(const ValueKey('faq_1')));
    await tester.pumpAndSettle();
    expect(find.textContaining('₹100 or more'), findsOneWidget);
    // Safety wording: SOS does not call the emergency services.
    final sos = PartnerFaqScreen.entries.firstWhere((e) => e.$1.contains('emergency')).$2;
    expect(sos, contains('112'));
    expect(sos, contains('108'));
    expect(sos, contains('does not call'));
  });
}
