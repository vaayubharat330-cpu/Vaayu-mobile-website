import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/wallet/wallet_models.dart';

/// One ledger line: what it was, when, and the signed amount.
class WalletTransactionTile extends StatelessWidget {
  final WalletTransaction transaction;

  const WalletTransactionTile({super.key, required this.transaction});

  static String formatWhen(DateTime? when) {
    if (when == null) return '';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    final hh = when.hour.toString().padLeft(2, '0');
    final mm = when.minute.toString().padLeft(2, '0');
    return '${when.day} ${months[when.month - 1]} ${when.year}, $hh:$mm';
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final textTheme = Theme.of(context).textTheme;
    final t = transaction;
    final amountColor = t.isCredit ? colors.success : colors.textPrimary;
    final sign = t.isCredit ? '+' : '−';
    final subtitle = [
      formatWhen(t.createdAt),
      if (t.tripId != null) 'Trip ${t.tripId}',
    ].where((s) => s.isNotEmpty).join(' · ');

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: VaayuSpacing.sm),
      child: Row(
        children: [
          Icon(t.isCredit ? Icons.south_west : Icons.north_east, size: 20, color: amountColor),
          const SizedBox(width: VaayuSpacing.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(t.label, style: textTheme.bodyLarge?.copyWith(color: colors.textPrimary)),
                if (subtitle.isNotEmpty)
                  Text(subtitle, style: textTheme.bodySmall?.copyWith(color: colors.textSecondary)),
              ],
            ),
          ),
          Text('$sign₹${t.amount.abs().toStringAsFixed(2)}',
              style: textTheme.bodyLarge?.copyWith(color: amountColor, fontWeight: FontWeight.w600)),
        ],
      ),
    );
  }
}
