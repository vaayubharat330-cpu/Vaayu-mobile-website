import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import 'package:flutter/services.dart';

import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/wallet/wallet_models.dart';
import '../../../domain/wallet/wallet_service.dart';
import '../../common/widgets/vaayu_button.dart';
import '../../common/widgets/vaayu_card.dart';
import '../common/wallet_transaction_tile.dart';
import '../../../core/i18n/app_language.dart';

/// Customer wallet: balance, add money, and the real ledger history.
///
/// Trip fares are paid from this balance. Until a payment provider is connected,
/// "Add money" adds test money through the server's simulated gateway.
class CustomerWalletScreen extends StatefulWidget {
  final WalletService walletService;

  const CustomerWalletScreen({super.key, required this.walletService});

  @override
  State<CustomerWalletScreen> createState() => _CustomerWalletScreenState();
}

class _CustomerWalletScreenState extends State<CustomerWalletScreen> {
  CustomerWallet? _wallet;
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
      final wallet = await widget.walletService.fetchCustomerWallet();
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

  Future<void> _openTopUp() async {
    final wallet = _wallet;
    if (wallet == null) return;
    final added = await showModalBottomSheet<double>(
      context: context,
      isScrollControlled: true,
      builder: (_) => _TopUpSheet(walletService: widget.walletService, wallet: wallet),
    );
    if (added != null && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('₹${added.toStringAsFixed(0)} added to your wallet')),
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
      appBar: AppBar(title: const Text('Wallet')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : ListView(
                padding: VaayuSpacing.pagePadding,
                children: [
                  if (_error != null && wallet == null)
                    _ErrorCard(message: _error!, onRetry: _load),
                  if (wallet != null) ...[
                    VaayuCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Balance', style: textTheme.bodyMedium?.copyWith(color: colors.textSecondary)),
                          const SizedBox(height: VaayuSpacing.xs),
                          Text('₹${wallet.balance.toStringAsFixed(2)}',
                              key: const Key('customer_wallet_balance'),
                              style: textTheme.headlineMedium
                                  ?.copyWith(color: colors.textPrimary, fontWeight: FontWeight.w800)),
                          if (wallet.isTestMoney) ...[
                            const SizedBox(height: VaayuSpacing.xs),
                            Text('Test money: no real payments are taken yet.',
                                style: textTheme.bodySmall?.copyWith(color: colors.warning)),
                          ],
                          const SizedBox(height: VaayuSpacing.md),
                          VaayuButton(
                            key: const Key('customer_wallet_add_money'),
                            label: tr('Add money'),
                            leadingIcon: Icons.add,
                            onPressed: wallet.topUpAvailable ? _openTopUp : null,
                          ),
                          if (!wallet.topUpAvailable)
                            Padding(
                              padding: const EdgeInsets.only(top: VaayuSpacing.sm),
                              child: Text('Adding money is not available right now.',
                                  style: textTheme.bodySmall?.copyWith(color: colors.textSecondary)),
                            ),
                        ],
                      ),
                    ),
                    const SizedBox(height: VaayuSpacing.lg),
                    Text('History', style: textTheme.titleMedium?.copyWith(color: colors.textPrimary)),
                    const SizedBox(height: VaayuSpacing.sm),
                    if (wallet.transactions.isEmpty)
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: VaayuSpacing.lg),
                        child: Text('No wallet activity yet.',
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

class _TopUpSheet extends StatefulWidget {
  final WalletService walletService;
  final CustomerWallet wallet;

  const _TopUpSheet({required this.walletService, required this.wallet});

  @override
  State<_TopUpSheet> createState() => _TopUpSheetState();
}

class _TopUpSheetState extends State<_TopUpSheet> {
  final _amountController = TextEditingController();
  bool _busy = false;
  String? _error;
  /// One key per amount the user tries to add, so a retry after a lost response
  /// is applied once by the server.
  String? _key;
  String? _keyAmount;

  @override
  void dispose() {
    _amountController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final amount = double.tryParse(_amountController.text.trim());
    final w = widget.wallet;
    if (amount == null || amount < w.topUpMin || amount > w.topUpMax) {
      setState(() => _error =
          'Enter an amount between ₹${w.topUpMin.toStringAsFixed(0)} and ₹${w.topUpMax.toStringAsFixed(0)}.');
      return;
    }
    if (w.balance + amount > w.walletMax) {
      setState(() => _error = 'Your wallet can hold up to ₹${w.walletMax.toStringAsFixed(0)}.');
      return;
    }
    final amountText = amount.toStringAsFixed(2);
    if (_key == null || _keyAmount != amountText) {
      _key = widget.walletService.newIdempotencyKey('topup');
      _keyAmount = amountText;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.walletService.topUp(amount: amount, idempotencyKey: _key!);
      if (!mounted) return;
      Navigator.of(context).pop(amount);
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
          Text('Add money', style: textTheme.titleLarge?.copyWith(color: colors.textPrimary)),
          const SizedBox(height: VaayuSpacing.md),
          TextField(
            key: const Key('customer_wallet_topup_amount'),
            controller: _amountController,
            autofocus: true,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'^\d*\.?\d{0,2}'))],
            decoration: const InputDecoration(prefixText: '₹ ', labelText: 'Amount', border: OutlineInputBorder()),
            onSubmitted: (_) => _busy ? null : _submit(),
          ),
          if (_error != null) ...[
            const SizedBox(height: VaayuSpacing.sm),
            Text(_error!, style: textTheme.bodySmall?.copyWith(color: colors.danger)),
          ],
          if (widget.wallet.isTestMoney) ...[
            const SizedBox(height: VaayuSpacing.sm),
            Text('This adds test money. No card or UPI is charged.',
                style: textTheme.bodySmall?.copyWith(color: colors.textSecondary)),
          ],
          const SizedBox(height: VaayuSpacing.md),
          VaayuButton(
            key: const Key('customer_wallet_topup_submit'),
            label: tr('Add'),
            isLoading: _busy,
            onPressed: _busy ? null : _submit,
          ),
        ],
      ),
    );
  }
}

class _ErrorCard extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;

  const _ErrorCard({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    return VaayuCard(
      child: Column(
        children: [
          Text(message, textAlign: TextAlign.center, style: TextStyle(color: colors.danger)),
          const SizedBox(height: VaayuSpacing.sm),
          VaayuButton(label: tr('Try again'), variant: VaayuButtonVariant.outlined, onPressed: onRetry),
        ],
      ),
    );
  }
}
