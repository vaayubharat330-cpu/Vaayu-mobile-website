import 'package:flutter/material.dart';

import '../../../core/models/auth_session.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../common/widgets/vaayu_button.dart';
import '../../common/widgets/vaayu_card.dart';

/// Signed-in account: who is signed in, and sign out.
/// Developer tools appear only in development builds.
class AccountScreen extends StatelessWidget {
  final AuthSession? session;
  final Future<void> Function() onSignOut;
  final VoidCallback? onOpenDeveloperTools;
  /// Extra rows for the role (for example driver vehicle and KYC status).
  final List<Widget> extraTiles;

  const AccountScreen({
    super.key,
    required this.session,
    required this.onSignOut,
    this.onOpenDeveloperTools,
    this.extraTiles = const [],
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
        title: const Text('Sign out?'),
        content: const Text('You will need a new code to sign in again.'),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text('Stay signed in')),
          TextButton(onPressed: () => Navigator.of(ctx).pop(true), child: const Text('Sign out')),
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
      appBar: AppBar(title: const Text('Account')),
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
                      Text((s?.name.isNotEmpty ?? false) ? s!.name : 'VAAYU user',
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
          if (onOpenDeveloperTools != null) ...[
            const SizedBox(height: VaayuSpacing.md),
            VaayuCard(
              padding: EdgeInsets.zero,
              child: ListTile(
                key: const Key('account_developer_tools'),
                leading: const Icon(Icons.developer_mode),
                title: const Text('Developer tools'),
                subtitle: const Text('Simulator and diagnostics (development builds only)'),
                onTap: onOpenDeveloperTools,
              ),
            ),
          ],
          const SizedBox(height: VaayuSpacing.lg),
          VaayuButton(
            key: const Key('account_sign_out'),
            label: 'Sign out',
            variant: VaayuButtonVariant.danger,
            leadingIcon: Icons.logout,
            onPressed: () => _confirmSignOut(context),
          ),
        ],
      ),
    );
  }
}
