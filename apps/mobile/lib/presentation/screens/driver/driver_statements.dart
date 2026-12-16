import 'package:flutter/material.dart' hide Text;

import '../../../core/i18n/app_language.dart';
import '../../../core/i18n/tr_text.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../domain/driver/driver_trips_models.dart';
import '../../../domain/wallet/wallet_models.dart';

/// Monday-to-Sunday week that contains [day] (phone time, India).
(DateTime, DateTime) weekOf(DateTime day) {
  final d = DateTime(day.year, day.month, day.day);
  final start = d.subtract(Duration(days: d.weekday - 1));
  return (start, start.add(const Duration(days: 6)));
}

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
String dayMonth(DateTime d) => '${d.day.toString().padLeft(2, '0')} ${_months[d.month - 1]}';
String weekLabel((DateTime, DateTime) w) => '${w.$1.day} ${_months[w.$1.month - 1]} - ${w.$2.day} ${_months[w.$2.month - 1]}';
String rupees(double v) => v == v.roundToDouble() ? '₹${v.toStringAsFixed(0)}' : '₹${v.toStringAsFixed(2)}';
String _time(DateTime d) {
  final h = d.hour % 12 == 0 ? 12 : d.hour % 12;
  return '${dayMonth(d)}, $h:${d.minute.toString().padLeft(2, '0')} ${d.hour < 12 ? 'AM' : 'PM'}';
}

bool inWeek(DateTime? t, (DateTime, DateTime) w) {
  if (t == null) return false;
  final d = DateTime(t.year, t.month, t.day);
  return !d.isBefore(w.$1) && !d.isAfter(w.$2);
}

String _place(DriverTripRow t) {
  final a = t.pickupAddress, b = t.dropAddress;
  if (a != null && b != null) return '${a.split(',').first} → ${b.split(',').first}';
  return a ?? b ?? '';
}

/// Shared page: title, a summary block, then rows (or an empty message).
class _StatementPage extends StatelessWidget {
  final String title;
  final String totalLabel;
  final String total;
  final String? note;
  final String emptyText;
  final List<Widget> rows;
  final Key pageKey;
  const _StatementPage({required this.title, required this.totalLabel, required this.total, required this.emptyText, required this.rows, required this.pageKey, this.note});

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    return Scaffold(
      key: pageKey,
      backgroundColor: colors.background,
      appBar: AppBar(title: Text(title)),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Container(
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(color: colors.surface, borderRadius: BorderRadius.circular(20)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(totalLabel, style: TextStyle(color: colors.textSecondary)),
            const SizedBox(height: 4),
            Text(total, key: const Key('statement_total'), style: TextStyle(fontSize: 30, fontWeight: FontWeight.w800, color: colors.textPrimary)),
            if (note != null) ...[
              const SizedBox(height: 8),
              Text(note!, style: TextStyle(fontSize: 12, color: colors.textTertiary, height: 1.4)),
            ],
          ]),
        ),
        const SizedBox(height: 12),
        if (rows.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 40),
            child: Text(emptyText, key: const Key('statement_empty'), textAlign: TextAlign.center, style: TextStyle(color: colors.textSecondary)),
          )
        else
          Material(
            color: colors.surface,
            borderRadius: BorderRadius.circular(20),
            clipBehavior: Clip.antiAlias,
            child: Column(children: [
              for (var i = 0; i < rows.length; i++) ...[rows[i], if (i < rows.length - 1) Divider(height: 1, indent: 16, color: colors.border)],
            ]),
          ),
      ]),
    );
  }
}

Widget _row(BuildContext context, {required Key key, required IconData icon, required String title, required String subtitle, required String amount, Color? amountColor, String? trailingNote}) {
  final colors = VaayuTheme.colorsOf(context);
  return ListTile(
    key: key,
    leading: CircleAvatar(radius: 20, backgroundColor: colors.background, child: Icon(icon, size: 20, color: colors.textPrimary)),
    title: Text(title, style: TextStyle(fontWeight: FontWeight.w700, color: colors.textPrimary)),
    subtitle: Text(subtitle, style: TextStyle(fontSize: 12, color: colors.textSecondary)),
    trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
      Text(amount, style: TextStyle(fontWeight: FontWeight.w800, color: amountColor ?? colors.textPrimary)),
      if (trailingNote != null) Text(trailingNote, style: TextStyle(fontSize: 11, color: colors.textTertiary)),
    ]),
  );
}

String _payoutStatus(String s) => switch (s) { 'PAID' => 'Paid', 'REJECTED' => 'Returned to balance', _ => 'In review' };
Color _payoutColor(String s) => switch (s) { 'PAID' => const Color(0xFF1B7F3B), 'REJECTED' => const Color(0xFFB3261E), _ => const Color(0xFFB05804) };

/// Payouts: every withdrawal requested this week, then earlier ones.
class PayoutStatementScreen extends StatelessWidget {
  final List<DriverPayout> payouts;
  final (DateTime, DateTime) week;
  const PayoutStatementScreen({super.key, required this.payouts, required this.week});

  @override
  Widget build(BuildContext context) {
    final thisWeek = payouts.where((p) => inWeek(p.createdAt, week)).toList();
    final earlier = payouts.where((p) => !inWeek(p.createdAt, week)).toList();
    final paid = thisWeek.where((p) => p.status == 'PAID').fold(0.0, (s, p) => s + p.amount);
    Widget tile(int i, DriverPayout p) => _row(context,
        key: ValueKey('payout_row_$i'),
        icon: Icons.account_balance_outlined,
        title: p.upiId == null ? tr('Payout') : '${tr('Payout to')} ${p.upiId}',
        subtitle: [if (p.createdAt != null) _time(p.createdAt!), if (p.transactionId != null) 'Ref ${p.transactionId}'].join(' · '),
        amount: rupees(p.amount),
        amountColor: _payoutColor(p.status),
        trailingNote: tr(_payoutStatus(p.status)));
    var i = 0;
    return _StatementPage(
      pageKey: const Key('payout_statement'),
      title: tr('Payouts'),
      totalLabel: '${tr('Paid this week')} (${weekLabel(week)})',
      total: rupees(paid),
      note: tr('A withdrawal is held from your balance while Vaayu reviews it. If it is not approved, the money goes back to your balance.'),
      emptyText: tr('No payouts yet. Withdraw from your pocket balance to get paid to UPI.'),
      rows: [
        for (final p in thisWeek) tile(i++, p),
        if (earlier.isNotEmpty) Padding(padding: const EdgeInsets.fromLTRB(16, 14, 16, 6), child: Align(alignment: Alignment.centerLeft, child: Text(tr('Earlier'), style: const TextStyle(fontWeight: FontWeight.w800)))),
        for (final p in earlier) tile(i++, p),
      ],
    );
  }
}

/// Pocket statement: every trip and payout, newest first.
class PocketStatementScreen extends StatelessWidget {
  final List<DriverTripRow> trips;
  final List<DriverPayout> payouts;
  final double balance;
  const PocketStatementScreen({super.key, required this.trips, required this.payouts, required this.balance});

  @override
  Widget build(BuildContext context) {
    final items = <(DateTime, Widget Function(int))>[];
    for (final t in trips) {
      items.add((t.completedAt ?? DateTime(2000), (i) => _row(context,
          key: ValueKey('pocket_row_$i'),
          icon: t.isCash ? Icons.payments_outlined : Icons.local_shipping_outlined,
          title: '${tr('Trip')} #${t.shortId}',
          subtitle: [if (t.completedAt != null) _time(t.completedAt!), _place(t)].where((e) => e.isNotEmpty).join(' · '),
          amount: t.isCash ? rupees(t.cashCollected) : (t.earned == null ? rupees(t.fare) : '+${rupees(t.earned!)}'),
          amountColor: t.isCash ? null : const Color(0xFF1B7F3B),
          trailingNote: t.isCash ? tr('Cash collected') : (t.earned == null ? tr('Crediting soon') : tr('Credited')))));
    }
    for (final p in payouts) {
      items.add((p.createdAt ?? DateTime(2000), (i) => _row(context,
          key: ValueKey('pocket_row_$i'),
          icon: Icons.account_balance_outlined,
          title: tr('Payout'),
          subtitle: p.createdAt == null ? '' : _time(p.createdAt!),
          amount: '-${rupees(p.amount)}',
          amountColor: _payoutColor(p.status),
          trailingNote: tr(_payoutStatus(p.status)))));
    }
    items.sort((a, b) => b.$1.compareTo(a.$1));
    return _StatementPage(
      pageKey: const Key('pocket_statement'),
      title: tr('Balance history'),
      totalLabel: tr('Available balance'),
      total: rupees(balance),
      note: tr('Trips from the last 31 days and all your payouts. Wallet trips show what was credited after commission and GST; cash trips show the cash you collected and your share of it.'),
      emptyText: tr('No trips or payouts yet.'),
      rows: [for (var i = 0; i < items.length; i++) items[i].$2(i)],
    );
  }
}

/// Deductions: commission and GST kept from this week's wallet trips.
class DeductionStatementScreen extends StatelessWidget {
  final List<DriverTripRow> trips;
  final (DateTime, DateTime) week;
  const DeductionStatementScreen({super.key, required this.trips, required this.week});

  @override
  Widget build(BuildContext context) {
    final rows = trips.where((t) => inWeek(t.completedAt, week) && (t.deduction ?? 0) > 0).toList();
    final total = rows.fold(0.0, (s, t) => s + t.deduction!);
    return _StatementPage(
      pageKey: const Key('deduction_statement'),
      title: tr('Deductions'),
      totalLabel: '${tr('Deducted this week')} (${weekLabel(week)})',
      total: rupees(total),
      note: tr('Commission and GST kept by Vaayu from wallet trips (fare minus what was credited to you). On cash trips, the service fee you owe Vaayu is shown on the Earnings page.'),
      emptyText: tr('No deductions this week.'),
      rows: [
        for (var i = 0; i < rows.length; i++)
          _row(context,
              key: ValueKey('deduction_row_$i'),
              icon: Icons.receipt_long_outlined,
              title: '${tr('Trip')} #${rows[i].shortId}',
              subtitle: '${rows[i].completedAt == null ? '' : _time(rows[i].completedAt!)} · ${tr('Fare')} ${rupees(rows[i].fare)}',
              amount: '-${rupees(rows[i].deduction!)}',
              amountColor: const Color(0xFFB3261E),
              trailingNote: '${tr('You got')} ${rupees(rows[i].earned ?? 0)}'),
      ],
    );
  }
}

/// Customer tips: every tip, one row per customer trip.
class TipsStatementScreen extends StatelessWidget {
  final List<DriverTripRow> trips;
  const TipsStatementScreen({super.key, required this.trips});

  @override
  Widget build(BuildContext context) {
    final rows = trips.where((t) => t.tip > 0).toList();
    final total = rows.fold(0.0, (s, t) => s + t.tip);
    return _StatementPage(
      pageKey: const Key('tips_statement'),
      title: tr('Tips received'),
      totalLabel: tr('Tips in the last 31 days'),
      total: rupees(total),
      note: tr('Customers can tip up to 7 days after a delivery. You keep the whole tip.'),
      emptyText: tr('No tips yet. Customers can tip you after a delivery.'),
      rows: [
        for (var i = 0; i < rows.length; i++)
          _row(context,
              key: ValueKey('tip_row_$i'),
              icon: Icons.volunteer_activism_outlined,
              title: '${tr('Customer on trip')} #${rows[i].shortId}',
              subtitle: [if (rows[i].completedAt != null) _time(rows[i].completedAt!), _place(rows[i])].where((e) => e.isNotEmpty).join(' · '),
              amount: '+${rupees(rows[i].tip)}',
              amountColor: const Color(0xFF1B7F3B),
              trailingNote: rows[i].customerRating == null ? null : '★ ${rows[i].customerRating}'),
      ],
    );
  }
}

/// Day-by-day breakdown of the week's earnings.
class WeekEarningsScreen extends StatelessWidget {
  final List<DriverEarningsDay> days;
  final (DateTime, DateTime) week;
  const WeekEarningsScreen({super.key, required this.days, required this.week});

  @override
  Widget build(BuildContext context) {
    final rows = days.where((d) {
      final t = DateTime.tryParse(d.date);
      return inWeek(t, week);
    }).toList();
    final total = rows.fold(0.0, (s, d) => s + d.total);
    return _StatementPage(
      pageKey: const Key('week_earnings'),
      title: '${tr('Earnings')}: ${weekLabel(week)}',
      totalLabel: tr('This week'),
      total: rupees(total),
      note: tr('Wallet earnings after commission and GST, cash collected, and customer tips. Your earnings count only your share of cash orders.'),
      emptyText: tr('No trips this week yet.'),
      rows: [
        for (var i = 0; i < rows.length; i++)
          _row(context,
              key: ValueKey('week_day_$i'),
              icon: Icons.calendar_today_outlined,
              title: rows[i].isToday ? tr('Today') : dayMonth(DateTime.parse(rows[i].date)),
              subtitle: '${rows[i].trips} ${tr('trips')} · ${tr('Wallet')} ${rupees(rows[i].walletEarnings)} · ${tr('Cash')} ${rupees(rows[i].cashCollected)}',
              amount: rupees(rows[i].total)),
      ],
    );
  }
}
