import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/customer/customer_models.dart';
import '../../common/widgets/status_badge.dart';
import '../../common/widgets/vaayu_button.dart';
import '../../common/widgets/vaayu_card.dart';
import '../../state/customer_trip_controller.dart';
import '../common/wallet_transaction_tile.dart';
import '../../../core/i18n/app_language.dart';

/// The customer's own bookings: in progress, delivered, and cancelled.
class CustomerOrdersScreen extends StatefulWidget {
  final CustomerTripController controller;
  /// Called when the customer taps a booking that is still in progress, to follow it live.
  final void Function(String tripId)? onOpenActiveTrip;
  /// Sends a tip for a delivered trip from the wallet. Throws with a readable message when it fails.
  final Future<void> Function(String tripId, double amount)? onTip;

  const CustomerOrdersScreen({super.key, required this.controller, this.onOpenActiveTrip, this.onTip});

  @override
  State<CustomerOrdersScreen> createState() => _CustomerOrdersScreenState();
}

class _CustomerOrdersScreenState extends State<CustomerOrdersScreen> {
  static const _tabs = [('ACTIVE', 'In progress'), ('COMPLETED', 'Delivered'), ('CANCELLED', 'Cancelled')];

  String _status = 'ACTIVE';
  bool _loading = true;
  String? _error;
  List<TripHistoryItem> _items = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final status = _status;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final items = await widget.controller.loadTripHistory(status: status);
      if (!mounted || status != _status) return;
      setState(() {
        _items = items;
        _loading = false;
      });
    } catch (e) {
      if (!mounted || status != _status) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _tip(TripHistoryItem item) async {
    final sent = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (_) => _TipSheet(driverName: item.driverName ?? 'your driver', onSend: (amount) => widget.onTip!(item.tripId, amount)),
    );
    if (sent == true && mounted) _load();
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final textTheme = Theme.of(context).textTheme;

    return Scaffold(
      backgroundColor: colors.background,
      appBar: AppBar(title: Text(tr('My orders'))),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(VaayuSpacing.md, VaayuSpacing.sm, VaayuSpacing.md, 0),
            child: SegmentedButton<String>(
              showSelectedIcon: false,
              segments: [for (final t in _tabs) ButtonSegment(value: t.$1, label: FittedBox(fit: BoxFit.scaleDown, child: Text(t.$2, maxLines: 1, softWrap: false)))],
              selected: {_status},
              onSelectionChanged: (s) {
                setState(() => _status = s.first);
                _load();
              },
            ),
          ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: _load,
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : ListView(
                      padding: VaayuSpacing.pagePadding,
                      children: [
                        if (_error != null)
                          VaayuCard(
                            child: Column(children: [
                              Text(_error!, textAlign: TextAlign.center, style: TextStyle(color: colors.danger)),
                              const SizedBox(height: VaayuSpacing.sm),
                              VaayuButton(label: tr('Try again'), variant: VaayuButtonVariant.outlined, onPressed: _load),
                            ]),
                          )
                        else if (_items.isEmpty)
                          Padding(
                            padding: const EdgeInsets.only(top: VaayuSpacing.xxl),
                            child: Text(
                              _status == 'ACTIVE' ? 'No bookings in progress.' : 'Nothing here yet.',
                              textAlign: TextAlign.center,
                              style: textTheme.bodyLarge?.copyWith(color: colors.textSecondary),
                            ),
                          )
                        else
                          ..._items.map((item) => Padding(
                                padding: const EdgeInsets.only(bottom: VaayuSpacing.sm),
                                child: _OrderCard(
                                  item: item,
                                  onTap: item.isActive && widget.onOpenActiveTrip != null
                                      ? () => widget.onOpenActiveTrip!(item.tripId)
                                      : null,
                                  onTip: widget.onTip == null || !item.canTip ? null : () => _tip(item),
                                ),
                              )),
                      ],
                    ),
            ),
          ),
        ],
      ),
    );
  }
}

class _OrderCard extends StatelessWidget {
  final TripHistoryItem item;
  final VoidCallback? onTap;
  final VoidCallback? onTip;

  const _OrderCard({required this.item, this.onTap, this.onTip});

  static (String, StatusBadgeType) statusLabel(String status) => switch (status.toUpperCase()) {
        'CREATED' || 'SEARCHING_DRIVER' => ('Finding driver', StatusBadgeType.connecting),
        'DRIVER_ASSIGNED' || 'DRIVER_ACCEPTED' || 'DRIVER_ARRIVING' => ('Driver on the way', StatusBadgeType.syncing),
        'DRIVER_AT_PICKUP' => ('Driver at pickup', StatusBadgeType.syncing),
        'PICKUP_CONFIRMED' || 'IN_TRANSIT' => ('On the way', StatusBadgeType.online),
        'DRIVER_AT_DROPOFF' => ('At drop-off', StatusBadgeType.online),
        'DELIVERED' || 'COMPLETED' => ('Delivered', StatusBadgeType.online),
        'CANCELLED' => ('Cancelled', StatusBadgeType.neutral),
        'RETURNING_TO_SENDER' => ('Returning to you', StatusBadgeType.warning),
        'FAILED' => ('Not delivered', StatusBadgeType.danger),
        _ => (status, StatusBadgeType.neutral),
      };

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final textTheme = Theme.of(context).textTheme;
    final (label, type) = statusLabel(item.status);
    final meta = [
      WalletTransactionTile.formatWhen(item.createdAt),
      if (item.vehicleName != null) item.vehicleName!,
      if (item.distanceKm != null) '${item.distanceKm!.toStringAsFixed(1)} km',
    ].where((s) => s.isNotEmpty).join(' · ');

    return VaayuCard(
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(item.tripId,
                    style: textTheme.bodySmall?.copyWith(color: colors.textSecondary),
                    overflow: TextOverflow.ellipsis),
              ),
              StatusBadge(label: label, type: type),
            ],
          ),
          const SizedBox(height: VaayuSpacing.sm),
          _AddressLine(icon: Icons.trip_origin, color: colors.success, text: item.pickupAddress ?? 'Pickup'),
          const SizedBox(height: VaayuSpacing.xs),
          _AddressLine(icon: Icons.location_on, color: colors.primary, text: item.dropAddress ?? 'Drop'),
          const SizedBox(height: VaayuSpacing.sm),
          Row(
            children: [
              Expanded(
                child: Text(meta, style: textTheme.bodySmall?.copyWith(color: colors.textSecondary)),
              ),
              if (item.totalFare != null)
                Text('₹${item.totalFare!.toStringAsFixed(0)}',
                    style: textTheme.titleMedium?.copyWith(color: colors.textPrimary, fontWeight: FontWeight.w700)),
            ],
          ),
          if (item.receiverName != null || item.driverName != null) ...[
            const SizedBox(height: VaayuSpacing.xs),
            Text(
              [
                if (item.receiverName != null) 'To ${item.receiverName}',
                if (item.driverName != null) 'Driver ${item.driverName}',
              ].join(' · '),
              style: textTheme.bodySmall?.copyWith(color: colors.textTertiary),
            ),
          ],
          if (item.myRating != null) ...[
            const SizedBox(height: VaayuSpacing.xs),
            Text('You rated ${'★' * item.myRating!}${'☆' * (5 - item.myRating!)}', key: ValueKey('rated_${item.tripId}'), style: textTheme.bodySmall?.copyWith(color: colors.textSecondary)),
          ],
          if (item.tipAmount != null) ...[
            const SizedBox(height: VaayuSpacing.xs),
            Text('You tipped ₹${item.tipAmount!.toStringAsFixed(0)}', key: ValueKey('tipped_${item.tripId}'), style: textTheme.bodySmall?.copyWith(color: colors.success)),
          ],
          if (onTip != null) ...[
            const SizedBox(height: VaayuSpacing.sm),
            VaayuButton(key: ValueKey('tip_${item.tripId}'), label: tr('Tip your driver'), variant: VaayuButtonVariant.outlined, onPressed: onTip),
          ],
          if (onTap != null) ...[
            const SizedBox(height: VaayuSpacing.sm),
            Text(tr('Tap to track live'), style: textTheme.bodySmall?.copyWith(color: colors.primary)),
          ],
        ],
      ),
    );
  }
}

class _AddressLine extends StatelessWidget {
  final IconData icon;
  final Color color;
  final String text;

  const _AddressLine({required this.icon, required this.color, required this.text});

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, size: 16, color: color),
        const SizedBox(width: VaayuSpacing.sm),
        Expanded(
          child: Text(text,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(color: colors.textPrimary)),
        ),
      ],
    );
  }
}

/// Pick a tip amount and send it from the wallet. The whole tip goes to the driver.
class _TipSheet extends StatefulWidget {
  final String driverName;
  final Future<void> Function(double amount) onSend;

  const _TipSheet({required this.driverName, required this.onSend});

  @override
  State<_TipSheet> createState() => _TipSheetState();
}

class _TipSheetState extends State<_TipSheet> {
  static const _amounts = [10, 20, 50, 100];
  int _amount = 20;
  bool _sending = false;
  String? _error;

  Future<void> _send() async {
    setState(() {
      _sending = true;
      _error = null;
    });
    try {
      await widget.onSend(_amount.toDouble());
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _sending = false;
        _error = e is Exception ? e.toString().replaceFirst('Exception: ', '') : e.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final textTheme = Theme.of(context).textTheme;
    return Padding(
      padding: EdgeInsets.fromLTRB(VaayuSpacing.md, VaayuSpacing.md, VaayuSpacing.md, VaayuSpacing.md + MediaQuery.of(context).viewInsets.bottom),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Tip ${widget.driverName}', style: textTheme.titleLarge),
          const SizedBox(height: VaayuSpacing.xs),
          Text(tr('Paid from your wallet. The driver gets all of it, with no commission taken.'), style: textTheme.bodyMedium?.copyWith(color: colors.textSecondary)),
          const SizedBox(height: VaayuSpacing.md),
          Wrap(
            spacing: VaayuSpacing.sm,
            children: [
              for (final a in _amounts)
                ChoiceChip(
                  key: ValueKey('tip_amt_$a'),
                  label: Text('₹$a'),
                  selected: _amount == a,
                  onSelected: _sending ? null : (_) => setState(() => _amount = a),
                ),
            ],
          ),
          if (_error != null) ...[
            const SizedBox(height: VaayuSpacing.sm),
            Text(_error!, key: const ValueKey('tip_error'), style: TextStyle(color: colors.danger)),
          ],
          const SizedBox(height: VaayuSpacing.md),
          SizedBox(
            width: double.infinity,
            child: VaayuButton(key: const ValueKey('tip_send'), label: _sending ? 'Sending…' : 'Send ₹$_amount tip', onPressed: _sending ? null : _send),
          ),
        ],
      ),
    );
  }
}
