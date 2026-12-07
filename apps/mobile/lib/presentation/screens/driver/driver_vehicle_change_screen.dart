import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../domain/fleet/fleet_service.dart' show fleetVehicleChoices;
import '../../../domain/support/support_service.dart';

/// Ask Vaayu to change the vehicle, number plate or area of work. A vehicle change needs new documents and a check,
/// so it goes to the team as a request instead of changing straight away.
class DriverVehicleChangeScreen extends StatefulWidget {
  final SupportService service;
  const DriverVehicleChangeScreen({super.key, required this.service});

  @override
  State<DriverVehicleChangeScreen> createState() => _DriverVehicleChangeScreenState();
}

class _DriverVehicleChangeScreenState extends State<DriverVehicleChangeScreen> {
  String? _vehicle;
  final _plate = TextEditingController();
  final _area = TextEditingController();
  final _note = TextEditingController();
  bool _sending = false;
  String? _error;

  @override
  void dispose() {
    _plate.dispose();
    _area.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final plate = _plate.text.replaceAll(RegExp(r'\s'), '').toUpperCase();
    if (_vehicle == null && plate.isEmpty && _area.text.trim().isEmpty) {
      setState(() => _error = 'Choose a new vehicle, enter a new number plate, or a new area.');
      return;
    }
    if (plate.isNotEmpty && !RegExp(r'^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$').hasMatch(plate)) {
      setState(() => _error = 'Enter a valid vehicle number, for example TS09EA4589.');
      return;
    }
    setState(() { _sending = true; _error = null; });
    final lines = [
      if (_vehicle != null) 'New vehicle: ${fleetVehicleChoices[_vehicle]}',
      if (plate.isNotEmpty) 'New number plate: $plate',
      if (_area.text.trim().isNotEmpty) 'New area: ${_area.text.trim()}',
      if (_note.text.trim().isNotEmpty) 'Note: ${_note.text.trim()}',
    ];
    try {
      await widget.service.createTicket(topic: 'Vehicle or documents', subject: 'Change vehicle or area', description: lines.join('\n'));
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Request sent. The Vaayu team will ask for the new documents and reply under Help & support.')));
      Navigator.of(context).pop();
    } catch (e) {
      if (mounted) setState(() { _sending = false; _error = e.toString().replaceFirst('Exception: ', ''); });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Change vehicle or area')),
      body: ListView(padding: const EdgeInsets.all(20), children: [
        const Text('Changing your vehicle needs new documents and a check, so this sends a request to the Vaayu team. Keep using your current vehicle until they confirm.'),
        const SizedBox(height: 16),
        DropdownButtonFormField<String>(
          key: const Key('vehicle_change_type'),
          initialValue: _vehicle,
          decoration: const InputDecoration(labelText: 'New vehicle (optional)'),
          items: [for (final e in fleetVehicleChoices.entries) DropdownMenuItem(value: e.key, child: Text(e.value))],
          onChanged: (v) => setState(() => _vehicle = v),
        ),
        const SizedBox(height: 12),
        TextField(key: const Key('vehicle_change_plate'), controller: _plate, textCapitalization: TextCapitalization.characters, decoration: const InputDecoration(labelText: 'New number plate (optional)')),
        const SizedBox(height: 12),
        TextField(key: const Key('vehicle_change_area'), controller: _area, decoration: const InputDecoration(labelText: 'New area of work (optional)')),
        const SizedBox(height: 12),
        TextField(key: const Key('vehicle_change_note'), controller: _note, maxLines: 3, decoration: const InputDecoration(labelText: 'Anything else (optional)')),
        if (_error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_error!, key: const Key('vehicle_change_error'), style: const TextStyle(color: Colors.red))),
        const SizedBox(height: 16),
        FilledButton(key: const Key('vehicle_change_send'), onPressed: _sending ? null : _send, child: Text(_sending ? 'Sending...' : 'Send request')),
      ]),
    );
  }
}
