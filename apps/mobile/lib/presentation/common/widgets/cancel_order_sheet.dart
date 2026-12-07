import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

/// One reason the person can pick when cancelling. [code] matches the server's reason codes.
class CancelReason {
  final String code;
  final String label;
  final String? note;
  const CancelReason(this.code, this.label, {this.note});
}

/// What cancelling would cost, as the server quotes it.
class CancelQuote {
  final bool allowed;
  final bool free;
  final int feeRupees;
  final String why;
  const CancelQuote({required this.allowed, required this.free, required this.feeRupees, required this.why});

  factory CancelQuote.fromJson(Map<String, dynamic> json) => CancelQuote(
        allowed: json['allowed'] != false,
        free: json['free'] == true,
        feeRupees: (json['feeRupees'] is num) ? (json['feeRupees'] as num).round() : 0,
        why: (json['why'] ?? '').toString(),
      );
}

const customerCancelReasons = <CancelReason>[
  CancelReason('CHANGE_OF_PLANS', 'My plans changed'),
  CancelReason('BOOKED_BY_MISTAKE', 'Booked by mistake'),
  CancelReason('FOUND_OTHER_VEHICLE', 'Found another vehicle'),
  CancelReason('DRIVER_LATE', 'Driver is taking too long'),
  CancelReason('DRIVER_ASKED_TO_CANCEL', 'Driver asked me to cancel', note: 'Free. We will check this with the driver.'),
  CancelReason('DRIVER_NOT_RESPONDING', 'Driver is not responding', note: 'Free. We will check this with the driver.'),
  CancelReason('DRIVER_ASKED_MORE_MONEY', 'Driver asked for more money', note: 'Free. We will check this with the driver.'),
  CancelReason('OTHER', 'Other reason'),
];

const driverCancelReasons = <CancelReason>[
  CancelReason('VEHICLE_BREAKDOWN', 'Vehicle broke down', note: 'No penalty. The order goes to another driver.'),
  CancelReason('ACCIDENT_OR_EMERGENCY', 'Accident or emergency', note: 'No penalty. The order goes to another driver.'),
  CancelReason('UNSAFE_LOCATION', 'Pickup location feels unsafe', note: 'No penalty. The order goes to another driver.'),
  CancelReason('SENDER_NOT_AVAILABLE', 'Sender not available', note: 'Only after the full free waiting time at pickup. The customer pays the cancellation fee.'),
  CancelReason('PROHIBITED_OR_OVERSIZED_GOODS', 'Goods are prohibited or too big', note: 'The customer pays the cancellation fee.'),
  CancelReason('OTHER', 'Other reason', note: 'A cancellation penalty is deducted from your earnings.'),
];

/// Bottom sheet: pick a reason, see what it costs, confirm.
/// [loadQuote] is optional (customers get a fee preview from the server; drivers see the note).
/// [onConfirm] returns null on success or an error message to show.
class CancelOrderSheet extends StatefulWidget {
  final String title;
  final List<CancelReason> reasons;
  final Future<CancelQuote?> Function(String reasonCode)? loadQuote;
  final Future<String?> Function(CancelReason reason) onConfirm;

  const CancelOrderSheet({super.key, required this.title, required this.reasons, required this.onConfirm, this.loadQuote});

  static Future<bool?> show(
    BuildContext context, {
    required String title,
    required List<CancelReason> reasons,
    required Future<String?> Function(CancelReason reason) onConfirm,
    Future<CancelQuote?> Function(String reasonCode)? loadQuote,
  }) {
    return showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => CancelOrderSheet(title: title, reasons: reasons, onConfirm: onConfirm, loadQuote: loadQuote),
    );
  }

  @override
  State<CancelOrderSheet> createState() => _CancelOrderSheetState();
}

class _CancelOrderSheetState extends State<CancelOrderSheet> {
  CancelReason? _picked;
  CancelQuote? _quote;
  bool _loadingQuote = false;
  bool _submitting = false;
  String? _error;

  Future<void> _pick(CancelReason reason) async {
    setState(() { _picked = reason; _quote = null; _error = null; });
    final load = widget.loadQuote;
    if (load == null) return;
    setState(() => _loadingQuote = true);
    try {
      final quote = await load(reason.code);
      if (mounted && _picked == reason) setState(() => _quote = quote);
    } catch (_) {
      if (mounted) setState(() => _error = 'Could not check the cancellation fee. Try again.');
    } finally {
      if (mounted) setState(() => _loadingQuote = false);
    }
  }

  Future<void> _confirm() async {
    final reason = _picked;
    if (reason == null) return;
    setState(() { _submitting = true; _error = null; });
    final error = await widget.onConfirm(reason);
    if (!mounted) return;
    if (error == null) {
      Navigator.of(context).pop(true);
    } else {
      setState(() { _submitting = false; _error = error; });
    }
  }

  String? get _feeLine {
    final q = _quote;
    if (q == null) return _picked?.note;
    if (!q.allowed) return q.why.isEmpty ? 'This order can no longer be cancelled from the app.' : q.why;
    if (q.free || q.feeRupees == 0) return 'Free to cancel. ${q.why}'.trim();
    return 'Cancellation fee ₹${q.feeRupees}. It will be added to your next booking. ${q.why}'.trim();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final blocked = _quote != null && !_quote!.allowed;
    final paid = _quote != null && _quote!.allowed && !_quote!.free && _quote!.feeRupees > 0;
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.fromLTRB(20, 0, 20, 16 + MediaQuery.of(context).viewInsets.bottom),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(widget.title, style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700)),
              const SizedBox(height: 4),
              Text('Why are you cancelling?', style: theme.textTheme.bodyMedium),
              const SizedBox(height: 8),
              for (final r in widget.reasons)
                ListTile(
                  key: Key('cancel_reason_${r.code}'),
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  leading: Icon(
                    _picked?.code == r.code ? Icons.radio_button_checked : Icons.radio_button_unchecked,
                    color: _picked?.code == r.code ? theme.colorScheme.primary : null,
                  ),
                  title: Text(r.label),
                  onTap: _submitting ? null : () => _pick(r),
                ),
              const SizedBox(height: 8),
              if (_loadingQuote) const LinearProgressIndicator(),
              if (!_loadingQuote && _feeLine != null)
                Container(
                  key: const Key('cancel_fee_line'),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: (paid || blocked ? Colors.orange : Colors.green).withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Text(_feeLine!, style: theme.textTheme.bodyMedium),
                ),
              if (_error != null) ...[
                const SizedBox(height: 8),
                Text(_error!, key: const Key('cancel_error'), style: TextStyle(color: theme.colorScheme.error)),
              ],
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      key: const Key('cancel_keep_order'),
                      onPressed: _submitting ? null : () => Navigator.of(context).pop(false),
                      child: const Text('Keep order'),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: FilledButton(
                      key: const Key('cancel_confirm'),
                      style: FilledButton.styleFrom(backgroundColor: theme.colorScheme.error),
                      onPressed: (_picked == null || _loadingQuote || _submitting || blocked) ? null : _confirm,
                      child: _submitting
                          ? const SizedBox(height: 18, width: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                          : Text(paid ? 'Cancel and pay ₹${_quote!.feeRupees}' : 'Cancel order'),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
