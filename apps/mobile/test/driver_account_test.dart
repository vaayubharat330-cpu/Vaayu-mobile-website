import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/core/models/auth_session.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/persistence/local_persistence_service.dart';
import 'package:vaayu_mobile/core/projection/projection_store.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/domain/driver/driver_models.dart';
import 'package:vaayu_mobile/domain/driver/driver_prefs.dart';
import 'package:vaayu_mobile/domain/driver/driver_partner_service.dart';
import 'package:vaayu_mobile/domain/support/support_service.dart';
import 'package:vaayu_mobile/presentation/screens/driver/driver_account_screen.dart';
import 'package:vaayu_mobile/presentation/state/driver_partner_controller.dart';

void main() {
  testWidgets('Driver Account: Support, Knowledge Resources, App settings and Logout; old rows gone', (tester) async {
    tester.view.physicalSize = const Size(1080, 3200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);

    final session = SessionManager(storage: InMemorySecureStorageService());
    final api = ApiClient(baseUrl: 'http://127.0.0.1:9', tokenProvider: session, idempotencyManager: IdempotencyManager());
    final store = LocalTripProjectionStore();
    final controller = DriverPartnerController(
      driverService: DriverPartnerService(apiClient: api, projectionStore: store, persistenceService: InMemoryLocalPersistenceService(), idempotencyManager: IdempotencyManager()),
      projectionStore: store,
    );
    var signedOut = false;
    await tester.pumpWidget(MaterialApp(
      home: DriverAccountScreen(
        session: AuthSession(userId: 'd1', role: 'DRIVER', name: 'Ravi', phone: '9876543210', city: 'Hyderabad', issuedAt: DateTime.now(), expiresAt: DateTime.now().add(const Duration(hours: 1)), token: 't'),
        profile: const DriverProfile(id: 'd1', name: 'Ravi', phone: '9876543210', status: 'OFFLINE', todayEarnings: 0, todayTrips: 0, pocketBalance: 0, vehiclePlate: 'TS09EA4589', rating: 4.8),
        controller: controller,
        supportService: SupportService(apiClient: api),
        onSignOut: () async => signedOut = true,
      ),
    ));
    await tester.pumpAndSettle();

    for (final k in ['account_section_support', 'account_help_centre', 'account_support_tickets', 'account_section_knowledge', 'account_videos',
        'account_section_settings', 'account_dark_theme', 'account_app_language', 'account_audio_language', 'account_support_language', 'account_alert_sound', 'account_sign_out']) {
      expect(find.byKey(ValueKey(k)), findsOneWidget, reason: k);
    }
    expect(find.text('Rating'), findsNothing);
    expect(find.text('Partner FAQ'), findsNothing);
    expect(find.text('Help & support'), findsNothing);
    expect(find.text('Change vehicle or area'), findsNothing);
    expect(find.text('Language'), findsNothing);

    await tester.tap(find.byKey(const Key('account_dark_theme_switch')));
    await tester.pumpAndSettle();
    expect(DriverPrefs.darkTheme.value, isTrue);
    await tester.tap(find.byKey(const Key('account_dark_theme_switch')));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey('account_alert_sound')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('sound_alarm')));
    await tester.pumpAndSettle();
    expect(DriverPrefs.alertSound.value, 'alarm');
    expect(find.text('Loud alarm'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('account_support_language')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('support_lang_te')));
    await tester.pumpAndSettle();
    expect(DriverPrefs.supportLanguage.value, 'te');

    await tester.tap(find.byKey(const Key('account_sign_out')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('account_sign_out_confirm')));
    await tester.pumpAndSettle();
    expect(signedOut, isTrue);
  });
}
