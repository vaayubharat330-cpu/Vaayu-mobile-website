import 'dart:math';

import 'package:flutter/material.dart' hide Text;
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/i18n/tr_text.dart';

import '../../../domain/business/business_service.dart';
import '../../../domain/customer/customer_models.dart';
import '../../../domain/fleet/fleet_service.dart' show fleetVehicleChoices;
import '../customer/address_search_sheet.dart';
import 'business_overview_screen.dart' show rupees;

class _Draft {
  PlaceResult? pickup;
  PlaceResult? drop;
  String phone = '';
  String name = '';
  String vehicleId = 'v_ace';
  String goods = 'Commercial goods';
}

/// Book many deliveries at once: add them one by one (shared pickup), or paste a CSV and let the app find each address on the map.
class BusinessBookScreen extends StatefulWidget {
  final BusinessService service;
  final Future<List<PlaceResult>> Function(String) search;
  final Future<PlaceResult?> Function(double, double)? addressAt;
  final Future<(double, double)> Function()? myPosition;
  final PlacesSource? places;
  final VoidCallback onBooked;
  const BusinessBookScreen({super.key, required this.service, required this.search, this.addressAt, this.myPosition, this.places, required this.onBooked});

  @override
  State<BusinessBookScreen> createState() => _BusinessBookScreenState();
}

class _BusinessBookScreenState extends State<BusinessBookScreen> {
  PlaceResult? _sharedPickup;
  final List<_Draft> _drafts = [];
  final _po = TextEditingController();
  final _csv = TextEditingController();
  bool _busy = false;
  String? _message;
  String? _problem;
  String _key = _newKey();
  List<String> _unresolved = [];

  static String _newKey() => 'bb_${DateTime.now().microsecondsSinceEpoch}_${Random().nextInt(1 << 32)}';

  @override
  void dispose() {
    _po.dispose();
    _csv.dispose();
    super.dispose();
  }

  Future<PlaceResult?> _pick(String title, {PlaceResult? near}) => AddressSearchSheet.show(context, title: title, search: widget.search, addressAt: widget.addressAt, myPosition: widget.myPosition, places: widget.places, mapStart: near == null ? null : (near.lat, near.lng));

  Future<void> _pickShared() async {
    final p = await _pick('Pickup for these deliveries', near: _sharedPickup);
    if (p != null) setState(() => _sharedPickup = p);
  }

  Future<void> _addDrop() async {
    final d = await _pick('Drop address', near: _sharedPickup);
    if (d == null) return;
    setState(() => _drafts.add(_Draft()..pickup = _sharedPickup..drop = d));
  }

  Future<void> _editDraft(int i) async {
    final d = _drafts[i];
    final phone = TextEditingController(text: d.phone);
    final name = TextEditingController(text: d.name);
    final goods = TextEditingController(text: d.goods);
    var vehicle = d.vehicleId;
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) => Padding(
          padding: EdgeInsets.fromLTRB(20, 4, 20, MediaQuery.of(ctx).viewInsets.bottom + 20),
          child: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(d.drop?.address ?? 'Delivery', style: const TextStyle(fontWeight: FontWeight.w800)),
              const SizedBox(height: 10),
              TextField(key: const ValueKey('draft_phone'), controller: phone, keyboardType: TextInputType.phone, decoration: InputDecoration(labelText: 'Receiver mobile number', filled: true, fillColor: context.vc.surface, border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(16)), borderSide: BorderSide(color: Color(0xFFD5DCE8))))),
              const SizedBox(height: 8),
              TextField(controller: name, decoration: InputDecoration(labelText: 'Receiver name (optional)', filled: true, fillColor: context.vc.surface, border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(16)), borderSide: BorderSide(color: Color(0xFFD5DCE8))))),
              const SizedBox(height: 8),
              TextField(controller: goods, decoration: InputDecoration(labelText: 'What is being sent', filled: true, fillColor: context.vc.surface, border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(16)), borderSide: BorderSide(color: Color(0xFFD5DCE8))))),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                initialValue: vehicle,
                decoration: InputDecoration(labelText: 'Vehicle', filled: true, fillColor: context.vc.surface, border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(16)), borderSide: BorderSide(color: Color(0xFFD5DCE8)))),
                items: [for (final e in fleetVehicleChoices.entries) DropdownMenuItem(value: e.key, child: Text(e.value))],
                onChanged: (v) => setSheet(() => vehicle = v ?? vehicle),
              ),
              const SizedBox(height: 12),
              Row(children: [
                TextButton(onPressed: () { setState(() => _drafts.removeAt(i)); Navigator.of(ctx).pop(); }, child: const Text('Remove')),
                const Spacer(),
                FilledButton(key: const ValueKey('draft_save'), onPressed: () => Navigator.of(ctx).pop(), child: const Text('Done')),
              ]),
            ]),
          ),
        ),
      ),
    );
    if (i < _drafts.length && _drafts[i] == d) {
      setState(() { d.phone = phone.text.trim(); d.name = name.text.trim(); d.goods = goods.text.trim().isEmpty ? 'Commercial goods' : goods.text.trim(); d.vehicleId = vehicle; });
    }
    phone.dispose();
    name.dispose();
    goods.dispose();
  }

  Future<void> _importCsv() async {
    if (_csv.text.trim().isEmpty) {
      setState(() => _problem = 'Paste your rows first: pickup address, drop address, receiver phone, weight in kg, vehicle (optional).');
      return;
    }
    setState(() { _busy = true; _problem = null; _message = null; _unresolved = []; });
    try {
      final parsed = await widget.service.parseCsv(_csv.text);
      final skipped = <String>[for (final r in parsed.invalid) 'Row ${r.rowNumber}: ${r.errors.join(', ')}'];
      var added = 0;
      for (final r in parsed.valid) {
        final pickup = await _firstMatch(r.pickupAddress);
        final drop = await _firstMatch(r.dropAddress);
        if (pickup == null || drop == null) {
          skipped.add('Row ${r.rowNumber}: could not find ${pickup == null ? 'the pickup' : 'the drop'} address on the map');
          continue;
        }
        _drafts.add(_Draft()
          ..pickup = pickup
          ..drop = drop
          ..phone = r.recipientPhone
          ..vehicleId = fleetVehicleChoices.containsKey(r.vehicleCategory) ? r.vehicleCategory : 'v_ace');
        added++;
      }
      if (!mounted) return;
      setState(() { _busy = false; _unresolved = skipped; _message = added == 0 ? null : '$added deliveries added from your list. Check the addresses below before booking.'; if (added > 0) _csv.clear(); });
    } catch (e) {
      if (!mounted) return;
      setState(() { _busy = false; _problem = e.toString(); });
    }
  }

  Future<PlaceResult?> _firstMatch(String text) async {
    try {
      final r = await widget.search(text);
      return r.isEmpty ? null : r.first;
    } catch (_) {
      return null;
    }
  }

  String? _checkDrafts() {
    if (_drafts.isEmpty) return 'Add at least one delivery.';
    for (var i = 0; i < _drafts.length; i++) {
      final d = _drafts[i];
      if (d.pickup == null) return 'Delivery ${i + 1} has no pickup address. Choose the shared pickup first.';
      if (d.phone.replaceAll(RegExp(r'\D'), '').length < 10) return 'Delivery ${i + 1} needs the receiver\'s 10-digit mobile number (tap it to add).';
    }
    return null;
  }

  Future<void> _book() async {
    final problem = _checkDrafts();
    if (problem != null) {
      setState(() => _problem = problem);
      return;
    }
    setState(() { _busy = true; _problem = null; _message = null; });
    try {
      final result = await widget.service.bookBatch(
        [for (final d in _drafts) BatchDelivery(pickup: d.pickup!, drop: d.drop!, receiverPhone: d.phone, receiverName: d.name, vehicleId: d.vehicleId, goods: d.goods)],
        idempotencyKey: _key,
        poReference: _po.text.trim(),
      );
      if (!mounted) return;
      setState(() { _busy = false; _drafts.clear(); _key = _newKey(); _message = '${result.count} deliveries booked for ${rupees(result.totalFare)}. Drivers are being found.'; });
      widget.onBooked();
    } catch (e) {
      if (!mounted) return;
      setState(() { _busy = false; _problem = e.toString(); });
    }
  }

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(padding: const EdgeInsets.all(16), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      OutlinedButton.icon(key: const ValueKey('biz_pickup'), onPressed: _pickShared, icon: const Icon(Icons.trip_origin), label: Text(_sharedPickup == null ? 'Choose pickup for these deliveries' : 'Pickup: ${_sharedPickup!.title}')),
      const SizedBox(height: 8),
      FilledButton.tonalIcon(key: const ValueKey('biz_add_drop'), onPressed: _addDrop, icon: const Icon(Icons.add_location_alt_outlined), label: const Text('Add a delivery')),
      const SizedBox(height: 8),
      for (var i = 0; i < _drafts.length; i++)
        Card(
          key: ValueKey('draft_$i'),
          child: ListTile(
            title: Text(_drafts[i].drop?.address ?? '', maxLines: 2, overflow: TextOverflow.ellipsis),
            subtitle: Text('${_drafts[i].phone.isEmpty ? 'Add receiver phone' : _drafts[i].phone} · ${fleetVehicleChoices[_drafts[i].vehicleId] ?? ''}\nFrom ${_drafts[i].pickup?.title ?? 'choose pickup'}'),
            isThreeLine: true,
            trailing: const Icon(Icons.edit_outlined),
            onTap: () => _editDraft(i),
          ),
        ),
      const SizedBox(height: 8),
      Card(clipBehavior: Clip.antiAlias, child: ExpansionTile(
        shape: const Border(), collapsedShape: const Border(),
        key: const ValueKey('biz_csv_tile'),
        title: const Text('Paste a list instead'),
        subtitle: const Text('pickup, drop, receiver phone, weight kg, vehicle'),
        children: [
          TextField(key: const ValueKey('biz_csv'), controller: _csv, maxLines: 6, decoration: InputDecoration(filled: true, fillColor: context.vc.surface, border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(16)), borderSide: BorderSide(color: Color(0xFFD5DCE8))), hintText: 'Kukatpally Hardware Market, Gachibowli Stadium, 9876543210, 40, v_ace')),
          const SizedBox(height: 8),
          Align(alignment: Alignment.centerLeft, child: OutlinedButton(key: const ValueKey('biz_csv_import'), onPressed: _busy ? null : _importCsv, child: const Text('Add these deliveries'))),
        ],
      )),
      if (_unresolved.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text('Skipped:\n${_unresolved.join('\n')}', key: const ValueKey('biz_skipped'), style: const TextStyle(fontSize: 12))),
      const SizedBox(height: 8),
      TextField(key: const ValueKey('biz_po'), controller: _po, decoration: InputDecoration(labelText: 'PO / reference (optional)', filled: true, fillColor: context.vc.surface, border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(16)), borderSide: BorderSide(color: Color(0xFFD5DCE8))))),
      if (_problem != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text(_problem!, key: const ValueKey('biz_book_error'), style: const TextStyle(color: Colors.redAccent))),
      if (_message != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text(_message!, key: const ValueKey('biz_book_message'))),
      const SizedBox(height: 12),
      FilledButton(key: const ValueKey('biz_book'), onPressed: _busy ? null : _book, child: Text(_busy ? 'Working...' : _drafts.isEmpty ? 'Book deliveries' : 'Book ${_drafts.length} ${_drafts.length == 1 ? 'delivery' : 'deliveries'}')),
      const SizedBox(height: 4),
      const Text('Fares come from Vaayu\'s live prices and are paid from your Business wallet.', style: TextStyle(fontSize: 12)),
    ]));
  }
}
