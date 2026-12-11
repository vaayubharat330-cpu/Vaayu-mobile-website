import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import '../../../core/i18n/app_language.dart';

import '../../../core/theme/vaayu_theme.dart';

/// Driver Account > Partner FAQ: plain answers to what drivers ask most. Raising a request or asking for a call
/// back is under "Help & support".
class PartnerFaqScreen extends StatelessWidget {
  /// When set, a "Raise a ticket" button sits under the answers.
  final void Function(BuildContext context)? onRaiseTicket;
  const PartnerFaqScreen({super.key, this.onRaiseTicket});

  static const List<(String, String)> entries = [
    ('How do I get paid?',
        'Wallet trips are credited to your Earnings after Vaayu commission and GST. Cash trips are paid to you directly by the customer, so they are not in your withdrawable balance.'),
    ('How do I withdraw my earnings?',
        'Open Earnings and tap Withdraw to UPI. You can withdraw once you have ₹100 or more. The amount is held from your balance until operations reviews the request, and it returns to your balance if the request is rejected.'),
    ('The customer cancelled. Do I get anything?',
        'If the customer cancels before you accept, within 3 minutes of your accepting, or when you were late, there is no fee. Otherwise the customer pays a cancellation fee based on your vehicle and the distance you drove towards the pickup, and you receive 80% of it. It shows in Today earnings at once and becomes withdrawable when the customer\'s next booking pays the fee.'),
    ('What if I need to cancel?',
        'Before you accept, decline the offer. After you accept, cancelling is a request: the trip stays with you until operations approves it, so give the real reason. A cancellation without a good reason can carry a penalty. You can also ask the customer to cancel, which costs you nothing.'),
    ('Why does my trip show "crediting soon"?',
        'A wallet trip is credited to your Earnings shortly after delivery. If it still shows after a few minutes, pull down to refresh, then raise a request under Help & support with the trip reference.'),
    ('What do I do in an emergency?',
        'Call 112 for police or 108 for an ambulance. The SOS button alerts the Vaayu operations team with your location; it does not call the emergency services for you.'),
    ('Why am I not getting offers?',
        'Check that you are ONLINE, that your location is on and shows a fix, and that your identity and vehicle documents are approved under Identity & KYC. Offers only come from nearby orders that suit your vehicle.'),
    ('How do I reach Vaayu?',
        'Open Account > Help & support to raise a request or ask for a call back. Replies appear there.'),
  ];

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Partner FAQ')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          for (var i = 0; i < entries.length; i++)
            Card(
              child: ExpansionTile(
                key: ValueKey('faq_$i'),
                title: Text(entries[i].$1, style: TextStyle(color: colors.textPrimary, fontWeight: FontWeight.w600)),
                childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                expandedCrossAxisAlignment: CrossAxisAlignment.start,
                children: [Text(entries[i].$2, style: TextStyle(color: colors.textSecondary, height: 1.4))],
              ),
            ),
          if (onRaiseTicket != null) ...[
            const SizedBox(height: 12),
            FilledButton.icon(
              key: const Key('faq_raise_ticket'),
              icon: const Icon(Icons.confirmation_number_outlined),
              label: Text(tr('Still need help? Raise a ticket')),
              onPressed: () => onRaiseTicket!(context),
            ),
          ],
        ],
      ),
    );
  }
}
