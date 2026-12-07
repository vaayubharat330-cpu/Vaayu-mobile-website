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
                  child: Text(
                    (s?.name.isNotEmpty ?? false) ? s!.name.characters.first.toUpperCase() : '?',
                    style: textTheme.titleLarge?.copyWith(color: colors.onPrimary),
                  ),
                ),
                const SizedBox(width: VaayuSpacing.md),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text((s?.name.isNotEmpty ?? false) ? s!.name : 'Vaayu user',
                          style: textTheme.titleMedium?.copyWith(color: colors.textPrimary, fontWeight: FontWeight.w700)),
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
          const SizedBox(height: VaayuSpacing.md),
          VaayuCard(
            padding: EdgeInsets.zero,
            child: ValueListenableBuilder<String>(
              valueListenable: AppLanguage.code,
              builder: (context, code, _) => ListTile(
                key: const Key('account_language'),
                leading: const Icon(Icons.translate),
                title: Text(tr('Language')),
                subtitle: Text(AppLanguage.supported[code] ?? 'English'),
                trailing: const Icon(Icons.chevron_right),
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
            ),
          ),
          if (profileService != null) ...[
            const SizedBox(height: VaayuSpacing.md),
            VaayuCard(
              padding: EdgeInsets.zero,
              child: ListTile(
                key: const Key('account_profile'),
                leading: const Icon(Icons.badge_outlined),
                title: Text(tr('My details')),
                subtitle: Text(tr('Name, email, city and notifications')),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ProfileScreen(service: profileService!))),
              ),
            ),
          ],
          if (loadSavedPlaces != null && deleteSavedPlace != null) ...[
            const SizedBox(height: VaayuSpacing.md),
            VaayuCard(
              padding: EdgeInsets.zero,
              child: ListTile(
                key: const Key('account_saved_places'),
                leading: const Icon(Icons.bookmark_border),
                title: Text(tr('Saved places')),
                subtitle: Text(tr('Home, Work and other addresses you saved')),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => SavedPlacesScreen(load: loadSavedPlaces!, delete: deleteSavedPlace!))),
              ),
            ),
          ],
          if (s?.role == 'DRIVER') ...[
            const SizedBox(height: VaayuSpacing.md),
            VaayuCard(
              padding: EdgeInsets.zero,
              child: ListTile(
                key: const Key('account_partner_faq'),
                leading: const Icon(Icons.help_outline),
                title: Text(tr('Partner FAQ')),
                subtitle: Text(tr('Payouts, cancellations, emergencies')),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const PartnerFaqScreen())),
              ),
            ),
          ],
          if (s != null && s.role != 'DRIVER') ...[
            const SizedBox(height: VaayuSpacing.md),
            VaayuCard(
              padding: EdgeInsets.zero,
              child: ListTile(
                key: const Key('account_customer_faq'),
                leading: const Icon(Icons.help_outline),
                title: Text(tr('Help and FAQ')),
                subtitle: Text(tr('Prices, stops, codes, cancelling')),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CustomerFaqScreen())),
              ),
            ),
          ],
          if (supportService != null) ...[
            const SizedBox(height: VaayuSpacing.md),
            VaayuCard(
              padding: EdgeInsets.zero,
              child: ListTile(
                key: const Key('account_help'),
                leading: const Icon(Icons.support_agent),
                title: Text(tr('Help & support')),
                subtitle: Text(tr('Raise a request, ask for a call back, see replies')),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => Navigator.of(context).push(MaterialPageRoute(
                  builder: (_) => SupportScreen(service: supportService!, isDriver: s?.role == 'DRIVER'),
                )),
              ),
            ),
          ],
          if (LocationSpoofer.instance.enabled) ...[
            const SizedBox(height: VaayuSpacing.md),
            VaayuCard(
              padding: EdgeInsets.zero,
              child: ListTile(
                key: const Key('account_location_spoofing'),
                leading: const Icon(Icons.wrong_location_outlined),
                title: Text(tr('Location spoofing')),
                subtitle: Text(tr('Pretend to be somewhere else, or drive a route (test builds only)')),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => LocationSpoofScreen(spoofer: LocationSpoofer.instance))),
              ),
            ),
          ],
          if (onOpenDeveloperTools != null) ...[
            const SizedBox(height: VaayuSpacing.md),
            VaayuCard(
              padding: EdgeInsets.zero,
              child: ListTile(
                key: const Key('account_developer_tools'),
                leading: const Icon(Icons.developer_mode),
                title: Text(tr('Developer tools')),
                subtitle: Text(tr('Simulator and diagnostics (test builds only)')),
                onTap: onOpenDeveloperTools,
              ),
            ),
          ],
          const SizedBox(height: VaayuSpacing.lg),
          VaayuButton(
            key: const Key('account_sign_out'),
            label: tr('Sign out'),
            variant: VaayuButtonVariant.danger,
            leadingIcon: Icons.logout,
            onPressed: () => _confirmSignOut(context),
          ),
        ],
      ),
    );
  }
}
