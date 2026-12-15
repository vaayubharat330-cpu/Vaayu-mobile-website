import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../domain/business/business_service.dart';

String rupees(num v) => '₹${v.round().toString().replaceAllMapped(RegExp(r'(\d)(?=(\d\d)+\d$)'), (m) => '${m[1]},')}';

/// Business at a glance: review status, wallet, this month's orders and spend, and delivery performance.
class BusinessOverviewScreen extends StatefulWidget {
  final BusinessService service;
  final BusinessProfile profile;
  /// Changes each time the tab is opened, so the numbers reload without a spinner.
  final int refreshTick;
  const BusinessOverviewScreen({super.key, required this.service, required this.profile, this.refreshTick = 0});

  @override
  State<BusinessOverviewScreen> createState() => _BusinessOverviewScreenState();
}

class _BusinessOverviewScreenState extends State<BusinessOverviewScreen> {
  BusinessOrders? _month;
  SlaMetrics? _sla;
  BusinessProfile? _fresh;
  String? _error;
  bool _loading = true;

  static String get _thisMonth {
    final n = DateTime.now();
    return '${n.year}-${n.month.toString().padLeft(2, '0')}';
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant BusinessOverviewScreen old) {
    super.didUpdateWidget(old);
    if (old.refreshTick != widget.refreshTick) _load();
  }

  Future<void> _load() async {
    setState(() { _loading = _month == null; _error = null; });
    try {
      final r = await Future.wait([widget.service.orders(month: _thisMonth), widget.service.sla(), widget.service.profile()]);
      if (!mounted) return;
      setState(() { _month = r[0] as BusinessOrders; _sla = r[1] as SlaMetrics; _fresh = r[2] as BusinessProfile; _loading = false; });
    } catch (e) {
      if (!mounted) return;
      setState(() { _error = e.toString(); _loading = false; });
    }
  }

  Widget _tile(String label, String value) => Container(
        width: 160,
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(borderRadius: BorderRadius.circular(12), border: Border.all(color: Colors.white24)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: const TextStyle(fontSize: 12)),
          const SizedBox(height: 4),
          Text(value, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
        ]),
      );

  @override
  Widget build(BuildContext context) {
    final p = _fresh ?? widget.profile;
    final sla = _sla;
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        Row(children: [
          Expanded(child: Text(p.businessName, key: const ValueKey('biz_title'), style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800))),
          Chip(label: Text(p.verified ? 'Verified' : p.rejected ? 'Not approved' : 'In review')),
        ]),
        if (p.rejected) const Padding(padding: EdgeInsets.only(top: 6), child: Text('Your business was not approved. Contact Vaayu support to fix this.', key: ValueKey('biz_rejected'))),
        if (!p.verified && !p.rejected) const Padding(padding: EdgeInsets.only(top: 6), child: Text('You can book deliveries while Vaayu reviews your details.', style: TextStyle(fontSize: 12))),
        const SizedBox(height: 12),
        if (_loading) const Center(child: Padding(padding: EdgeInsets.all(24), child: CircularProgressIndicator())),
        if (_error != null) Text(_error!, key: const ValueKey('biz_overview_error')),
        if (_month != null) Wrap(spacing: 10, runSpacing: 10, children: [
          _tile('Orders this month', '${_month!.count}'),
          _tile('Delivered', '${_month!.completedCount}'),
          _tile('Spend this month', rupees(_month!.totalSpend)),
          _tile('Wallet balance', rupees(p.walletBalance)),
        ]),
        const SizedBox(height: 18),
        const Text('Delivery performance', style: TextStyle(fontWeight: FontWeight.w700)),
        const SizedBox(height: 6),
        if (sla != null && sla.tier == 'NO_DATA')
          const Text('No deliveries yet. Performance appears after your first orders.', key: ValueKey('biz_sla_none'))
        else if (sla != null)
          Wrap(spacing: 10, runSpacing: 10, children: [
            _tile('Within promise', sla.complianceRate == null ? '-' : '${sla.complianceRate!.round()}%'),
            _tile('On-time pickup', sla.onTimePickupRate == null ? '-' : '${sla.onTimePickupRate!.round()}%'),
            _tile('On-time delivery', sla.onTimeDeliveryRate == null ? '-' : '${sla.onTimeDeliveryRate!.round()}%'),
            _tile('Late orders', '${sla.totalBreaches}'),
          ]),
      ]),
    );
  }
}
