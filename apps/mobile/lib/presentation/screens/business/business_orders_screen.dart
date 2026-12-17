import 'package:flutter/material.dart' hide Text;
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/i18n/tr_text.dart';
import 'package:flutter/services.dart';

import '../../../domain/business/business_service.dart';
import 'business_overview_screen.dart' show rupees;

String statusWords(String s) {
  switch (s.toUpperCase()) {
    case 'CREATED':
    case 'SEARCHING_DRIVER':
      return 'Finding a driver';
    case 'DRIVER_ACCEPTED':
    case 'DRIVER_ARRIVING':
      return 'Driver on the way';
    case 'DRIVER_AT_PICKUP':
    case 'PICKUP_CONFIRMED':
      return 'At pickup';
    case 'IN_TRANSIT':
      return 'On the way to drop';
    case 'DRIVER_AT_DROPOFF':
      return 'At the drop';
    case 'DELIVERED':
    case 'COMPLETED':
      return 'Delivered';
    case 'CANCELLED':
      return 'Cancelled';
    case 'RETURNING_TO_SENDER':
      return 'Returning to you';
    case 'RETURNED':
      return 'Returned';
    default:
      return s.replaceAll('_', ' ').toLowerCase();
  }
}

/// Every order the business has booked, this month or all time, with a CSV export for the accountant.
class BusinessOrdersScreen extends StatefulWidget {
  final BusinessService service;
  const BusinessOrdersScreen({super.key, required this.service});

  @override
  State<BusinessOrdersScreen> createState() => _BusinessOrdersScreenState();
}

class _BusinessOrdersScreenState extends State<BusinessOrdersScreen> {
  BusinessOrders? _data;
  bool _thisMonth = true;
  bool _loading = true;
  String? _error;

  String? get _month {
    if (!_thisMonth) return null;
    final n = DateTime.now();
    return '${n.year}-${n.month.toString().padLeft(2, '0')}';
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() { _loading = _data == null; _error = null; });
    try {
      final d = await widget.service.orders(month: _month);
      if (!mounted) return;
      setState(() { _data = d; _loading = false; });
    } catch (e) {
      if (!mounted) return;
      setState(() { _error = e.toString(); _loading = false; });
    }
  }

  Future<void> _export() async {
    try {
      final csv = await widget.service.exportOrdersCsv(month: _month);
      await Clipboard.setData(ClipboardData(text: csv));
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Orders copied as CSV. Paste into a spreadsheet or an email.')));
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  void _open(BusinessOrder o) {
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (_) => SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(20, 4, 20, 20),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            Text('Order ${o.shortId}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
            const SizedBox(height: 4),
            Text(statusWords(o.status), style: const TextStyle(fontWeight: FontWeight.w600)),
            const SizedBox(height: 12),
            Text('Pickup: ${o.pickup ?? 'Not recorded'}'),
            const SizedBox(height: 4),
            Text('Drop: ${o.drop ?? 'Not recorded'}'),
            if (o.receiverName != null) ...[const SizedBox(height: 4), Text('Receiver: ${o.receiverName}')],
            if (o.vehicleName != null) ...[const SizedBox(height: 4), Text('Vehicle: ${o.vehicleName}')],
            const SizedBox(height: 4),
            Text('Fare: ${rupees(o.fare)}'),
            if (o.open && o.pickupOtp != null) ...[
              const Divider(height: 24),
              const Text('Pickup code (tell the driver at pickup)', style: TextStyle(fontSize: 12)),
              Text(o.pickupOtp!, key: const ValueKey('biz_pickup_code'), style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w800, letterSpacing: 6)),
              const SizedBox(height: 4),
              const Text('The receiver gets their own delivery code.', style: TextStyle(fontSize: 12)),
            ],
          ]),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final d = _data;
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        Row(children: [
          Expanded(child: Text('Orders', style: TextStyle(fontFamily: 'Montserrat', fontSize: 18, fontWeight: FontWeight.w800, fontVariations: const [FontVariation('wght', 800)], color: context.vc.textPrimary))),
          TextButton.icon(key: const ValueKey('biz_export'), onPressed: _export, icon: const Icon(Icons.copy_all_outlined, size: 18), label: const Text('Copy CSV')),
        ]),
        Wrap(spacing: 8, children: [
          ChoiceChip(key: const ValueKey('biz_month_this'), label: const Text('This month'), selected: _thisMonth, onSelected: (_) { setState(() => _thisMonth = true); _load(); }),
          ChoiceChip(key: const ValueKey('biz_month_all'), label: const Text('All time'), selected: !_thisMonth, onSelected: (_) { setState(() => _thisMonth = false); _load(); }),
        ]),
        const SizedBox(height: 10),
        if (_loading) const Center(child: Padding(padding: EdgeInsets.all(24), child: CircularProgressIndicator())),
        if (_error != null) Text(_error!, key: const ValueKey('biz_orders_error')),
        if (d != null) ...[
          Text('${d.count} orders · ${d.completedCount} delivered · ${rupees(d.totalSpend)}', style: const TextStyle(fontSize: 13)),
          const SizedBox(height: 8),
          if (d.orders.isEmpty) const Text('No orders yet. Book your first deliveries from the Book tab.', key: ValueKey('biz_no_orders')),
          for (final o in d.orders)
            Card(
              key: ValueKey('biz_order_${o.id}'),
              child: ListTile(
                title: Text('${o.pickup ?? 'Pickup'} → ${o.drop ?? 'Drop'}', maxLines: 2, overflow: TextOverflow.ellipsis),
                subtitle: Text('${statusWords(o.status)} · ${rupees(o.fare)}'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => _open(o),
              ),
            ),
        ],
      ]),
    );
  }
}
