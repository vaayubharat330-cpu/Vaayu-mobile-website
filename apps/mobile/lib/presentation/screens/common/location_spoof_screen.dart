import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../domain/maps/location_spoofer.dart';

/// Development tool: make this phone pretend to be somewhere else, or drive along a road, so maps, dispatch
/// and arrival prompts can be tested without leaving the desk. Only reachable in test (development or staging) builds.
class LocationSpoofScreen extends StatefulWidget {
  final LocationSpoofer spoofer;
  const LocationSpoofScreen({super.key, required this.spoofer});

  @override
  State<LocationSpoofScreen> createState() => _LocationSpoofScreenState();
}

class _LocationSpoofScreenState extends State<LocationSpoofScreen> {
  final _lat = TextEditingController();
  final _lng = TextEditingController();
  String? _note;
  SpoofPlace _destination = spoofPlaces[1];
  bool _planning = false;

  LocationSpoofer get s => widget.spoofer;

  @override
  void initState() {
    super.initState();
    s.addListener(_changed);
  }

  @override
  void dispose() {
    s.removeListener(_changed);
    _lat.dispose();
    _lng.dispose();
    super.dispose();
  }

  void _changed() {
    if (mounted) setState(() {});
  }

  void _setCustom() {
    final lat = double.tryParse(_lat.text.trim());
    final lng = double.tryParse(_lng.text.trim());
    if (lat == null || lng == null || lat.abs() > 90 || lng.abs() > 180) {
      setState(() => _note = 'Enter a latitude between -90 and 90 and a longitude between -180 and 180.');
      return;
    }
    s.setFixed(lat, lng, label: 'Custom point');
    setState(() => _note = null);
  }

  Future<void> _drive() async {
    setState(() { _planning = true; _note = null; });
    final message = await s.driveTo(_destination);
    if (mounted) setState(() { _planning = false; _note = message; });
  }

  String get _status {
    if (!s.active) return 'Using the phone\'s real GPS.';
    final cur = s.current!;
    final where = '${cur.lat.toStringAsFixed(5)}, ${cur.lng.toStringAsFixed(5)}';
    if (s.mode == SpoofMode.driving) {
      final km = (s.metersLeft / 1000).toStringAsFixed(1);
      return '${s.label}${s.paused ? ' (paused)' : ''}\n${(s.progress * 100).round()}% done, $km km left at ${s.speedKmh.round()} km/h\n$where';
    }
    return '${s.label}\n$where';
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Location spoofing')),
      body: SingleChildScrollView(padding: const EdgeInsets.all(16), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Card(
          color: s.active ? Colors.amber.withValues(alpha: 0.15) : null,
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(s.active ? 'Pretending to be elsewhere' : 'Not spoofing', style: const TextStyle(fontWeight: FontWeight.w800)),
              const SizedBox(height: 6),
              Text(_status, key: const ValueKey('spoof_status')),
              if (s.active) ...[
                const SizedBox(height: 10),
                Wrap(spacing: 8, children: [
                  if (s.mode == SpoofMode.driving)
                    OutlinedButton(key: const ValueKey('spoof_pause'), onPressed: s.paused ? s.resume : s.pause, child: Text(s.paused ? 'Resume' : 'Pause')),
                  FilledButton(key: const ValueKey('spoof_stop'), onPressed: s.stop, child: const Text('Use real GPS')),
                ]),
              ],
            ]),
          ),
        ),
        if (_note != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_note!, key: const ValueKey('spoof_note'))),
        const SizedBox(height: 16),
        const Text('Jump to a place', style: TextStyle(fontWeight: FontWeight.w700)),
        const SizedBox(height: 6),
        Wrap(spacing: 8, runSpacing: 4, children: [
          for (final p in spoofPlaces)
            ActionChip(key: ValueKey('spoof_place_${p.name}'), label: Text(p.name), onPressed: () => s.setFixed(p.lat, p.lng, label: p.name)),
        ]),
        const SizedBox(height: 16),
        const Text('Or a custom point', style: TextStyle(fontWeight: FontWeight.w700)),
        const SizedBox(height: 6),
        Row(children: [
          Expanded(child: TextField(key: const ValueKey('spoof_lat'), controller: _lat, keyboardType: const TextInputType.numberWithOptions(decimal: true, signed: true), decoration: const InputDecoration(labelText: 'Latitude', border: OutlineInputBorder()))),
          const SizedBox(width: 8),
          Expanded(child: TextField(key: const ValueKey('spoof_lng'), controller: _lng, keyboardType: const TextInputType.numberWithOptions(decimal: true, signed: true), decoration: const InputDecoration(labelText: 'Longitude', border: OutlineInputBorder()))),
        ]),
        const SizedBox(height: 8),
        Align(alignment: Alignment.centerLeft, child: OutlinedButton(key: const ValueKey('spoof_set_custom'), onPressed: _setCustom, child: const Text('Go there'))),
        const SizedBox(height: 16),
        const Text('Drive along the road', style: TextStyle(fontWeight: FontWeight.w700)),
        const SizedBox(height: 4),
        Text(s.active ? 'Starts from the spoofed position and follows the road to the place you pick.' : 'Jump to a starting place first.', style: const TextStyle(fontSize: 12)),
        const SizedBox(height: 8),
        DropdownButtonFormField<SpoofPlace>(
          key: const ValueKey('spoof_destination'),
          initialValue: _destination,
          decoration: const InputDecoration(labelText: 'Drive to', border: OutlineInputBorder()),
          items: [for (final p in spoofPlaces) DropdownMenuItem(value: p, child: Text(p.name))],
          onChanged: (p) => setState(() => _destination = p ?? _destination),
        ),
        const SizedBox(height: 8),
        Wrap(spacing: 8, children: [
          for (final kmh in const [20.0, 40.0, 60.0, 120.0, 300.0])
            ChoiceChip(key: ValueKey('spoof_speed_${kmh.round()}'), label: Text('${kmh.round()} km/h'), selected: s.speedKmh == kmh, onSelected: (_) => s.setSpeed(kmh)),
        ]),
        const SizedBox(height: 4),
        const Text('Use a high speed to finish a long drive quickly.', style: TextStyle(fontSize: 12)),
        const SizedBox(height: 10),
        FilledButton(key: const ValueKey('spoof_drive'), onPressed: s.active && !_planning ? _drive : null, child: Text(_planning ? 'Planning route...' : 'Start driving')),
      ])),
    );
  }
}
