import '../../common/widgets/vaayu_navy_card.dart';
import 'package:flutter/material.dart' hide Text;
import '../../../core/theme/vaayu_theme.dart';
import 'package:flutter/services.dart';
import '../../../core/i18n/tr_text.dart';

import '../../../domain/business/business_service.dart';
import '../../../domain/fleet/fleet_service.dart' show fleetVehicleChoices;
import 'business_overview_screen.dart' show rupees;

String _two(int n) => n.toString().padLeft(2, '0');
String _when(DateTime? d) => d == null ? '' : '${_two(d.day)}/${_two(d.month)} ${_two(d.hour)}:${_two(d.minute)}';

/// Business wallet: one balance, add money, and a statement of every movement.
class BusinessWalletScreen extends StatefulWidget {
  final BusinessService service;
  final bool embedded;
  const BusinessWalletScreen({super.key, required this.service, this.embedded = false});
  @override
  State<BusinessWalletScreen> createState() => _BusinessWalletScreenState();
}

class _BusinessWalletScreenState extends State<BusinessWalletScreen> {
  BusinessWallet? _w;
  String? _error, _info;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final w = await widget.service.wallet();
      if (mounted) setState(() { _w = w; _error = null; });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  Future<void> _add(double amount) async {
    setState(() { _busy = true; _info = null; });
    try {
      await widget.service.topUp(amount, 'app-${DateTime.now().microsecondsSinceEpoch}');
      _info = '${rupees(amount)} added';
      await _load();
    } catch (e) {
      _error = e.toString();
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final w = _w;
    return Scaffold(
      appBar: widget.embedded ? null : AppBar(title: const Text('Business wallet')),
      body: w == null
          ? Center(child: _error != null ? Padding(padding: const EdgeInsets.all(24), child: Text(_error!, key: const ValueKey('biz_wallet_error'))) : const CircularProgressIndicator())
          : ListView(padding: const EdgeInsets.all(16), children: [
              VaayuNavyCard(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Row(children: [
                  Icon(Icons.account_balance_wallet_rounded, color: Color(0xFFFE8006), size: 20),
                  SizedBox(width: 8),
                  Text('Business wallet', style: TextStyle(color: Colors.white70, fontWeight: FontWeight.w700, letterSpacing: 0.4)),
                ]),
                const SizedBox(height: 18),
                const Text('Balance', style: TextStyle(color: Colors.white70, fontSize: 13)),
                const SizedBox(height: 2),
                Text(rupees(w.balance), key: const ValueKey('biz_wallet_balance'), style: const TextStyle(color: Colors.white, fontFamily: 'Montserrat', fontVariations: [FontVariation('wght', 800.0)],  fontSize: 34, fontWeight: FontWeight.w800)),
                const SizedBox(height: 8),
                const Text('Deliveries are paid from this wallet. Money your own vehicles earn comes here too.', style: TextStyle(color: Colors.white70, fontSize: 12)),
              ])),
              const SizedBox(height: 12),
              if (w.topUpAvailable) ...[
                Text('Add money', style: TextStyle(fontFamily: 'Montserrat', fontSize: 18, fontWeight: FontWeight.w800, fontVariations: const [FontVariation('wght', 800)], color: context.vc.textPrimary)),
                const SizedBox(height: 6),
                Wrap(spacing: 8, children: [
                  for (final a in const [500, 1000, 2000, 5000])
                    ActionChip(key: ValueKey('biz_add_$a'), label: Text('+ ${rupees(a.toDouble())}'), onPressed: _busy ? null : () => _add(a.toDouble())),
                ]),
              ] else
                const Text('Adding money will be available soon.', key: ValueKey('biz_wallet_no_topup')),
              if (_info != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_info!, key: const ValueKey('biz_wallet_info'))),
              if (_error != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_error!)),
              const SizedBox(height: 16),
              Text('Statement', style: TextStyle(fontFamily: 'Montserrat', fontSize: 18, fontWeight: FontWeight.w800, fontVariations: const [FontVariation('wght', 800)], color: context.vc.textPrimary)),
              if (w.entries.isEmpty) const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: Text('Nothing yet.', key: ValueKey('biz_wallet_empty'))),
              for (final e in w.entries)
                ListTile(
                  dense: true,
                  title: Text(e.label),
                  subtitle: Text(_when(e.at?.toLocal())),
                  trailing: Text('${e.amount >= 0 ? '+' : '−'}${rupees(e.amount.abs())}', style: TextStyle(fontWeight: FontWeight.w700, color: e.amount >= 0 ? Colors.green.shade700 : null)),
                ),
            ]),
    );
  }
}

/// The business's own vehicles. A free approved vehicle can take Vaayu orders; the owner can keep it for their
/// own work, or plan jobs, and orders that would clash with them are not offered.
class BusinessVehiclesScreen extends StatefulWidget {
  final BusinessService service;
  final bool embedded;
  const BusinessVehiclesScreen({super.key, required this.service, this.embedded = false});
  @override
  State<BusinessVehiclesScreen> createState() => _BusinessVehiclesScreenState();
}

class _BusinessVehiclesScreenState extends State<BusinessVehiclesScreen> {
  List<OwnVehicle>? _list;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final l = await widget.service.vehicles();
      if (mounted) setState(() { _list = l; _error = null; });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  Future<void> _run(Future<void> Function() f) async {
    try {
      await f();
      await _load();
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
    }
  }

  Future<void> _add() async {
    final plate = TextEditingController(), gst = TextEditingController(), base = TextEditingController(), dn = TextEditingController(), dp = TextEditingController();
    var type = 'v_ace';
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => StatefulBuilder(builder: (c, set) => AlertDialog(
        title: const Text('Add a vehicle'),
        content: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
          TextField(key: const ValueKey('veh_plate'), controller: plate, textCapitalization: TextCapitalization.characters, decoration: const InputDecoration(labelText: 'Registration number')),
          DropdownButtonFormField<String>(initialValue: type, items: [for (final e in fleetVehicleChoices.entries) DropdownMenuItem(value: e.key, child: Text(e.value))], onChanged: (v) => set(() => type = v ?? type), decoration: const InputDecoration(labelText: 'Vehicle')),
          TextField(key: const ValueKey('veh_gst'), controller: gst, textCapitalization: TextCapitalization.characters, decoration: const InputDecoration(labelText: 'GST number (only if the vehicle has one)')),
          TextField(key: const ValueKey('veh_base'), controller: base, decoration: const InputDecoration(labelText: 'Where it stays (work place)')),
          TextField(key: const ValueKey('veh_dname'), controller: dn, decoration: const InputDecoration(labelText: 'Driver name')),
          TextField(key: const ValueKey('veh_dphone'), controller: dp, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Driver mobile')),
          const SizedBox(height: 8),
          const Text('You choose the driver. Vaayu only checks their driving licence. Your vehicle is approved after a check.', style: TextStyle(fontSize: 12)),
        ])),
        actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')), FilledButton(key: const ValueKey('veh_save'), onPressed: () => Navigator.pop(c, true), child: const Text('Add'))],
      )),
    );
    if (ok == true) {
      await _run(() => widget.service.addVehicle(registrationNumber: plate.text, vehicleId: type, gstin: gst.text, baseAddress: base.text, driverName: dn.text, driverPhone: dp.text));
    }
  }

  Future<void> _plan(OwnVehicle v) async {
    final label = TextEditingController();
    var start = DateTime.now().add(const Duration(hours: 2));
    var hours = 2;
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => StatefulBuilder(builder: (c, set) => AlertDialog(
        title: const Text('Plan your own job'),
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          TextField(controller: label, decoration: const InputDecoration(labelText: 'What for (optional)')),
          ListTile(contentPadding: EdgeInsets.zero, title: const Text('Starts'), subtitle: Text(_when(start)), onTap: () async {
            final d = await showDatePicker(context: c, initialDate: start, firstDate: DateTime.now(), lastDate: DateTime.now().add(const Duration(days: 90)));
            if (d == null || !c.mounted) return;
            final t = await showTimePicker(context: c, initialTime: TimeOfDay.fromDateTime(start));
            if (t != null) set(() => start = DateTime(d.year, d.month, d.day, t.hour, t.minute));
          }),
          Row(children: [const Text('Hours'), Expanded(child: Slider(value: hours.toDouble(), min: 1, max: 12, divisions: 11, label: '$hours', onChanged: (x) => set(() => hours = x.round()))), Text('$hours')]),
          const Text('Vaayu will not send orders that clash with this time.', style: TextStyle(fontSize: 12)),
        ]),
        actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')), FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Save'))],
      )),
    );
    if (ok == true) await _run(() => widget.service.planVehicleJob(v.id, start, start.add(Duration(hours: hours)), label.text));
  }

  String _statusText(OwnVehicle v) {
    switch (v.status) {
      case 'ACTIVE': return v.keepForOwnUse ? 'Approved · kept for your own work' : 'Approved · free for Vaayu orders';
      case 'REJECTED': return 'Not approved';
      case 'SUSPENDED': return 'On hold';
      default: return 'Being checked';
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = _list;
    return Scaffold(
      appBar: widget.embedded ? null : AppBar(title: const Text('My vehicles')),
      floatingActionButton: FloatingActionButton.extended(key: const ValueKey('veh_add'), onPressed: _add, icon: const Icon(Icons.add), label: const Text('Add vehicle')),
      body: l == null
          ? Center(child: _error != null ? Text(_error!) : const CircularProgressIndicator())
          : ListView(padding: const EdgeInsets.fromLTRB(16, 16, 16, 90), children: [
              const Text('When your vehicle is free, it can take Vaayu deliveries and the money goes to your Business wallet.', style: TextStyle(fontSize: 13)),
              const SizedBox(height: 10),
              if (l.isEmpty) const Padding(padding: EdgeInsets.symmetric(vertical: 24), child: Text('No vehicles yet.', key: ValueKey('veh_empty'))),
              for (final v in l)
                Card(key: ValueKey('veh_${v.id}'), child: Padding(padding: const EdgeInsets.all(12), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(v.registrationNumber, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                  Text('${fleetVehicleChoices[v.vehicleId] ?? v.vehicleId}${v.driverName != null ? ' · ${v.driverName}' : ''}'),
                  Text(v.gstin == null ? 'No GST number' : 'GST ${v.gstin}', style: const TextStyle(fontSize: 12)),
                  if (v.baseAddress != null) Text('Stays at ${v.baseAddress}', style: const TextStyle(fontSize: 12)),
                  const SizedBox(height: 4),
                  Text(_statusText(v), key: ValueKey('veh_status_${v.id}'), style: const TextStyle(fontWeight: FontWeight.w600)),
                  if (v.driverStatus == 'CHECKING' || v.driverStatus == 'READY')
                    Text(v.driverStatus == 'READY' ? 'Driver can sign in to the Vaayu Partner app and take orders.' : 'Driver can sign in to the Vaayu Partner app. Orders start after Vaayu checks the driving licence.', key: ValueKey('veh_driver_${v.id}'), style: const TextStyle(fontSize: 12)),
                  if (v.approved) SwitchListTile(contentPadding: EdgeInsets.zero, dense: true, title: const Text('Keep for my own work'), value: v.keepForOwnUse, onChanged: (x) => _run(() => widget.service.setKeepForOwnUse(v.id, x))),
                  for (final s in v.schedules)
                    ListTile(contentPadding: EdgeInsets.zero, dense: true, leading: const Icon(Icons.event, size: 18), title: Text('${s.label ?? 'Your job'}: ${_when(s.start)} to ${_when(s.end)}'), trailing: IconButton(icon: const Icon(Icons.close, size: 18), onPressed: () => _run(() => widget.service.removeVehicleJob(s.id)))),
                  if (v.approved) TextButton.icon(onPressed: () => _plan(v), icon: const Icon(Icons.event_available), label: const Text('Plan my own job')),
                ]))),
            ]),
    );
  }
}

/// GST files: the month's tax invoices, totals, and the credit a business with a GST number can claim.
class BusinessGstScreen extends StatefulWidget {
  final BusinessService service;
  final bool embedded;
  const BusinessGstScreen({super.key, required this.service, this.embedded = false});
  @override
  State<BusinessGstScreen> createState() => _BusinessGstScreenState();
}

class _BusinessGstScreenState extends State<BusinessGstScreen> {
  late DateTime _month;
  GstMonth? _g;
  String? _error;

  @override
  void initState() {
    super.initState();
    final n = DateTime.now();
    _month = DateTime(n.year, n.month);
    _load();
  }

  String get _key => '${_month.year}-${_two(_month.month)}';

  Future<void> _load() async {
    setState(() { _g = null; _error = null; });
    try {
      final g = await widget.service.gst(_key);
      if (mounted) setState(() => _g = g);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  void _shift(int d) {
    _month = DateTime(_month.year, _month.month + d);
    _load();
  }

  Future<void> _copy() async {
    try {
      final csv = await widget.service.exportGstCsv(_key);
      await Clipboard.setData(ClipboardData(text: csv));
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('GST file copied. Paste it into a spreadsheet.')));
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
    }
  }

  @override
  Widget build(BuildContext context) {
    final g = _g;
    return Scaffold(
      appBar: widget.embedded ? null : AppBar(title: const Text('GST files')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
          IconButton(onPressed: () => _shift(-1), icon: const Icon(Icons.chevron_left)),
          Text(_key, key: const ValueKey('gst_month'), style: TextStyle(fontFamily: 'Montserrat', fontSize: 18, fontWeight: FontWeight.w800, fontVariations: const [FontVariation('wght', 800)], color: context.vc.textPrimary)),
          IconButton(onPressed: () => _shift(1), icon: const Icon(Icons.chevron_right)),
        ]),
        if (_error != null) Text(_error!),
        if (g == null && _error == null) const Center(child: CircularProgressIndicator()),
        if (g != null) ...[
          Card(child: Padding(padding: const EdgeInsets.all(14), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${g.orders} delivered orders', key: const ValueKey('gst_orders'), style: TextStyle(fontWeight: FontWeight.w700, color: context.vc.textPrimary)),
            Text('Value before GST: ${rupees(g.taxableValue)}'),
            Text('GST paid: ${rupees(g.gst)}', key: const ValueKey('gst_total')),
            Text('Total paid: ${rupees(g.total)}', style: TextStyle(fontWeight: FontWeight.w700, color: context.vc.textPrimary)),
            if (g.itcEligible) Text('GST you can claim: ${rupees(g.itcAmount)}', key: const ValueKey('gst_itc'), style: const TextStyle(fontWeight: FontWeight.w800)),
            const SizedBox(height: 6),
            Text(g.note, style: const TextStyle(fontSize: 12)),
          ]))),
          const SizedBox(height: 8),
          if (g.orders > 0) OutlinedButton.icon(key: const ValueKey('gst_copy'), onPressed: _copy, icon: const Icon(Icons.copy), label: const Text('Copy GST file (CSV)')),
          if (g.orders == 0) const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: Text('No delivered orders this month.', key: ValueKey('gst_none'))),
          for (final i in g.invoices)
            ListTile(dense: true, title: Text(i.invoiceNo), subtitle: Text(i.date), trailing: Text('${rupees(i.total)}\nGST ${rupees(i.gst)}', textAlign: TextAlign.right, style: const TextStyle(fontSize: 12))),
          const SizedBox(height: 10),
          const Text('Figures follow the GST in each order\'s price. Your accountant should check them before you file.', style: TextStyle(fontSize: 12)),
        ],
      ]),
    );
  }
}

/// "Money" tab: the wallet and the GST files side by side.
class BusinessMoneyScreen extends StatelessWidget {
  final BusinessService service;
  const BusinessMoneyScreen({super.key, required this.service});
  @override
  Widget build(BuildContext context) {
    return DefaultTabController(
      length: 2,
      child: Column(children: [
        const TabBar(tabs: [Tab(key: ValueKey('money_tab_wallet'), text: 'Wallet'), Tab(key: ValueKey('money_tab_gst'), text: 'GST files')]),
        Expanded(child: TabBarView(children: [BusinessWalletScreen(service: service, embedded: true), BusinessGstScreen(service: service, embedded: true)])),
      ]),
    );
  }
}
