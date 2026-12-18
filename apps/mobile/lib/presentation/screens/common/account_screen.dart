import '../../../domain/maps/location_spoofer.dart';
import 'location_spoof_screen.dart';
import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../core/models/auth_session.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../common/widgets/vaayu_button.dart';
import '../../common/widgets/vaayu_card.dart';
import '../../../domain/support/support_service.dart';
import 'support_screen.dart';
import 'customer_faq_screen.dart';
import 'partner_faq_screen.dart';
import '../customer/saved_places_screen.dart';
import '../../../domain/maps/live_eta.dart';
import 'profile_screen.dart';
import '../../../domain/profile/profile_service.dart';
import '../../../core/i18n/app_language.dart';
import '../../../core/theme/theme_choice.dart';
import '../../../core/ui/app_design.dart';

/// Signed-in account: who is signed in, and sign out.
/// Developer tools appear only in development builds.
class AccountScreen extends StatelessWidget {
  final AuthSession? session;
  final Future<void> Function() onSignOut;
  final VoidCallback? onOpenDeveloperTools;
  /// Extra rows for the role (for example driver vehicle and KYC status).
  final List<Widget> extraTiles;
  /// When set, shows "Help & support".
  final SupportService? supportService;
  /// When set (customers), shows "My details" to edit name, email, city and notification choices.
  final ProfileService? profileService;
  /// When both are set (customers), shows "Saved places" to review and remove Home, Work and other places.
  final Future<List<SavedPlace>> Function()? loadSavedPlaces;
  final Future<List<SavedPlace>> Function(String id)? deleteSavedPlace;

  const AccountScreen({
    super.key,
    required this.session,
    required this.onSignOut,
    this.onOpenDeveloperTools,
    this.extraTiles = const [],
    this.supportService,
    this.profileService,
    this.loadSavedPlaces,
    this.deleteSavedPlace,
  });

  static String maskPhone(String phone) {
    final digits = phone.replaceAll(RegExp(r'\D'), '');
    if (digits.length < 10) return phone;
    final ten = digits.substring(digits.length - 10);
    return '+91 ${ten.substring(0, 2)}••••••${ten.substring(8)}';
  }

  Future<void> _confirmSignOut(BuildContext context) async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(tr('Sign out?')),
        content: Text(tr('You will need a new code to sign in again.')),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: Text(tr('Stay signed in'))),
          TextButton(onPressed: () => Navigator.of(ctx).pop(true), child: Text(tr('Sign out'))),
        ],
      ),
    );
    if (yes == true) await onSignOut();
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final textTheme = Theme.of(context).textTheme;
    final s = session;
    final roleLabel = s == null ? '' : (s.role == 'DRIVER' ? 'Driver partner' : 'Customer');
    // The new look is for the customer app only; the driver app keeps its own design.
    final fresh = AppDesign.fresh.value && s?.role != 'DRIVER';

    Widget lead(IconData icon) => fresh
        ? Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(color: context.vc.background, borderRadius: BorderRadius.circular(12)),
            child: Icon(icon, color: colors.primary, size: 21),
          )
        : Icon(icon);

    Widget tile({required Key key, required IconData icon, required String title, String? subtitle, VoidCallback? onTap, bool chevron = true}) => ListTile(
          key: key,
          leading: lead(icon),
          title: Text(title),
          subtitle: subtitle == null ? null : Text(subtitle),
          trailing: chevron ? Icon(Icons.chevron_right, color: colors.textSecondary) : null,
          onTap: onTap,
        );

    final language = ValueListenableBuilder<String>(
      valueListenable: AppLanguage.code,
      builder: (context, code, _) => tile(
        key: const Key('account_language'),
        icon: Icons.translate,
        title: tr('Language'),
        subtitle: AppLanguage.supported[code] ?? 'English',
        onTap: () => showModalBottomSheet<void>(
          context: context,
          showDragHandle: true,
          builder: (sheet) => SafeArea(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                for (final entry in AppLanguage.supported.entries)
                  ListTile(
                    key: Key('language_${entry.key}'),
                    title: Text(entry.value),
                    trailing: entry.key == code ? const Icon(Icons.check) : null,
                    onTap: () async {
                      Navigator.of(sheet).pop();
                      await AppLanguage.set(entry.key);
                    },
                  ),
              ],
            ),
          ),
        ),
      ),
    );
    final appearance = ValueListenableBuilder<ThemeMode>(
      valueListenable: ThemeChoice.mode,
      builder: (context, mode, _) => tile(
        key: const Key('account_appearance'),
        icon: Icons.brightness_6_outlined,
        title: tr('Appearance'),
        subtitle: mode == ThemeMode.light ? tr('Light') : (mode == ThemeMode.dark ? tr('Dark') : tr('Automatic')),
        onTap: () => showModalBottomSheet<void>(
          context: context,
          showDragHandle: true,
          builder: (sheet) => SafeArea(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                for (final entry in [(ThemeMode.system, 'Automatic'), (ThemeMode.light, 'Light'), (ThemeMode.dark, 'Dark')])
                  ListTile(
                    key: Key('appearance_${entry.$1.name}'),
                    title: Text(tr(entry.$2)),
                    trailing: entry.$1 == mode ? const Icon(Icons.check) : null,
                    onTap: () async {
                      Navigator.of(sheet).pop();
                      await ThemeChoice.set(entry.$1);
                    },
                  ),
              ],
            ),
          ),
        ),
      ),
    );
    final details = profileService == null
        ? null
        : tile(
            key: const Key('account_profile'),
            icon: Icons.badge_outlined,
            title: tr('My details'),
            subtitle: tr('Name, email, city and notifications'),
            onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ProfileScreen(service: profileService!))),
          );
    final places = loadSavedPlaces == null || deleteSavedPlace == null
        ? null
        : tile(
            key: const Key('account_saved_places'),
            icon: Icons.bookmark_border,
            title: tr('Saved places'),
            subtitle: tr('Home, Work and other addresses you saved'),
            onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => SavedPlacesScreen(load: loadSavedPlaces!, delete: deleteSavedPlace!))),
          );
    final partnerFaq = s?.role != 'DRIVER'
        ? null
        : tile(
            key: const Key('account_partner_faq'),
            icon: Icons.help_outline,
            title: tr('Partner FAQ'),
            subtitle: tr('Payouts, cancellations, emergencies'),
            onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const PartnerFaqScreen())),
          );
    final customerFaq = !(s != null && s.role != 'DRIVER')
        ? null
        : tile(
            key: const Key('account_customer_faq'),
            icon: Icons.help_outline,
            title: tr('Help and FAQ'),
            subtitle: tr('Prices, stops, codes, cancelling'),
            onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CustomerFaqScreen())),
          );
    final help = supportService == null
        ? null
        : tile(
            key: const Key('account_help'),
            icon: Icons.support_agent,
            title: tr('Help and support'),
            subtitle: tr('Raise a request, ask for a call back, see replies'),
            onTap: () => Navigator.of(context).push(MaterialPageRoute(
              builder: (_) => SupportScreen(service: supportService!, isDriver: s?.role == 'DRIVER'),
            )),
          );
    final spoof = !LocationSpoofer.instance.enabled
        ? null
        : tile(
            key: const Key('account_location_spoofing'),
            icon: Icons.wrong_location_outlined,
            title: tr('Location spoofing'),
            subtitle: tr('Pretend to be somewhere else, or drive a route (test builds only)'),
            onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => LocationSpoofScreen(spoofer: LocationSpoofer.instance))),
          );
    final dev = onOpenDeveloperTools == null
        ? null
        : tile(
            key: const Key('account_developer_tools'),
            icon: Icons.developer_mode,
            title: tr('Developer tools'),
            subtitle: tr('Simulator and diagnostics (test builds only)'),
            onTap: onOpenDeveloperTools,
            chevron: false,
          );
    final signOut = VaayuButton(
      key: const Key('account_sign_out'),
      label: tr('Sign out'),
      variant: VaayuButtonVariant.danger,
      leadingIcon: Icons.logout,
      onPressed: () => _confirmSignOut(context),
    );
    final initial = (s?.name.isNotEmpty ?? false) ? s!.name.characters.first.toUpperCase() : '?';
    final name = (s?.name.isNotEmpty ?? false) ? s!.name : 'Vaayu user';

    if (fresh) {
      Widget group(String title, List<Widget?> items) {
        final list = items.whereType<Widget>().toList();
        if (list.isEmpty) return const SizedBox.shrink();
        return Padding(
          padding: const EdgeInsets.only(bottom: 18),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Padding(
              padding: const EdgeInsets.only(left: 6, bottom: 8),
              child: Text(title, style: TextStyle(fontFamily: 'Montserrat', fontVariations: const [FontVariation('wght', 800.0)],  fontSize: 18, fontWeight: FontWeight.w800, color: colors.textPrimary)),
            ),
            Material(
              color: context.vc.surface,
              borderRadius: BorderRadius.circular(20),
              clipBehavior: Clip.antiAlias,
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Column(children: [
                for (var i = 0; i < list.length; i++) ...[
                  if (i > 0) Divider(height: 1, indent: 72, endIndent: 16, color: colors.divider),
                  list[i],
                ],
              ]),
              ),
            ),
          ]),
        );
      }

      final top = MediaQuery.of(context).padding.top;
      return Scaffold(
        backgroundColor: colors.background,
        body: ListView(
          padding: EdgeInsets.zero,
          children: [
            // Navy profile header.
            Container(
              key: const Key('account_header'),
              padding: EdgeInsets.fromLTRB(20, top + 18, 20, 26),
              decoration: BoxDecoration(
                color: context.vc.header,
                borderRadius: const BorderRadius.vertical(bottom: Radius.circular(28)),
              ),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(tr('Account'), style: const TextStyle(color: Colors.white70, fontWeight: FontWeight.w700)),
                const SizedBox(height: 16),
                Row(children: [
                  Container(
                    width: 64,
                    height: 64,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(color: const Color(0xFFFE8006), borderRadius: BorderRadius.circular(20)),
                    child: Text(initial, style: const TextStyle(color: Color(0xFF082346), fontFamily: 'Montserrat', fontVariations: [FontVariation('wght', 800.0)],  fontSize: 28, fontWeight: FontWeight.w800)),
                  ),
                  const SizedBox(width: 16),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(name, maxLines: 1, overflow: TextOverflow.ellipsis,
                          style: const TextStyle(color: Colors.white, fontFamily: 'Montserrat', fontVariations: [FontVariation('wght', 800.0)],  fontSize: 20, fontWeight: FontWeight.w800)),
                      if (s != null && s.phone.isNotEmpty) ...[
                        const SizedBox(height: 2),
                        Text(maskPhone(s.phone), style: const TextStyle(color: Colors.white70)),
                      ],
                      if (roleLabel.isNotEmpty) ...[
                        const SizedBox(height: 6),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                          decoration: BoxDecoration(color: const Color(0x26FFFFFF), borderRadius: BorderRadius.circular(999)),
                          child: Text(roleLabel, style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w600)),
                        ),
                      ],
                    ]),
                  ),
                ]),
              ]),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 20, 16, 24),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                group(tr('Your account'), [...extraTiles, details, places]),
                group(tr('Settings'), [language, appearance]),
                group(tr('Help'), [customerFaq, partnerFaq, help]),
                group(tr('Testing'), [spoof, dev]),
                const SizedBox(height: 6),
                signOut,
                const SizedBox(height: 16),
                Center(child: Text(tr('Made proudly in Bharath'), style: TextStyle(fontSize: 12, color: colors.textSecondary))),
              ]),
            ),
          ],
        ),
      );
    }

    Widget card(Widget? child) => child == null
        ? const SizedBox.shrink()
        : Padding(padding: const EdgeInsets.only(top: VaayuSpacing.md), child: VaayuCard(padding: EdgeInsets.zero, child: child));

    return Scaffold(
      backgroundColor: colors.background,
      appBar: AppBar(title: Text(tr('Account'))),
      body: ListView(
        padding: VaayuSpacing.pagePadding,
        children: [
          VaayuCard(
            child: Row(
              children: [
                CircleAvatar(
                  radius: 28,
                  backgroundColor: colors.primary,
                  child: Text(initial, style: textTheme.titleLarge?.copyWith(color: colors.onPrimary)),
                ),
                const SizedBox(width: VaayuSpacing.md),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(name, style: textTheme.titleMedium?.copyWith(color: colors.textPrimary, fontWeight: FontWeight.w700)),
                      if (s != null && s.phone.isNotEmpty)
                        Text(maskPhone(s.phone), style: textTheme.bodyMedium?.copyWith(color: colors.textSecondary)),
                      if (roleLabel.isNotEmpty)
                        Text(roleLabel, style: textTheme.bodySmall?.copyWith(color: colors.textTertiary)),
                    ],
                  ),
                ),
              ],
            ),
          ),
          if (extraTiles.isNotEmpty) ...[
            const SizedBox(height: VaayuSpacing.md),
            VaayuCard(padding: EdgeInsets.zero, child: Column(children: extraTiles)),
          ],
          card(language),
          card(appearance),
          card(details),
          card(places),
          card(partnerFaq),
          card(customerFaq),
          card(help),
          card(spoof),
          card(dev),
          const SizedBox(height: VaayuSpacing.lg),
          signOut,
        ],
      ),
    );
  }
}
