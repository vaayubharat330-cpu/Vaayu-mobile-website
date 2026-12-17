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
import 'delivered_feedback_card.dart';
import '../../../core/i18n/app_language.dart';
import '../../../core/ui/app_design.dart';

/// The customer's own bookings: in progress, delivered, and cancelled.
class CustomerOrdersScreen extends StatefulWidget {
  final CustomerTripController controller;
  /// Called when the customer taps a booking that is still in progress, to follow it live.
  final void Function(String tripId)? onOpenActiveTrip;
  /// Saves the customer's rating and feedback for a delivered trip. Throws with a readable message when it fails.
  final Future<void> Function(String tripId, int rating, List<String> tags, String comment)? onRate;

  const CustomerOrdersScreen({super.key, required this.controller, this.onOpenActiveTrip, this.onRate});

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

  Future<void> _rate(TripHistoryItem item) async {
    final sent = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (_) => _RateSheet(
        driverName: item.driverName ?? 'your driver',
        onSend: (rating, tags, comment) => widget.onRate!(item.tripId, rating, tags, comment),
      ),
    );
    if (sent == true && mounted) _load();
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final textTheme = Theme.of(context).textTheme;
    final fresh = AppDesign.fresh.value;

    return Scaffold(
      backgroundColor: colors.background,
      appBar: AppBar(title: Text(tr('My orders'))),
      body: Column(
        children: [
          if (fresh)
            // New look: three pill tabs, the chosen one in navy.
            Padding(
              padding: const EdgeInsets.fromLTRB(VaayuSpacing.md, 14, VaayuSpacing.md, 0),
              child: Container(
                padding: const EdgeInsets.all(4),
                decoration: BoxDecoration(color: context.vc.surface, borderRadius: BorderRadius.circular(999)),
                child: Row(children: [
                  for (final t in _tabs)
                    Expanded(
                      child: GestureDetector(
                        key: ValueKey('orders_tab_${t.$1}'),
                        onTap: () {
                          if (_status == t.$1) return;
                          setState(() => _status = t.$1);
                          _load();
                        },
                        child: AnimatedContainer(
                          duration: const Duration(milliseconds: 200),
                          padding: const EdgeInsets.symmetric(vertical: 10),
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            color: _status == t.$1 ? colors.primary : Colors.transparent,
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: FittedBox(
                            fit: BoxFit.scaleDown,
                            child: Text(tr(t.$2), maxLines: 1, style: TextStyle(
                              fontWeight: FontWeight.w700,
                              color: _status == t.$1 ? colors.onPrimary : colors.textSecondary,
                            )),
                          ),
                        ),
                      ),
                    ),
                ]),
              ),
            )
          else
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
                            child: Column(children: [
                              if (fresh) ...[
                                Container(
                                  width: 72, height: 72,
                                  decoration: BoxDecoration(color: context.vc.surface, borderRadius: BorderRadius.circular(24)),
                                  child: Icon(Icons.inventory_2_outlined, size: 34, color: colors.textSecondary),
                                ),
                                const SizedBox(height: 14),
                              ],
                              Text(
                              _status == 'ACTIVE' ? 'No bookings in progress.' : 'Nothing here yet.',
                              textAlign: TextAlign.center,
                              style: textTheme.bodyLarge?.copyWith(color: colors.textSecondary),
                            ),
                            ]),
                          )
                        else
                          ..._items.map((item) => Padding(
                                padding: const EdgeInsets.only(bottom: VaayuSpacing.sm),
                                child: _OrderCard(
                                  item: item,
                                  onTap: item.isActive && widget.onOpenActiveTrip != null
                                      ? () => widget.onOpenActiveTrip!(item.tripId)
                                      : null,
                                  onRate: widget.onRate == null || !item.canRate ? null : () => _rate(item),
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
  final VoidCallback? onRate;

  const _OrderCard({required this.item, this.onTap, this.onRate});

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

    if (AppDesign.fresh.value) {
      return Material(
        color: context.vc.surface,
        borderRadius: BorderRadius.circular(20),
        child: InkWell(
          borderRadius: BorderRadius.circular(20),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Container(
                  width: 42, height: 42,
                  decoration: BoxDecoration(color: context.vc.background, borderRadius: BorderRadius.circular(12)),
                  child: Icon(Icons.local_shipping_outlined, color: colors.primary),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(item.vehicleName ?? tr('Delivery'), style: textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
                    Text(meta, maxLines: 1, overflow: TextOverflow.ellipsis, style: textTheme.bodySmall),
                  ]),
                ),
                if (item.totalFare != null)
                  Text('₹${item.totalFare!.toStringAsFixed(0)}',
                      style: TextStyle(fontFamily: 'Montserrat', fontVariations: const [FontVariation('wght', 800.0)],  fontSize: 18, fontWeight: FontWeight.w800, color: colors.textPrimary)),
              ]),
              const SizedBox(height: 14),
              // Pickup to drop, joined by a line.
              IntrinsicHeight(
                child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  SizedBox(
                    width: 16,
                    child: Column(children: [
                      const SizedBox(height: 4),
                      Container(width: 10, height: 10, decoration: BoxDecoration(color: colors.primary, shape: BoxShape.circle)),
                      Expanded(child: Container(width: 2, color: colors.divider)),
                      Container(width: 10, height: 10, decoration: BoxDecoration(color: colors.cta, borderRadius: BorderRadius.circular(2))),
                      const SizedBox(height: 4),
                    ]),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                      Text(item.pickupAddress ?? 'Pickup', maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: colors.textPrimary, fontWeight: FontWeight.w600)),
                      const SizedBox(height: 10),
                      Text(item.dropAddress ?? 'Drop', maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: colors.textPrimary, fontWeight: FontWeight.w600)),
                    ]),
                  ),
                ]),
              ),
              const SizedBox(height: 12),
              Row(children: [
                StatusBadge(label: label, type: type),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    [
                      if (item.receiverName != null) 'To ${item.receiverName}',
                      if (item.driverName != null) 'Driver ${item.driverName}',
                    ].join(' · '),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: textTheme.bodySmall,
                  ),
                ),
              ]),
              if (item.myRating != null) ...[
                const SizedBox(height: 8),
                Text('You rated ${'★' * item.myRating!}${'☆' * (5 - item.myRating!)}', key: ValueKey('rated_${item.tripId}'), style: textTheme.bodySmall?.copyWith(color: colors.secondary)),
              ],
              if (item.tipAmount != null) ...[
                const SizedBox(height: 4),
                Text('You tipped ₹${item.tipAmount!.toStringAsFixed(0)}', key: ValueKey('tipped_${item.tripId}'), style: textTheme.bodySmall?.copyWith(color: colors.success)),
              ],
              if (onRate != null) ...[
                const SizedBox(height: 12),
                VaayuButton(key: ValueKey('rate_${item.tripId}'), label: tr('Rate and feedback'), leadingIcon: Icons.star_outline, variant: VaayuButtonVariant.outlined, onPressed: onRate),
              ],
              if (onTap != null) ...[
                const SizedBox(height: 12),
                Row(children: [
                  Icon(Icons.near_me_rounded, size: 16, color: colors.secondary),
                  const SizedBox(width: 6),
                  Text(tr('Tap to track live'), style: TextStyle(color: colors.secondary, fontWeight: FontWeight.w700, fontSize: 13)),
                ]),
              ],
              const SizedBox(height: 8),
              Text(item.tripId, style: textTheme.bodySmall?.copyWith(fontSize: 11), overflow: TextOverflow.ellipsis),
            ]),
          ),
        ),
      );
    }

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
          if (onRate != null) ...[
            const SizedBox(height: VaayuSpacing.sm),
            VaayuButton(key: ValueKey('rate_${item.tripId}'), label: tr('Rate and feedback'), leadingIcon: Icons.star_outline, variant: VaayuButtonVariant.outlined, onPressed: onRate),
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
/// Stars, quick tags and an optional comment for the driver of a delivered trip.
class _RateSheet extends StatefulWidget {
  final String driverName;
  final Future<void> Function(int rating, List<String> tags, String comment) onSend;

  const _RateSheet({required this.driverName, required this.onSend});

  @override
  State<_RateSheet> createState() => _RateSheetState();
}

class _RateSheetState extends State<_RateSheet> {
  int _rating = 0;
  final Set<String> _tags = {};
  final TextEditingController _comment = TextEditingController();
  bool _sending = false;
  String? _error;

  @override
  void dispose() {
    _comment.dispose();
    super.dispose();
  }

  void _setRating(int stars) => setState(() {
        if ((stars >= 4) != (_rating >= 4)) _tags.clear();
        _rating = stars;
      });

  Future<void> _send() async {
    setState(() {
      _sending = true;
      _error = null;
    });
    try {
      await widget.onSend(_rating, _tags.toList(), _comment.text);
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
    final tags = _rating == 0 ? const <String>[] : (_rating >= 4 ? DeliveredFeedbackCard.positiveTags : DeliveredFeedbackCard.negativeTags);
    return Padding(
      padding: EdgeInsets.fromLTRB(VaayuSpacing.md, VaayuSpacing.md, VaayuSpacing.md, VaayuSpacing.md + MediaQuery.of(context).viewInsets.bottom),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Rate ${widget.driverName}', style: textTheme.titleLarge),
            const SizedBox(height: VaayuSpacing.sm),
            Row(
              children: [
                for (var i = 1; i <= 5; i++)
                  IconButton(
                    key: ValueKey('rate_star_$i'),
                    tooltip: '$i star${i == 1 ? '' : 's'}',
                    iconSize: 36,
                    onPressed: _sending ? null : () => _setRating(i),
                    icon: Icon(i <= _rating ? Icons.star_rounded : Icons.star_outline_rounded, color: i <= _rating ? colors.cta : colors.textTertiary),
                  ),
              ],
            ),
            if (tags.isNotEmpty) ...[
              const SizedBox(height: VaayuSpacing.xs),
              Text(_rating >= 4 ? tr('What went well?') : tr('What went wrong?'), style: textTheme.bodyMedium?.copyWith(color: colors.textSecondary)),
              const SizedBox(height: VaayuSpacing.xs),
              Wrap(
                spacing: VaayuSpacing.sm,
                runSpacing: VaayuSpacing.xs,
                children: [
                  for (final t in tags)
                    FilterChip(
                      key: ValueKey('rate_tag_$t'),
                      label: Text(tr(t)),
                      selected: _tags.contains(t),
                      onSelected: _sending ? null : (on) => setState(() => on ? _tags.add(t) : _tags.remove(t)),
                    ),
                ],
              ),
            ],
            const SizedBox(height: VaayuSpacing.md),
            TextField(
              key: const ValueKey('rate_comment'),
              controller: _comment,
              maxLength: 300,
              maxLines: 3,
              minLines: 2,
              decoration: InputDecoration(labelText: tr('Feedback (optional)'), counterText: ''),
            ),
            if (_error != null) ...[
              const SizedBox(height: VaayuSpacing.sm),
              Text(_error!, key: const ValueKey('rate_error'), style: TextStyle(color: colors.danger)),
            ],
            const SizedBox(height: VaayuSpacing.md),
            SizedBox(
              width: double.infinity,
              child: VaayuButton(
                key: const ValueKey('rate_send'),
                label: _sending ? 'Sending…' : 'Submit',
                onPressed: _sending || _rating == 0 ? null : _send,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
