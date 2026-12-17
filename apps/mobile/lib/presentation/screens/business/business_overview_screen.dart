import '../../common/widgets/vaayu_navy_card.dart';
import 'package:flutter/material.dart' hide Text;
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/i18n/tr_text.dart';

import '../../../domain/business/business_service.dart';

String rupees(num v) => '₹${v.round().toString().replaceAllMapped(RegExp(r'(\d)(?=(\d\d)+\d$)'), (m) => '${m[1]},')}';

/// Business home: the wallet first, what to do next, your vehicles, this month, and delivery performance.
class BusinessOverviewScreen extends StatefulWidget {
  final BusinessService service;
  final BusinessProfile profile;
  /// Changes each time the tab is opened, so the numbers reload without a spinner.
  final int refreshTick;
  /// Moves to a tab of Business mode (1 Deliveries, 2 Book, 3 Fleet, 4 Money).
  final void Function(int tab)? onTab;
  /// Opens "Manage your business" (scheduled deliveries, team, details).
  final VoidCallback? onManage;
  const BusinessOverviewScreen({super.key, required this.service, required this.profile, this.refreshTick = 0, this.onTab, this.onManage});

  @override
  State<BusinessOverviewScreen> createState() => _BusinessOverviewScreenState();
}

class _BusinessOverviewScreenState extends State<BusinessOverviewScreen> {
  BusinessOrders? _month;
  SlaMetrics? _sla;
  BusinessProfile? _fresh;
  List<OwnVehicle>? _vehicles;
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
    // Vehicles are a bonus on this screen: if they cannot load, the rest still shows.
    widget.service.vehicles().then((v) { if (mounted) setState(() => _vehicles = v); }).catchError((_) {});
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
        decoration: BoxDecoration(color: context.vc.surface, borderRadius: BorderRadius.circular(20), boxShadow: const [BoxShadow(color: Color(0x14082346), blurRadius: 12, offset: Offset(0, 4))]),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: const TextStyle(fontSize: 12)),
          const SizedBox(height: 4),
          Text(value, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
        ]),
      );

  Widget _action(Key key, IconData icon, String label, VoidCallback? onTap) => InkWell(
        key: key,
        onTap: onTap,
        borderRadius: BorderRadius.circular(20),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 12),
          decoration: BoxDecoration(color: context.vc.surface, borderRadius: BorderRadius.circular(20), boxShadow: const [BoxShadow(color: Color(0x14082346), blurRadius: 12, offset: Offset(0, 4))]),
          child: Row(children: [
            Icon(icon, size: 24),
            const SizedBox(width: 10),
            Expanded(child: Text(label, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600))),
          ]),
        ),
      );

  Widget _fleetStrip(List<OwnVehicle> v) {
    final free = v.where((x) => x.approved && !x.keepForOwnUse).length;
    final own = v.where((x) => x.approved && x.keepForOwnUse).length;
    final checking = v.where((x) => !x.approved && x.status != 'REJECTED').length;
    return InkWell(
      key: const ValueKey('biz_home_fleet'),
      onTap: () => widget.onTab?.call(3),
      borderRadius: BorderRadius.circular(14),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: context.vc.surface, borderRadius: BorderRadius.circular(20), boxShadow: const [BoxShadow(color: Color(0x14082346), blurRadius: 12, offset: Offset(0, 4))]),
        child: Row(children: [
          const Icon(Icons.local_shipping_outlined),
          const SizedBox(width: 12),
          Expanded(child: v.isEmpty
              ? const Text('Own a vehicle? Add it. When it is free it can earn from Vaayu deliveries.')
              : Text('${v.length} vehicle${v.length == 1 ? '' : 's'}: $free free for Vaayu orders'
                  '${own > 0 ? ', $own kept for your work' : ''}${checking > 0 ? ', $checking being checked' : ''}', key: const ValueKey('biz_home_fleet_text'))),
          const Icon(Icons.chevron_right),
        ]),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = _fresh ?? widget.profile;
    final sla = _sla;
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        Row(children: [
          Expanded(child: Text(p.businessName, key: const ValueKey('biz_title'), style: TextStyle(fontFamily: 'Montserrat', fontSize: 18, fontWeight: FontWeight.w800, fontVariations: const [FontVariation('wght', 800)], color: context.vc.textPrimary))),
          Chip(label: Text(p.verified ? 'Verified' : p.rejected ? 'Not approved' : 'In review')),
          IconButton(key: const ValueKey('biz_manage'), tooltip: 'Manage your business', onPressed: widget.onManage, icon: const Icon(Icons.tune)),
        ]),
        if (p.rejected) const Padding(padding: EdgeInsets.only(top: 6), child: Text('Your business was not approved. Contact Vaayu support to fix this.', key: ValueKey('biz_rejected'))),
        if (!p.verified && !p.rejected) const Padding(padding: EdgeInsets.only(top: 6), child: Text('You can book deliveries while Vaayu reviews your details.', style: TextStyle(fontSize: 12))),
        const SizedBox(height: 12),
        // Wallet first: it decides whether the next booking goes through.
        VaayuNavyCard(
          key: const ValueKey('biz_home_wallet'),
          padding: const EdgeInsets.all(18),
          child: Row(children: [
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Business wallet', style: TextStyle(fontSize: 13, color: Colors.white70, fontWeight: FontWeight.w700)),
              Text(rupees(p.walletBalance), key: const ValueKey('biz_home_balance'), style: const TextStyle(fontFamily: 'Montserrat', fontVariations: [FontVariation('wght', 800.0)],  fontSize: 30, fontWeight: FontWeight.w800, color: Colors.white)),
            ])),
            FilledButton(key: const ValueKey('biz_home_add_money'), onPressed: () => widget.onTab?.call(4), child: const Text('Add money')),
          ]),
        ),
        const SizedBox(height: 14),
        GridView.count(crossAxisCount: 2, shrinkWrap: true, physics: const NeverScrollableScrollPhysics(), mainAxisSpacing: 10, crossAxisSpacing: 10, childAspectRatio: 2.9, children: [
          _action(const ValueKey('biz_qa_book'), Icons.add_box_outlined, 'Book delivery', () => widget.onTab?.call(2)),
          _action(const ValueKey('biz_qa_deliveries'), Icons.local_shipping_outlined, 'Track deliveries', () => widget.onTab?.call(1)),
          _action(const ValueKey('biz_qa_gst'), Icons.receipt_long_outlined, 'GST files', () => widget.onTab?.call(4)),
          _action(const ValueKey('biz_qa_manage'), Icons.event_repeat, 'Repeat runs and team', widget.onManage),
        ]),
        const SizedBox(height: 14),
        _fleetStrip(_vehicles ?? const []),
        const SizedBox(height: 14),
        if (_loading) const Center(child: Padding(padding: EdgeInsets.all(24), child: CircularProgressIndicator())),
        if (_error != null) Text(_error!, key: const ValueKey('biz_overview_error')),
        if (_month != null) ...[
          Text('This month', style: TextStyle(fontFamily: 'Montserrat', fontSize: 18, fontWeight: FontWeight.w800, fontVariations: const [FontVariation('wght', 800)], color: context.vc.textPrimary)),
          const SizedBox(height: 6),
          Wrap(spacing: 10, runSpacing: 10, children: [
            _tile('Orders this month', '${_month!.count}'),
            _tile('Delivered', '${_month!.completedCount}'),
            _tile('Spend this month', rupees(_month!.totalSpend)),
          ]),
        ],
        const SizedBox(height: 18),
        Text('Delivery performance', style: TextStyle(fontFamily: 'Montserrat', fontSize: 18, fontWeight: FontWeight.w800, fontVariations: const [FontVariation('wght', 800)], color: context.vc.textPrimary)),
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
