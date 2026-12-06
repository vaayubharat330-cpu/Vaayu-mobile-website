import 'package:flutter/material.dart';

import '../../../core/theme/vaayu_colors.dart';
import '../../../core/theme/vaayu_theme.dart';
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
  bool _loading = true;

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
      setState(() { _error = e.toString(); _loading = false; });
    }
  }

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

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).extension<VaayuColors>()!;
    final o = _overview;
    return Scaffold(
      appBar: AppBar(title: const Text('My Fleet')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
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
                      Text('No drivers are linked to this fleet yet. The VAAYU team links drivers to your fleet.', key: const ValueKey('fleet_no_drivers'), style: TextStyle(color: colors.textSecondary)),
                    for (final d in o.drivers)
                      Card(
                        key: ValueKey('fleet_driver_${d.id}'),
                        child: ListTile(
                          title: Text(d.name),
                          subtitle: Text('${d.vehicleName ?? d.vehicleId ?? 'Vehicle not assigned'}${d.vehicleNumber != null ? ' • ${d.vehicleNumber}' : ''}\n${d.isOnline ? 'Online' : 'Offline'} • ${d.kycApproved ? 'KYC approved' : 'KYC pending'} • ₹${d.todayEarnings.toStringAsFixed(0)} today'),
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
