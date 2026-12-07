import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../core/theme/vaayu_theme.dart';

/// Account > Help: plain answers to what senders ask most. Raising a request or asking for a call back is under
/// "Help & support".
class CustomerFaqScreen extends StatelessWidget {
  const CustomerFaqScreen({super.key});

  static const List<(String, String)> entries = [
    ('How is the price worked out?',
        'The price comes from the road distance and time of your whole route, plus any loading help and waiting time. You see it before you book. Extra stops do not add a price of their own: only the longer route does.'),
    ('How do extra stops work?',
        'After choosing pickup and drop, tap "Add a stop". Each stop is either a pickup or a drop, chosen with a pin on the map. You can add up to 3. The driver visits them in order, and each stop has its own 4-digit code that goes to the mobile number you enter, or stays with you if you leave it blank.'),
    ('What are the codes for?',
        'Your pickup code goes to the driver when they collect the parcel. The delivery code is read out by the person receiving it. Extra stops have codes too. Never share a code before the parcel is actually handed over.'),
    ('Can I cancel a booking?',
        'Yes, before pickup. It is free before a driver accepts, within 3 minutes of the driver accepting, or when the driver is late. Otherwise a small fee applies that depends on the vehicle and how far the driver has already driven. Cancelling is not possible after pickup; contact support.'),
    ('What if the receiver is not there?',
        'The driver can bring the parcel back to you. A return charge applies, and you read your pickup code to the driver to close the order.'),
    ('Do I pay for waiting?',
        'Each vehicle has some free waiting minutes at pickup and at drop. After that a per-minute charge applies, up to a limit. A live timer shows in the app.'),
    ('Can I book for later?',
        'Yes. Choose "Later" on the booking screen and pick a date and time slot, at least 45 minutes ahead and up to 7 days away. A driver is sent shortly before your slot.'),
    ('Can I tip the driver?',
        'After delivery, open Orders and tap "Tip your driver". The tip is paid from your wallet, from ₹10 to ₹500, and the whole amount goes to the driver.'),
    ('What can I not send?',
        'Illegal, dangerous or prohibited items. You confirm this when you book, and the full list is under "See what Vaayu can\'t carry".'),
    ('How do I reach Vaayu?',
        'Open Account > Help & support to raise a request or ask for a call back. Replies appear there.'),
  ];

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Help and FAQ')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          for (var i = 0; i < entries.length; i++)
            Card(
              child: ExpansionTile(
                key: ValueKey('cfaq_$i'),
                title: Text(entries[i].$1, style: TextStyle(color: colors.textPrimary, fontWeight: FontWeight.w600)),
                childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                expandedCrossAxisAlignment: CrossAxisAlignment.start,
                children: [Text(entries[i].$2, style: TextStyle(color: colors.textSecondary, height: 1.4))],
              ),
            ),
        ],
      ),
    );
  }
}
