import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../core/theme/vaayu_colors.dart';
import '../../../domain/fleet/fleet_service.dart';

/// "My Fleet": for partners who also own a fleet. Totals for the day, the drivers linked to the fleet and
/// which vehicle each one drives. All numbers come from the server.
class DriverFleetScreen extends StatefulWidget {
  final FleetService service;
  const DriverFleetScreen({super.key, required this.service});

  @override
  State<DriverFleetScreen> createState() => _DriverFleetScreenState();
}

class _DriverFleetScreenState extends State<DriverFleetScreen> {
  FleetOverview? _overview;
  String? _error;
  bool _notRegistered = false;
  bool _loading = true;
  final _company = TextEditingController();
  final _size = TextEditingController(text: '2');
  bool _registering = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() { _loading = _overview == null; _error = null; });
    try {
      final o = await widget.service.load();
      if (!mounted) return;
      setState(() { _overview = o; _loading = false; });
    } catch (e) {
      if (!mounted) return;
      final none = e is FleetUnavailable && e.notRegistered;
      setState(() { _error = none ? null : e.toString(); _notRegistered = none; _loading = false; });
    }
  }

  @override
  void dispose() {
    _company.dispose();
    _size.dispose();
    super.dispose();
  }

  Future<void> _register() async {
    final size = int.tryParse(_size.text.trim());
    if (_company.text.trim().length < 2 || size == null || size < 1 || size > 500) {
      setState(() => _error = 'Enter your fleet name and how many vehicles you have (1 to 500).');
      return;
    }
    setState(() { _registering = true; _error = null; });
    try {
      await widget.service.register(companyName: _company.text.trim(), fleetSize: size);
      _notRegistered = false;
      await _load();
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
    if (mounted) setState(() => _registering = false);
  }

  Widget _registerForm(VaayuColors colors) => SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text('Register your fleet', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: colors.textPrimary)),
          const SizedBox(height: 6),
          Text('Own several vehicles? Register them under this same mobile number. You can start while Vaayu reviews the fleet.', style: TextStyle(color: colors.textSecondary)),
          const SizedBox(height: 14),
          TextField(key: const ValueKey('fleet_company'), controller: _company, textCapitalization: TextCapitalization.words, decoration: const InputDecoration(labelText: 'Fleet or company name', border: OutlineInputBorder())),
          const SizedBox(height: 10),
          TextField(key: const ValueKey('fleet_size'), controller: _size, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Number of vehicles', border: OutlineInputBorder())),
          if (_error != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text(_error!, key: const ValueKey('fleet_register_error'), style: const TextStyle(color: Colors.redAccent))),
          const SizedBox(height: 14),
          FilledButton(key: const ValueKey('fleet_register'), onPressed: _registering ? null : _register, child: Text(_registering ? 'Registering...' : 'Register fleet')),
        ]),
      );

  Future<void> _assign(FleetDriver driver) async {
    final chosen = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: ListView(shrinkWrap: true, children: [
          Padding(padding: const EdgeInsets.fromLTRB(20, 0, 20, 8), child: Text('Vehicle for ${driver.name}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
          for (final e in fleetVehicleChoices.entries)
            ListTile(
              key: ValueKey('assign_${e.key}'),
              leading: Icon(driver.vehicleId == e.key ? Icons.radio_button_checked : Icons.radio_button_off),
              title: Text(e.value),
              onTap: () => Navigator.of(ctx).pop(e.key),
            ),
        ]),
      ),
    );
    if (chosen == null || chosen == driver.vehicleId) return;
    try {
      final message = await widget.service.assignVehicle(driverId: driver.id, vehicleId: chosen);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
      await _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _addDriver() async {
    final name = TextEditingController();
    final phone = TextEditingController();
    final plate = TextEditingController();
    String? vehicle;
    String? error;
    final added = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: const Text('Add a driver'),
          content: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              TextField(key: const ValueKey('add_driver_name'), controller: name, textCapitalization: TextCapitalization.words, decoration: const InputDecoration(labelText: 'Driver name')),
              TextField(key: const ValueKey('add_driver_phone'), controller: phone, keyboardType: TextInputType.phone, maxLength: 14, decoration: const InputDecoration(labelText: 'Driver mobile number', prefixText: '+91 ', counterText: '')),
              DropdownButtonFormField<String>(
                key: const ValueKey('add_driver_vehicle'),
                initialValue: vehicle,
                decoration: const InputDecoration(labelText: 'Vehicle'),
                items: [for (final e in fleetVehicleChoices.entries) DropdownMenuItem(value: e.key, child: Text(e.value))],
                onChanged: (v) => setLocal(() => vehicle = v),
              ),
              TextField(key: const ValueKey('add_driver_plate'), controller: plate, textCapitalization: TextCapitalization.characters, decoration: const InputDecoration(labelText: 'Vehicle number (optional)', hintText: 'TS09EA4589')),
              if (error != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(error!, key: const ValueKey('add_driver_error'), style: const TextStyle(color: Colors.red, fontSize: 12))),
              const SizedBox(height: 8),
              const Text('The driver signs in with this number, uploads their documents, and Vaayu approves them before they can go online.', style: TextStyle(fontSize: 11)),
            ]),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text('Cancel')),
            FilledButton(
              key: const ValueKey('add_driver_save'),
              onPressed: () async {
                final digits = phone.text.replaceAll(RegExp(r'\D'), '');
                final ten = digits.length >= 10 ? digits.substring(digits.length - 10) : '';
                if (name.text.trim().length < 2 || ten.isEmpty || vehicle == null) {
                  setLocal(() => error = 'Enter the name, a 10-digit mobile number and choose a vehicle.');
                  return;
                }
                try {
                  await widget.service.addDriver(name: name.text, phone: ten, vehicleId: vehicle!, vehicleNumber: plate.text.replaceAll(RegExp(r'\s'), '').toUpperCase());
                  if (ctx.mounted) Navigator.of(ctx).pop(true);
                } catch (e) {
                  setLocal(() => error = e.toString());
                }
              },
              child: const Text('Add driver'),
            ),
          ],
        ),
      ),
    );
    name.dispose();
    phone.dispose();
    plate.dispose();
    if (added == true && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Driver added. They can sign in with their mobile number.')));
      await _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).extension<VaayuColors>()!;
    final o = _overview;
    return Scaffold(
      appBar: AppBar(title: const Text('My Fleet')),
      floatingActionButton: (o != null && !_notRegistered)
          ? FloatingActionButton.extended(key: const ValueKey('fleet_add_driver'), onPressed: _addDriver, icon: const Icon(Icons.person_add_alt), label: const Text('Add driver'))
          : null,
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _notRegistered
              ? _registerForm(colors)
          : _error != null && o == null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(mainAxisSize: MainAxisSize.min, children: [
                      Text(_error!, key: const ValueKey('fleet_error'), textAlign: TextAlign.center, style: TextStyle(color: colors.textSecondary)),
                      const SizedBox(height: 12),
                      OutlinedButton(onPressed: _load, child: const Text('Try again')),
                    ]),
                  ),
                )
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(padding: const EdgeInsets.all(16), children: [
                    Row(children: [
                      Expanded(child: Text(o!.companyName, style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: colors.textPrimary))),
                      Chip(label: Text(o.verified ? 'Verified' : 'In review')),
                    ]),
                    const SizedBox(height: 12),
                    Wrap(spacing: 10, runSpacing: 10, children: [
                      _stat(colors, 'Drivers online', '${o.summary.onlineDrivers} / ${o.summary.totalDrivers}'),
                      _stat(colors, 'Vehicles', '${o.summary.totalVehicles}'),
                      _stat(colors, 'Earned today', '₹${o.summary.earningsToday.toStringAsFixed(0)}'),
                      _stat(colors, 'Trips', '${o.summary.totalTrips}'),
                    ]),
                    const SizedBox(height: 18),
                    Text('Drivers', style: TextStyle(fontWeight: FontWeight.w700, color: colors.textPrimary)),
                    const SizedBox(height: 8),
                    if (o.drivers.isEmpty)
                      Text('No drivers are linked to this fleet yet. The Vaayu team links drivers to your fleet.', key: const ValueKey('fleet_no_drivers'), style: TextStyle(color: colors.textSecondary)),
                    for (final d in o.drivers)
                      Card(
                        key: ValueKey('fleet_driver_${d.id}'),
                        child: ListTile(
                          title: Text(d.name),
                          subtitle: Text('${d.vehicleName ?? fleetVehicleChoices[d.vehicleId] ?? d.vehicleId ?? 'Vehicle not assigned'}${d.vehicleNumber != null ? ' • ${d.vehicleNumber}' : ''}\n${d.isOnline ? 'Online' : 'Offline'} • ${d.kycApproved ? 'KYC approved' : 'KYC pending'} • ₹${d.todayEarnings.toStringAsFixed(0)} today'),
                          isThreeLine: true,
                          trailing: TextButton(key: ValueKey('assign_btn_${d.id}'), onPressed: () => _assign(d), child: const Text('Assign')),
                        ),
                      ),
                  ]),
                ),
    );
  }

  Widget _stat(VaayuColors colors, String label, String value) => Container(
        width: 160,
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: colors.surface, borderRadius: BorderRadius.circular(12), border: Border.all(color: colors.border)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: TextStyle(color: colors.textSecondary, fontSize: 12)),
          const SizedBox(height: 4),
          Text(value, style: TextStyle(color: colors.textPrimary, fontSize: 20, fontWeight: FontWeight.w800)),
        ]),
      );
}
