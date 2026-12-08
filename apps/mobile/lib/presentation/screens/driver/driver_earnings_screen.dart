import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import 'package:flutter/services.dart';

import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/wallet/wallet_models.dart';
import '../../../domain/wallet/wallet_service.dart';
import '../../common/widgets/status_badge.dart';
import '../../common/widgets/vaayu_button.dart';
import '../../common/widgets/vaayu_card.dart';
import '../common/wallet_transaction_tile.dart';
import '../../../core/i18n/app_language.dart';

/// Driver earnings: withdrawable balance, withdraw to UPI, payout requests and
/// the earnings ledger. Amounts come from the server ledger (after commission and GST).
class DriverEarningsScreen extends StatefulWidget {
  final WalletService walletService;
  /// UPI ID saved on the driver's profile, used to prefill the withdrawal form.
  final String? savedUpiId;

  const DriverEarningsScreen({super.key, required this.walletService, this.savedUpiId});

  @override
  State<DriverEarningsScreen> createState() => _DriverEarningsScreenState();
}

class _DriverEarningsScreenState extends State<DriverEarningsScreen> {
  DriverWallet? _wallet;
  bool _loading = true;
  String? _error;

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
      final wallet = await widget.walletService.fetchDriverWallet();
      if (!mounted) return;
      setState(() {
        _wallet = wallet;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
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
      builder: (_) => _WithdrawSheet(
        walletService: widget.walletService,
        wallet: wallet,
        savedUpiId: widget.savedUpiId,
      ),
    );
    if (payout != null && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Withdrawal of ₹${payout.amount.toStringAsFixed(2)} requested. It will be reviewed shortly.')),
      );
      _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final textTheme = Theme.of(context).textTheme;
    final wallet = _wallet;

    return Scaffold(
      backgroundColor: colors.background,
      appBar: AppBar(title: Text(tr('Earnings'))),
      // The one action of this screen stays at the bottom, always in reach.
      bottomNavigationBar: wallet == null
          ? null
          : SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
                // IntrinsicHeight: the button must be as tall as its label, not as tall as the screen.
                child: IntrinsicHeight(
                  child: VaayuButton(
                    key: const Key('driver_wallet_withdraw'),
                    label: tr('Withdraw to UPI'),
                    leadingIcon: Icons.account_balance,
                    onPressed: wallet.withdrawable >= wallet.payoutMin ? _openWithdraw : null,
                  ),
                ),
              ),
            ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : ListView(
                padding: VaayuSpacing.pagePadding,
                children: [
                  if (_error != null && wallet == null)
                    VaayuCard(
                      child: Column(children: [
                        Text(_error!, textAlign: TextAlign.center, style: TextStyle(color: colors.danger)),
                        const SizedBox(height: VaayuSpacing.sm),
                        VaayuButton(label: tr('Try again'), variant: VaayuButtonVariant.outlined, onPressed: _load),
                      ]),
                    ),
                  if (wallet != null) ...[
                    VaayuCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(tr('Available to withdraw'),
                              style: textTheme.bodyMedium?.copyWith(color: colors.textSecondary)),
                          const SizedBox(height: VaayuSpacing.xs),
                          Text('₹${wallet.withdrawable.toStringAsFixed(2)}',
                              key: const Key('driver_wallet_withdrawable'),
                              style: textTheme.displaySmall
                                  ?.copyWith(color: colors.textPrimary, fontWeight: FontWeight.w800)),
                          if (wallet.heldForPayout > 0)
                            Padding(
                              padding: const EdgeInsets.only(top: VaayuSpacing.xs),
                              child: Text('₹${wallet.heldForPayout.toStringAsFixed(2)} waiting for payout review',
                                  style: textTheme.bodySmall?.copyWith(color: colors.textSecondary)),
                            ),
                          if (wallet.isTestMoney)
                            Padding(
                              padding: const EdgeInsets.only(top: VaayuSpacing.xs),
                              child: Text(tr('Test mode: approved withdrawals are not sent to a real bank yet.'),
                                  style: textTheme.bodySmall?.copyWith(color: colors.warning)),
                            ),
                          if (wallet.withdrawable < wallet.payoutMin)
                            Padding(
                              padding: const EdgeInsets.only(top: VaayuSpacing.sm),
                              child: Text('You can withdraw once you have ₹${wallet.payoutMin.toStringAsFixed(0)} or more.',
                                  style: textTheme.bodySmall?.copyWith(color: colors.textSecondary)),
                            ),
                          if (wallet.note != null)
                            Padding(
                              padding: const EdgeInsets.only(top: VaayuSpacing.sm),
                              child: Text(wallet.note!,
                                  style: textTheme.bodySmall?.copyWith(color: colors.textTertiary)),
                            ),
                        ],
                      ),
                    ),
                    if (wallet.payouts.isNotEmpty) ...[
                      const SizedBox(height: VaayuSpacing.lg),
                      Text(tr('Withdrawals'), style: textTheme.titleMedium?.copyWith(color: colors.textPrimary)),
                      const SizedBox(height: VaayuSpacing.sm),
                      ...wallet.payouts.map((p) => _PayoutTile(payout: p)),
                    ],
                    const SizedBox(height: VaayuSpacing.lg),
                    Text(tr('Earnings history'), style: textTheme.titleMedium?.copyWith(color: colors.textPrimary)),
                    const SizedBox(height: VaayuSpacing.sm),
                    if (wallet.transactions.isEmpty)
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: VaayuSpacing.lg),
                        child: Text(tr('No earnings yet. Wallet-paid trips you complete appear here.'),
                            textAlign: TextAlign.center,
                            style: textTheme.bodyMedium?.copyWith(color: colors.textSecondary)),
                      )
                    else
                      ...wallet.transactions.map((t) => WalletTransactionTile(transaction: t)),
                  ],
                ],
              ),
      ),
    );
  }
}

class _PayoutTile extends StatelessWidget {
  final DriverPayout payout;

  const _PayoutTile({required this.payout});

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final textTheme = Theme.of(context).textTheme;
    final (String label, StatusBadgeType type) = switch (payout.status) {
      'PAID' || 'APPROVED' => ('Paid', StatusBadgeType.online),
      'REJECTED' => ('Declined', StatusBadgeType.danger),
      _ => ('In review', StatusBadgeType.warning),
    };
    final subtitle = [
      WalletTransactionTile.formatWhen(payout.createdAt),
      if (payout.upiId != null) payout.upiId!,
    ].where((s) => s.isNotEmpty).join(' · ');

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: VaayuSpacing.sm),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('₹${payout.amount.toStringAsFixed(2)}',
                    style: textTheme.bodyLarge?.copyWith(color: colors.textPrimary, fontWeight: FontWeight.w600)),
                if (subtitle.isNotEmpty)
                  Text(subtitle, style: textTheme.bodySmall?.copyWith(color: colors.textSecondary)),
                if (payout.notes != null && payout.status != 'PENDING')
                  Text(payout.notes!, style: textTheme.bodySmall?.copyWith(color: colors.textTertiary)),
              ],
            ),
          ),
          StatusBadge(label: label, type: type),
        ],
      ),
    );
  }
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
