import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../core/theme/vaayu_colors.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../core/network/api_client.dart';
import '../../../domain/driver/driver_feedback_service.dart';
import '../../../domain/driver/driver_trips_models.dart';
import '../../../domain/wallet/wallet_service.dart';
import '../../../core/i18n/app_language.dart';

/// "My trips": what the driver earned today and over 7 or 30 days, and every recent trip with its route,
/// fare and how it was paid. Numbers come from the server's ledger, never from the phone.
class DriverTripsScreen extends StatefulWidget {
  final WalletService walletService;
  final ApiClient? apiClient;
  final String? driverId;
  const DriverTripsScreen({super.key, required this.walletService, this.apiClient, this.driverId});
  @override State<DriverTripsScreen> createState() => _DriverTripsScreenState();
}

class _DriverTripsScreenState extends State<DriverTripsScreen> {
  DriverEarningsSummary? _summary;
  bool _loading = true;
  String? _error;
  int _days = 7;
  final Set<String> _ratedNow = {};

  @override
  void initState() { super.initState(); _load(); }

  Future<void> _load() async {
    setState(() { _loading = _summary == null; _error = null; });
    try {
      final summary = await widget.walletService.fetchEarningsSummary(days: _days);
      if (!mounted) return;
      setState(() { _summary = summary; _loading = false; });
    } catch (e) {
      if (!mounted) return;
      setState(() { _error = 'Could not load your trips. Pull down to try again.'; _loading = false; });
    }
  }

  static const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  String _when(DateTime? d) {
    if (d == null) return '';
    final h = d.hour % 12 == 0 ? 12 : d.hour % 12;
    final m = d.minute.toString().padLeft(2, '0');
    return '${d.day} ${_months[d.month - 1]}, $h:$m ${d.hour >= 12 ? 'pm' : 'am'}';
  }

  String _money(double v) => '₹${v.toStringAsFixed(0)}';

  void _showTrip(DriverTripRow trip, VaayuColors colors) {
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (_) => SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(20, 4, 20, 20),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Trip ${trip.shortId}', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: colors.textPrimary)),
            const SizedBox(height: 4),
            Text(_when(trip.completedAt), style: TextStyle(color: colors.textSecondary)),
            const SizedBox(height: 14),
            _line(colors, Icons.trip_origin, 'Pickup', trip.pickupAddress ?? 'Not recorded'),
            _line(colors, Icons.place, 'Drop', trip.dropAddress ?? 'Not recorded'),
            const Divider(height: 24),
            _kv(colors, 'Trip fare', _money(trip.fare)),
            _kv(colors, 'Paid by', trip.isCash ? 'Cash from the customer' : 'Vaayu wallet'),
            _kv(colors, trip.isCash ? 'Cash you collected' : 'Credited to you', trip.isCash ? _money(trip.cashCollected) : (trip.earned == null ? 'Crediting soon' : _money(trip.earned!))),
            if (trip.isCash && trip.earned != null) _kv(colors, 'Your share of the fare', _money(trip.earned!)),
            if (trip.isCash && trip.earned != null) _kv(colors, 'Service fee you owe Vaayu', _money((trip.cashCollected - trip.earned!).clamp(0, double.infinity).toDouble())),
            if (trip.deduction != null) _kv(colors, 'Vaayu commission and GST', '− ${_money(trip.deduction!)}'),
            if (trip.tip > 0) _kv(colors, 'Tip from the customer', _money(trip.tip)),
            if (trip.customerRating != null) _kv(colors, 'Customer rated you', '${'★' * trip.customerRating!}${'☆' * (5 - trip.customerRating!)}'),
            if (!trip.isCash) Padding(padding: const EdgeInsets.only(top: 8), child: Text(tr('Wallet trips are credited after Vaayu commission and GST.'), style: TextStyle(color: colors.textSecondary, fontSize: 12))),
            const Divider(height: 24),
            if (trip.rated || _ratedNow.contains(trip.tripId))
              Text(tr('You rated this customer.'), key: const ValueKey('trip_rated'), style: TextStyle(color: colors.textSecondary))
            else if (widget.apiClient != null)
              RateCustomerForm(
                key: const ValueKey('trip_rate_form'),
                colors: colors,
                onSubmit: (rating, tags, notes) async {
                  await DriverFeedbackService(apiClient: widget.apiClient!).rateCustomer(tripId: trip.tripId, driverId: widget.driverId, rating: rating, selectedTags: tags, notes: notes);
                  if (mounted) setState(() => _ratedNow.add(trip.tripId));
                },
              ),
          ]),
        ),
      ),
    );
  }

  Widget _line(VaayuColors c, IconData icon, String label, String value) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(icon, size: 18, color: c.primary),
          const SizedBox(width: 10),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(label, style: TextStyle(color: c.textSecondary, fontSize: 12)),
            Text(value, style: TextStyle(color: c.textPrimary)),
          ])),
        ]),
      );

  Widget _kv(VaayuColors c, String k, String v) => Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
          Text(k, style: TextStyle(color: c.textSecondary)),
          Text(v, style: TextStyle(color: c.textPrimary, fontWeight: FontWeight.w700)),
        ]),
      );

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final s = _summary;
    return Scaffold(
      appBar: AppBar(title: Text(tr('My trips'))),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null && s == null
              ? Center(child: Padding(padding: const EdgeInsets.all(24), child: Column(mainAxisSize: MainAxisSize.min, children: [
                  Text(_error!, textAlign: TextAlign.center, style: TextStyle(color: colors.textSecondary)),
                  const SizedBox(height: 12),
                  FilledButton(key: const ValueKey('trips_retry'), onPressed: _load, child: Text(tr('Try again'))),
                ])))
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(padding: const EdgeInsets.all(VaayuSpacing.md), children: [
                    if (s != null) ...[
                      Row(children: [
                        Expanded(child: _stat(colors, 'Earned today', _money(s.todayTotal), '${s.todayTrips} ${s.todayTrips == 1 ? 'trip' : 'trips'}', key: const ValueKey('trips_today'))),
                        const SizedBox(width: VaayuSpacing.sm),
                        Expanded(child: _stat(colors, 'Earned, last ${s.days} days', _money(s.periodTotal), '${s.periodTrips} ${s.periodTrips == 1 ? 'trip' : 'trips'}', key: const ValueKey('trips_period'))),
                      ]),
                      if (s.deductionTrips > 0) ...[
                        const SizedBox(height: VaayuSpacing.sm),
                        Text(
                          'Commission and GST kept from ${s.deductionTrips} wallet ${s.deductionTrips == 1 ? 'trip' : 'trips'}: ${_money(s.periodDeductions)}',
                          key: const ValueKey('trips_deductions'),
                          style: TextStyle(color: colors.textSecondary, fontSize: 12),
                        ),
                      ],
                      if (s.periodTips > 0) ...[
                        const SizedBox(height: VaayuSpacing.xs),
                        Text(
                          'Tips from customers, all yours: ${_money(s.periodTips)}',
                          key: const ValueKey('trips_tips'),
                          style: TextStyle(color: colors.textSecondary, fontSize: 12),
                        ),
                      ],
                      const SizedBox(height: VaayuSpacing.sm),
                      SegmentedButton<int>(
                        key: const ValueKey('trips_range'),
                        segments: [ButtonSegment(value: 7, label: Text(tr('7 days'))), ButtonSegment(value: 30, label: Text(tr('30 days')))],
                        selected: {_days},
                        onSelectionChanged: (v) { setState(() => _days = v.first); _load(); },
                      ),
                      const SizedBox(height: VaayuSpacing.sm),
                      Text('Wallet ${_money(s.periodWallet)} · Cash ${_money(s.periodCash)}', style: TextStyle(color: colors.textSecondary)),
                      const SizedBox(height: VaayuSpacing.md),
                      if (s.trips.isEmpty)
                        Padding(padding: const EdgeInsets.symmetric(vertical: 32), child: Text('No completed trips in the last ${s.days} days yet.', key: const ValueKey('trips_empty'), textAlign: TextAlign.center, style: TextStyle(color: colors.textSecondary)))
                      else ...s.trips.map((t) => Padding(
                            padding: const EdgeInsets.only(bottom: VaayuSpacing.sm),
                            child: Card(
                              color: colors.surface,
                              child: ListTile(
                                key: ValueKey('trip_${t.tripId}'),
                                onTap: () => _showTrip(t, colors),
                                title: Text('${t.pickupAddress ?? 'Pickup'}  →  ${t.dropAddress ?? 'Drop'}', maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(color: colors.textPrimary, fontWeight: FontWeight.w600)),
                                subtitle: Text('${_when(t.completedAt)} · ${t.moneyLabel}', style: TextStyle(color: colors.textSecondary)),
                                trailing: Text(_money(t.fare), style: TextStyle(color: colors.textPrimary, fontWeight: FontWeight.w800)),
                              ),
                            ),
                          )),
                      if (s.note.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(s.note, style: TextStyle(color: colors.textSecondary, fontSize: 12))),
                    ],
                  ]),
                ),
    );
  }

  Widget _stat(VaayuColors c, String label, String value, String sub, {Key? key}) => Card(
        key: key,
        color: c.surface,
        child: Padding(padding: const EdgeInsets.all(VaayuSpacing.md), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: TextStyle(color: c.textSecondary, fontSize: 12)),
          const SizedBox(height: 4),
          Text(value, style: TextStyle(color: c.textPrimary, fontSize: 22, fontWeight: FontWeight.w800)),
          Text(sub, style: TextStyle(color: c.textSecondary, fontSize: 12)),
        ])),
      );
}

/// Five stars, a few quick tags and an optional note. Sends once; shows the server's error otherwise.
/// Stars, tags and a send button for rating the customer. Used on the trip sheet and on the trip-complete card.
class RateCustomerForm extends StatefulWidget {
  final VaayuColors colors;
  final Future<void> Function(int rating, List<String> tags, String notes) onSubmit;

  /// The trip sheet closes itself after sending; the trip-complete card stays open.
  final bool popAfter;
  const RateCustomerForm({super.key, required this.colors, required this.onSubmit, this.popAfter = true});
  @override State<RateCustomerForm> createState() => _RateCustomerFormState();
}

class _RateCustomerFormState extends State<RateCustomerForm> {
  int _rating = 0;
  final Set<String> _tags = {};
  final _notes = TextEditingController();
  bool _sending = false;
  String? _error;

  @override
  void dispose() { _notes.dispose(); super.dispose(); }

  Future<void> _send() async {
    setState(() { _sending = true; _error = null; });
    try {
      await widget.onSubmit(_rating, _tags.toList(), _notes.text.trim());
      if (mounted && widget.popAfter) Navigator.of(context).maybePop();
    } catch (e) {
      if (mounted) setState(() { _sending = false; _error = 'Could not save your rating. Check your connection and try again.'; });
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.colors;
    return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(tr('Rate this customer'), style: TextStyle(color: c.textPrimary, fontWeight: FontWeight.w700)),
      const SizedBox(height: 6),
      Row(children: [
        for (var i = 1; i <= 5; i++)
          IconButton(
            key: ValueKey('rate_star_$i'),
            visualDensity: VisualDensity.compact,
            onPressed: _sending ? null : () => setState(() => _rating = i),
            icon: Icon(i <= _rating ? Icons.star : Icons.star_border, color: i <= _rating ? c.warning : c.textSecondary),
          ),
      ]),
      Wrap(spacing: 6, runSpacing: 0, children: [
        for (final tag in DriverFeedbackService.tags)
          FilterChip(
            key: ValueKey('rate_tag_$tag'),
            label: Text(tag),
            selected: _tags.contains(tag),
            onSelected: _sending ? null : (on) => setState(() => on ? _tags.add(tag) : _tags.remove(tag)),
          ),
      ]),
      if (_error != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text(_error!, style: TextStyle(color: c.danger))),
      const SizedBox(height: 8),
      SizedBox(
        width: double.infinity,
        child: FilledButton(key: const ValueKey('rate_send'), onPressed: _rating == 0 || _sending ? null : _send, child: Text(_sending ? 'Sending...' : 'Send rating')),
      ),
    ]);
  }
}
