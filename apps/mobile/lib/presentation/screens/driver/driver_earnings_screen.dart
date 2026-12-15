import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import 'package:flutter/services.dart';

import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/driver/driver_trips_models.dart';
import '../../../domain/wallet/wallet_models.dart';
import '../../../domain/wallet/wallet_service.dart';
import '../../common/widgets/status_badge.dart';
import '../../common/widgets/vaayu_button.dart';
import '../../../core/i18n/app_language.dart';
import 'driver_statements.dart';

/// Driver earnings: this week's earnings, pocket (balance, cash limit, deposit, withdraw), customer tips,
/// and the payout, pocket, deduction and tips statements. Money figures come from the server ledger.
class DriverEarningsScreen extends StatefulWidget {
  final WalletService walletService;
  /// UPI ID saved on the driver's profile, used to prefill the withdrawal form.
  final String? savedUpiId;
  /// Cash the driver may still collect on cash trips (from the profile); hidden when unknown.
  final double? cashLimit;
  /// Cash from cash trips the driver is holding.
  final double? cashInHand;
  /// Fixed "now" for tests.
  final DateTime? now;

  const DriverEarningsScreen({super.key, required this.walletService, this.savedUpiId, this.cashLimit, this.cashInHand, this.now});

  @override
  State<DriverEarningsScreen> createState() => _DriverEarningsScreenState();
}

class _DriverEarningsScreenState extends State<DriverEarningsScreen> {
  DriverWallet? _wallet;
  DriverEarningsSummary? _summary;
  bool _loading = true;
  String? _error;

  (DateTime, DateTime) get _week => weekOf(widget.now ?? DateTime.now());

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = _wallet == null;
      _error = null;
    });
    try {
      final results = await Future.wait([
        widget.walletService.fetchDriverWallet(limit: 100),
        widget.walletService.fetchEarningsSummary(days: 31).then<DriverEarningsSummary?>((s) => s).catchError((_) => null),
      ]);
      if (!mounted) return;
      setState(() {
        _wallet = results[0] as DriverWallet;
        _summary = results[1] as DriverEarningsSummary?;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString().replaceFirst('Exception: ', '');
        _loading = false;
      });
    }
  }

  Future<void> _openWithdraw() async {
    final wallet = _wallet;
    if (wallet == null) return;
    final payout = await showModalBottomSheet<DriverPayout>(
      context: context,
      isScrollControlled: true,
      builder: (_) => _WithdrawSheet(walletService: widget.walletService, wallet: wallet, savedUpiId: widget.savedUpiId),
    );
    if (payout != null && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('${tr('Withdrawal requested')}: ₹${payout.amount.toStringAsFixed(2)}')),
      );
      _load();
    }
  }

  void _openDeposit() {
    final colors = VaayuTheme.colorsOf(context);
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (sheet) => SafeArea(
        child: Padding(
          key: const Key('driver_deposit_sheet'),
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(tr('Deposit cash'), style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: colors.textPrimary)),
            const SizedBox(height: 10),
            if (widget.cashInHand != null)
              Text('${tr('Cash you are holding from cash trips')}: ${rupees(widget.cashInHand!)}', style: TextStyle(fontWeight: FontWeight.w700, color: colors.textPrimary)),
            const SizedBox(height: 8),
            Text(
              tr('Depositing cash in the app is not available yet. When it is, paying in your cash raises your cash limit so you keep getting cash trips. Until then, ask Vaayu support how to settle cash.'),
              style: TextStyle(color: colors.textSecondary, height: 1.4),
            ),
            const SizedBox(height: 16),
            SizedBox(width: double.infinity, child: OutlinedButton(onPressed: () => Navigator.of(sheet).pop(), child: Text(tr('OK')))),
          ]),
        ),
      ),
    );
  }

  void _push(Widget page) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));

  Widget _hero((DateTime, DateTime) week, DriverEarningsSummary? summary, double total, double tips, double paid, int tripCount) {
    const navy = Color(0xFF082346);
    const orange = Color(0xFFFE8006);
    final days = List.generate(7, (i) => DateTime(week.$1.year, week.$1.month, week.$1.day).add(Duration(days: i)));
    double amountOn(DateTime d) {
      final key = '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
      return (summary?.dayRows ?? const <DriverEarningsDay>[]).where((r) => r.date.startsWith(key)).fold(0.0, (a, r) => a + r.total);
    }
    final amounts = days.map(amountOn).toList();
    final peak = amounts.fold(0.0, (a, b) => b > a ? b : a);
    const letters = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    Widget stat(String label, String value) => Expanded(
          child: Container(
            padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 12),
            decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.08), borderRadius: BorderRadius.circular(14)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(label, style: const TextStyle(fontSize: 12, color: Color(0xFFC9D3E3))),
              const SizedBox(height: 2),
              Text(value, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: Colors.white)),
            ]),
          ),
        );
    return Material(
      key: const Key('driver_week_earnings'),
      color: navy,
      borderRadius: BorderRadius.circular(24),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: summary == null ? null : () => _push(WeekEarningsScreen(days: summary.dayRows, week: week)),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 20, 20, 18),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${tr('Earnings')}: ${weekLabel(week)} →', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: Color(0xFFC9D3E3))),
            const SizedBox(height: 6),
            Text(summary == null ? '—' : rupees(total), key: const Key('driver_week_total'), style: const TextStyle(fontSize: 40, fontWeight: FontWeight.w900, color: Colors.white)),
            const SizedBox(height: 16),
            if (peak <= 0)
              Padding(padding: const EdgeInsets.only(bottom: 4), child: Text(tr('No trips this week yet. Go online to start earning.'), style: const TextStyle(fontSize: 14, color: Color(0xFFC9D3E3)))),
            if (peak > 0)
            SizedBox(
              height: 86,
              child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                for (var i = 0; i < 7; i++)
                  Expanded(
                    child: Column(mainAxisAlignment: MainAxisAlignment.end, children: [
                      Container(
                        height: peak <= 0 ? 4 : (amounts[i] / peak * 60).clamp(4, 60).toDouble(),
                        margin: const EdgeInsets.symmetric(horizontal: 6),
                        decoration: BoxDecoration(color: amounts[i] > 0 ? orange : Colors.white24, borderRadius: BorderRadius.circular(6)),
                      ),
                      const SizedBox(height: 6),
                      Text(letters[i], style: const TextStyle(fontSize: 12, color: Color(0xFFC9D3E3))),
                    ]),
                  ),
              ]),
            ),
            const SizedBox(height: 14),
            Row(children: [
              stat(tr('Trips'), '$tripCount'),
              const SizedBox(width: 10),
              stat(tr('Per trip'), tripCount == 0 ? '—' : rupees(total / tripCount)),
              const SizedBox(width: 10),
              stat(tr('Paid out'), rupees(paid)),
            ]),
          ]),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final wallet = _wallet;
    final summary = _summary;
    final week = _week;
    final trips = summary?.trips ?? const <DriverTripRow>[];
    final weekTotal = (summary?.dayRows ?? const <DriverEarningsDay>[]).where((d) => inWeek(DateTime.tryParse(d.date), week)).fold(0.0, (s, d) => s + d.total);
    final weekTips = trips.where((t) => inWeek(t.completedAt, week)).fold(0.0, (s, t) => s + t.tip);
    final weekPayouts = (wallet?.payouts ?? const <DriverPayout>[]).where((p) => inWeek(p.createdAt, week)).toList();
    final weekPaid = weekPayouts.fold(0.0, (s, p) => s + p.amount);
    final allPaid = weekPayouts.isNotEmpty && weekPayouts.every((p) => p.status == 'PAID');
    final canWithdraw = wallet != null && wallet.withdrawable >= wallet.payoutMin;

    Widget card({required Widget child, Key? key, VoidCallback? onTap, EdgeInsets padding = const EdgeInsets.all(18)}) => Material(
          key: key,
          color: colors.surface,
          borderRadius: BorderRadius.circular(20),
          clipBehavior: Clip.antiAlias,
          child: InkWell(onTap: onTap, child: Padding(padding: padding, child: child)),
        );

    Widget heading(String text) => Padding(
          padding: const EdgeInsets.fromLTRB(0, 22, 0, 10),
          child: Row(children: [
            Expanded(child: Divider(color: colors.border)),
            Padding(padding: const EdgeInsets.symmetric(horizontal: 12), child: Text(text, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, letterSpacing: 1.2, color: colors.textSecondary))),
            Expanded(child: Divider(color: colors.border)),
          ]),
        );

    Widget line(String keyName, String label, String value, VoidCallback onTap) => InkWell(
          key: ValueKey(keyName),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 14),
            child: Row(children: [
              Expanded(child: Text(label, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: colors.textPrimary))),
              Text(value, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: colors.textPrimary)),
              const SizedBox(width: 10),
              Icon(Icons.chevron_right, color: colors.textPrimary),
            ]),
          ),
        );

    Widget service(String keyName, Widget top, String title, String? sub, VoidCallback onTap) => Expanded(
          child: card(
            key: ValueKey(keyName),
            onTap: onTap,
            child: SizedBox(
              height: 118,
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                top,
                const Spacer(),
                Text(title, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: colors.textPrimary, height: 1.2)),
                if (sub != null) Text(sub, style: TextStyle(fontSize: 13, color: colors.textSecondary)),
              ]),
            ),
          ),
        );

    final List<Widget> body = wallet == null
        ? [
            const SizedBox(height: 80),
            if (_loading) const Center(child: CircularProgressIndicator()),
            if (_error != null) ...[
              Text(_error!, textAlign: TextAlign.center, style: TextStyle(color: colors.textSecondary)),
              const SizedBox(height: 12),
              Center(child: OutlinedButton(key: const Key('driver_earnings_retry'), onPressed: _load, child: Text(tr('Try again')))),
            ],
          ]
        : [
            _hero(week, summary, weekTotal, weekTips, weekPaid, trips.where((t) => inWeek(t.completedAt, week)).length),
            const SizedBox(height: 4),
            heading(tr('POCKET')),
            card(
              key: const Key('driver_pocket_card'),
              child: Column(children: [
                line('driver_wallet_withdrawable', tr('Pocket balance'), rupees(wallet.withdrawable),
                    () => _push(PocketStatementScreen(trips: trips, payouts: wallet.payouts, balance: wallet.withdrawable))),
                if (widget.cashLimit != null) ...[
                  CustomPaint(size: const Size(double.infinity, 1), painter: _DashPainter(colors.border)),
                  line('driver_cash_limit', tr('Available cash limit'), rupees(widget.cashLimit!), _openDeposit),
                ],
                if (wallet.heldForPayout > 0)
                  Align(alignment: Alignment.centerLeft, child: Padding(padding: const EdgeInsets.only(bottom: 8), child: Text('${rupees(wallet.heldForPayout)} ${tr('held for a payout in review')}', style: TextStyle(fontSize: 12, color: colors.textSecondary)))),
                const SizedBox(height: 6),
                Row(children: [
                  Expanded(
                    child: OutlinedButton(
                      key: const Key('driver_deposit'),
                      style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(54), foregroundColor: colors.textPrimary, side: BorderSide(color: colors.textPrimary, width: 1.4), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)), textStyle: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                      onPressed: _openDeposit,
                      child: Text(tr('Deposit')),
                    ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: FilledButton(
                      key: const Key('driver_wallet_withdraw'),
                      style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(54), backgroundColor: colors.cta, foregroundColor: colors.onCta, disabledBackgroundColor: colors.border, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)), textStyle: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                      onPressed: canWithdraw ? _openWithdraw : null,
                      child: Text(tr('Withdraw')),
                    ),
                  ),
                ]),
                if (!canWithdraw)
                  Padding(padding: const EdgeInsets.only(top: 8), child: Text('${tr('You can withdraw from')} ${rupees(wallet.payoutMin)}', style: TextStyle(fontSize: 12, color: colors.textTertiary))),
              ]),
            ),
            const SizedBox(height: 14),
            card(
              key: const Key('driver_tips_card'),
              onTap: () => _push(TipsStatementScreen(trips: trips)),
              padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 6),
              child: Row(children: [
                Icon(Icons.payments_outlined, color: colors.textPrimary),
                const SizedBox(width: 12),
                Expanded(child: Padding(padding: const EdgeInsets.symmetric(vertical: 14), child: Text(tr('Customer tips this week'), style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: colors.textPrimary)))),
                Text(rupees(weekTips), style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: colors.textPrimary)),
                const SizedBox(width: 10),
                Icon(Icons.chevron_right, color: colors.textPrimary),
              ]),
            ),
            heading(tr('MORE SERVICES')),
            Row(children: [
              service('driver_payout_tile',
                  Row(children: [
                    Flexible(child: Text(rupees(weekPaid), overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 24, fontWeight: FontWeight.w900, color: colors.textPrimary))),
                    if (allPaid) const Padding(padding: EdgeInsets.only(left: 8), child: Icon(Icons.check_circle, color: Color(0xFF1B7F3B))),
                  ]),
                  tr('Payout'), weekLabel(week), () => _push(PayoutStatementScreen(payouts: wallet.payouts, week: week))),
              const SizedBox(width: 14),
              service('driver_pocket_statement', Icon(Icons.receipt_long, size: 36, color: colors.textPrimary), tr('Pocket statement'), null,
                  () => _push(PocketStatementScreen(trips: trips, payouts: wallet.payouts, balance: wallet.withdrawable))),
            ]),
            const SizedBox(height: 14),
            Row(children: [
              service('driver_deduction_statement', Icon(Icons.description, size: 36, color: colors.textPrimary), tr('Deduction statement'), null,
                  () => _push(DeductionStatementScreen(trips: trips, week: week))),
              const SizedBox(width: 14),
              service('driver_tips_statement', Icon(Icons.payments, size: 36, color: colors.textPrimary), tr('Customer tips statement'), null,
                  () => _push(TipsStatementScreen(trips: trips))),
            ]),
            if (wallet.isTestMoney)
              Padding(padding: const EdgeInsets.only(top: 16), child: StatusBadge(label: tr('Test money: no real bank transfer yet'), type: StatusBadgeType.warning)),
            const SizedBox(height: 24),
          ];

    return Scaffold(
      backgroundColor: colors.background,
      appBar: AppBar(title: Text(tr('Earnings'))),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(padding: VaayuSpacing.pagePadding, children: body),
      ),
    );
  }
}

class _DashPainter extends CustomPainter {
  final Color color;
  _DashPainter(this.color);
  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()..color = color..strokeWidth = 1;
    for (double x = 0; x < size.width; x += 10) {
      canvas.drawLine(Offset(x, 0), Offset(x + 5, 0), p);
    }
  }

  @override
  bool shouldRepaint(covariant _DashPainter old) => old.color != color;
}

class _WithdrawSheet extends StatefulWidget {
  final WalletService walletService;
  final DriverWallet wallet;
  final String? savedUpiId;

  const _WithdrawSheet({required this.walletService, required this.wallet, this.savedUpiId});

  @override
  State<_WithdrawSheet> createState() => _WithdrawSheetState();
}

class _WithdrawSheetState extends State<_WithdrawSheet> {
  late final TextEditingController _amountController;
  late final TextEditingController _upiController;
  bool _busy = false;
  String? _error;
  String? _key;
  String? _keyFor;

  @override
  void initState() {
    super.initState();
    final max = widget.wallet.withdrawable < widget.wallet.payoutMax ? widget.wallet.withdrawable : widget.wallet.payoutMax;
    _amountController = TextEditingController(text: max.toStringAsFixed(2));
    _upiController = TextEditingController(text: widget.savedUpiId ?? '');
  }

  @override
  void dispose() {
    _amountController.dispose();
    _upiController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final w = widget.wallet;
    final amount = double.tryParse(_amountController.text.trim());
    final upi = _upiController.text.trim();
    if (amount == null || amount < w.payoutMin || amount > w.payoutMax) {
      setState(() => _error =
          'Enter an amount between ₹${w.payoutMin.toStringAsFixed(0)} and ₹${w.payoutMax.toStringAsFixed(0)}.');
      return;
    }
    if (amount > w.withdrawable) {
      setState(() => _error = 'You can withdraw up to ₹${w.withdrawable.toStringAsFixed(2)}.');
      return;
    }
    if (!RegExp(r'^[\w.\-]{2,256}@[\w.\-]{2,64}$').hasMatch(upi)) {
      setState(() => _error = 'Enter a valid UPI ID, like name@bank.');
      return;
    }
    final keyFor = '${amount.toStringAsFixed(2)}|$upi';
    if (_key == null || _keyFor != keyFor) {
      _key = widget.walletService.newIdempotencyKey('payout');
      _keyFor = keyFor;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final payout = await widget.walletService.requestPayout(amount: amount, upiId: upi, idempotencyKey: _key!);
      if (!mounted) return;
      Navigator.of(context).pop(payout);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = e.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final textTheme = Theme.of(context).textTheme;
    return Padding(
      padding: EdgeInsets.only(
        left: VaayuSpacing.lg,
        right: VaayuSpacing.lg,
        top: VaayuSpacing.lg,
        bottom: MediaQuery.viewInsetsOf(context).bottom + VaayuSpacing.lg,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(tr('Withdraw to UPI'), style: textTheme.titleLarge?.copyWith(color: colors.textPrimary)),
          const SizedBox(height: VaayuSpacing.md),
          TextField(
            key: const Key('driver_withdraw_amount'),
            controller: _amountController,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'^\d*\.?\d{0,2}'))],
            decoration: InputDecoration(prefixText: '₹ ', labelText: tr('Amount'), border: const OutlineInputBorder()),
          ),
          const SizedBox(height: VaayuSpacing.md),
          TextField(
            key: const Key('driver_withdraw_upi'),
            controller: _upiController,
            keyboardType: TextInputType.emailAddress,
            autocorrect: false,
            decoration: InputDecoration(labelText: tr('UPI ID'), hintText: tr('name@bank'), border: const OutlineInputBorder()),
            onSubmitted: (_) => _busy ? null : _submit(),
          ),
          if (_error != null) ...[
            const SizedBox(height: VaayuSpacing.sm),
            Text(_error!, style: textTheme.bodySmall?.copyWith(color: colors.danger)),
          ],
          const SizedBox(height: VaayuSpacing.sm),
          Text(tr('The amount is held from your balance until operations reviews the request.'),
              style: textTheme.bodySmall?.copyWith(color: colors.textSecondary)),
          const SizedBox(height: VaayuSpacing.md),
          VaayuButton(
            key: const Key('driver_withdraw_submit'),
            label: tr('Request withdrawal'),
            isLoading: _busy,
            onPressed: _busy ? null : _submit,
          ),
        ],
      ),
    );
  }
}
