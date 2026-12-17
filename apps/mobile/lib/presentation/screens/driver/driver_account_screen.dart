import 'package:flutter/material.dart' hide Text;

import '../../../core/i18n/app_language.dart';
import '../../../core/i18n/tr_text.dart';
import '../../../core/models/auth_session.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/driver/driver_models.dart';
import '../../../domain/driver/driver_prefs.dart';
import '../../../domain/driver/order_alert.dart';
import '../../../domain/driver/referral_service.dart';
import '../../../domain/fleet/fleet_service.dart';
import '../../../domain/maps/location_spoofer.dart';
import '../../../domain/support/support_service.dart';
import '../../common/vehicle_icons.dart';
import '../../state/driver_partner_controller.dart';
import '../common/account_screen.dart';
import '../common/location_spoof_screen.dart';
import '../common/partner_faq_screen.dart';
import '../common/support_screen.dart';
import 'driver_fleet_screen.dart';
import 'driver_referral_screen.dart';
import 'driver_videos_screen.dart';

/// Vaayu Partner > Account: profile, vehicle, Support, Knowledge resources, App settings, Logout.
class DriverAccountScreen extends StatelessWidget {
  final AuthSession? session;
  final DriverProfile? profile;
  final DriverPartnerController controller;
  final SupportService? supportService;
  final Future<void> Function() onSignOut;
  final VoidCallback? onOpenDeveloperTools;

  const DriverAccountScreen({
    super.key,
    required this.session,
    required this.profile,
    required this.controller,
    required this.onSignOut,
    this.supportService,
    this.onOpenDeveloperTools,
  });

  Future<void> _confirmSignOut(BuildContext context) async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(tr('Sign out?')),
        content: Text(tr('You will need a new code to sign in again.')),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: Text(tr('Stay signed in'))),
          FilledButton(key: const Key('account_sign_out_confirm'), onPressed: () => Navigator.of(ctx).pop(true), child: Text(tr('Sign out'))),
        ],
      ),
    );
    if (yes == true) await onSignOut();
  }

  Future<void> _pick(BuildContext context, {required String title, required Map<String, String> options, required String current, required Future<void> Function(String) onPick, void Function(String)? onPreview, String keyPrefix = 'pick'}) {
    return showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (sheet) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
            child: Text(title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
          ),
          for (final e in options.entries)
            ListTile(
              key: Key('${keyPrefix}_${e.key}'),
              title: Text(tr(e.value)),
              trailing: e.key == current ? const Icon(Icons.check_circle, color: Color(0xFFFE8006)) : null,
              onTap: () async {
                Navigator.of(sheet).pop();
                await onPick(e.key);
                onPreview?.call(e.key);
              },
            ),
          const SizedBox(height: 8),
        ]),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final p = profile;
    final s = session;
    final name = (p?.name.isNotEmpty == true ? p!.name : s?.name) ?? 'Vaayu Partner';
    final phone = p?.phone ?? s?.phone ?? '';

    Widget section(String keyName, String title, List<Widget> rows) => Padding(
          key: ValueKey(keyName),
          padding: const EdgeInsets.only(top: VaayuSpacing.md),
          child: Material(
          color: colors.surface,
          borderRadius: BorderRadius.circular(20),
          clipBehavior: Clip.antiAlias,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 18, 18, 4),
              child: Text(title, style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: colors.textPrimary)),
            ),
            for (var i = 0; i < rows.length; i++) ...[
              rows[i],
              if (i < rows.length - 1) Divider(height: 1, indent: 56, color: colors.border),
            ],
          ]),
        ));

    Widget row(String keyName, IconData icon, String title, {String? value, VoidCallback? onTap, Widget? trailing}) => ListTile(
          key: ValueKey(keyName),
          contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 4),
          leading: Icon(icon, color: colors.textPrimary, size: 26),
          title: Text(title, style: TextStyle(fontSize: 16, color: colors.textPrimary)),
          subtitle: value == null ? null : Text(value, style: TextStyle(color: colors.textSecondary)),
          trailing: trailing ?? Icon(Icons.chevron_right, color: colors.textPrimary),
          onTap: onTap,
        );

    final support = supportService;
    final spoof = LocationSpoofer.instance.enabled;

    return Scaffold(
      backgroundColor: colors.background,
      appBar: AppBar(title: Text(tr('Account'))),
      body: ListView(padding: VaayuSpacing.pagePadding, children: [
        Container(
          key: const Key('account_header'),
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(color: colors.surface, borderRadius: BorderRadius.circular(20)),
          child: Row(children: [
            CircleAvatar(
              radius: 28,
              backgroundColor: const Color(0xFFFE8006),
              child: Text(name.trim().isEmpty ? 'V' : name.trim()[0].toUpperCase(), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Color(0xFF082346))),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(name, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: colors.textPrimary)),
                if (phone.isNotEmpty) Text(AccountScreen.maskPhone(phone), style: TextStyle(color: colors.textSecondary)),
                Text(tr('Vaayu Partner'), style: TextStyle(fontSize: 12, color: colors.textTertiary)),
              ]),
            ),
          ]),
        ),
        if (p != null)
          section('account_section_partner', tr('Your work'), [
            row('account_vehicle', vehicleIconFor(p.vehicleId), tr('Vehicle'), value: p.vehiclePlate ?? tr('Vehicle not added'), trailing: const SizedBox.shrink()),
            row('open_my_fleet', Icons.local_shipping_outlined, tr('My fleet'), onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => DriverFleetScreen(service: FleetService(driverClient: controller.apiClient))))),
            row('open_referral', Icons.card_giftcard, tr('Refer and earn'), onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => DriverReferralScreen(load: ReferralService(apiClient: controller.apiClient).load)))),
          ]),
        section('account_section_support', tr('Support'), [
          row('account_help_centre', Icons.support_agent, tr('Help centre'), onTap: () => Navigator.of(context).push(MaterialPageRoute(
                builder: (_) => PartnerFaqScreen(
                  onRaiseTicket: support == null ? null : (ctx) => Navigator.of(ctx).push(MaterialPageRoute(builder: (_) => SupportScreen(service: support, isDriver: true))),
                ),
              ))),
          if (support != null)
            row('account_support_tickets', Icons.confirmation_number, tr('Support tickets'), onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => SupportScreen(service: support, isDriver: true)))),
        ]),
        section('account_section_knowledge', tr('Knowledge resources'), [
          row('account_videos', Icons.video_library, tr('Videos for you'), onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => DriverVideosScreen(load: () => loadPartnerVideos(controller.apiClient))))),
        ]),
        section('account_section_settings', tr('App settings'), [
          ValueListenableBuilder<bool>(
            valueListenable: DriverPrefs.darkTheme,
            builder: (context, dark, _) => row('account_dark_theme', Icons.dark_mode, tr('Dark theme'),
                onTap: () => DriverPrefs.setDarkTheme(!dark),
                trailing: Switch(key: const Key('account_dark_theme_switch'), value: dark || MediaQuery.platformBrightnessOf(context) == Brightness.dark, onChanged: DriverPrefs.setDarkTheme)),
          ),
          ValueListenableBuilder<String>(
            valueListenable: AppLanguage.code,
            builder: (context, code, _) => row('account_app_language', Icons.translate, tr('App language'),
                value: AppLanguage.supported[code] ?? 'English',
                onTap: () => _pick(context, title: tr('App language'), options: AppLanguage.supported, current: code, onPick: AppLanguage.set, keyPrefix: 'language')),
          ),
          ValueListenableBuilder<String>(
            valueListenable: DriverPrefs.audioLanguage,
            builder: (context, code, _) => row('account_audio_language', Icons.music_note, tr('Audio language'),
                value: tr(DriverPrefs.audioLanguages[code] ?? 'English'),
                onTap: () => _pick(context, title: tr('Audio language'), options: DriverPrefs.audioLanguages, current: code, onPick: DriverPrefs.setAudioLanguage, onPreview: OrderAlert.previewVoice, keyPrefix: 'audio')),
          ),
          ValueListenableBuilder<String>(
            valueListenable: DriverPrefs.supportLanguage,
            builder: (context, code, _) => row('account_support_language', Icons.help, tr('Support language'),
                value: DriverPrefs.supportLanguages[code] ?? 'English',
                onTap: () => _pick(context, title: tr('Support language'), options: DriverPrefs.supportLanguages, current: code, onPick: DriverPrefs.setSupportLanguage, keyPrefix: 'support_lang')),
          ),
          ValueListenableBuilder<String>(
            valueListenable: DriverPrefs.alertSound,
            builder: (context, code, _) => row('account_alert_sound', Icons.notifications, tr('Order alert sound'),
                value: tr(DriverPrefs.alertSounds[code] ?? 'Notification tone'),
                onTap: () => _pick(context, title: tr('Order alert sound'), options: DriverPrefs.alertSounds, current: code, onPick: DriverPrefs.setAlertSound, onPreview: OrderAlert.playSound, keyPrefix: 'sound')),
          ),
        ]),
        if (spoof || onOpenDeveloperTools != null)
          section('account_section_test', tr('Test builds only'), [
            if (spoof)
              row('account_location_spoofing', Icons.wrong_location_outlined, tr('Location spoofing'), onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => LocationSpoofScreen(spoofer: LocationSpoofer.instance)))),
            if (onOpenDeveloperTools != null)
              row('account_developer_tools', Icons.developer_mode, tr('Developer tools'), onTap: onOpenDeveloperTools, trailing: const SizedBox.shrink()),
          ]),
        const SizedBox(height: VaayuSpacing.lg),
        OutlinedButton.icon(
          key: const Key('account_sign_out'),
          style: OutlinedButton.styleFrom(
            minimumSize: const Size.fromHeight(56),
            foregroundColor: colors.textPrimary,
            side: BorderSide(color: colors.textPrimary, width: 1.5),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            textStyle: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
          ),
          icon: const Icon(Icons.logout),
          label: Text(tr('Logout')),
          onPressed: () => _confirmSignOut(context),
        ),
        const SizedBox(height: VaayuSpacing.lg),
      ]),
    );
  }
}
