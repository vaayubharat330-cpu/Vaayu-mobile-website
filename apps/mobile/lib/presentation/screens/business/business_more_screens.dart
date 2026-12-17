import 'package:flutter/material.dart' hide Text;
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/i18n/tr_text.dart';

import '../../../domain/business/business_service.dart';
import '../../../domain/customer/customer_models.dart';
import '../../../domain/fleet/fleet_service.dart' show fleetVehicleChoices;
import '../customer/address_search_sheet.dart';
import 'business_overview_screen.dart' show rupees;

/// "More" in Business mode: scheduled deliveries, team, wallet, own vehicles, GST files, business details.
class BusinessMoreScreen extends StatelessWidget {
  final BusinessService service;
  final Future<List<PlaceResult>> Function(String) search;
  final Future<PlaceResult?> Function(double, double)? addressAt;
  final Future<(double, double)> Function()? myPosition;
  const BusinessMoreScreen({super.key, required this.service, required this.search, this.addressAt, this.myPosition});

  void _go(BuildContext c, Widget w) => Navigator.of(c).push(MaterialPageRoute(builder: (_) => w));

  @override
  Widget build(BuildContext context) {
    return Scaffold(appBar: AppBar(title: const Text('Manage your business')), body: ListView(padding: const EdgeInsets.all(16), children: [
      ListTile(key: const ValueKey('biz_open_schedules'), leading: const Icon(Icons.event_repeat), title: const Text('Scheduled deliveries'), subtitle: const Text('Daily or weekly pickups that dispatch by themselves'), trailing: const Icon(Icons.chevron_right), onTap: () => _go(context, BusinessSchedulesScreen(service: service, search: search, addressAt: addressAt, myPosition: myPosition))),
      ListTile(key: const ValueKey('biz_open_team'), leading: const Icon(Icons.groups_outlined), title: const Text('Team'), subtitle: const Text('Store managers and billing staff'), trailing: const Icon(Icons.chevron_right), onTap: () => _go(context, BusinessTeamScreen(service: service))),
      ListTile(key: const ValueKey('biz_open_details'), leading: const Icon(Icons.business_outlined), title: const Text('Business details'), subtitle: const Text('Name, GST, address'), trailing: const Icon(Icons.chevron_right), onTap: () => _go(context, BusinessDetailsScreen(service: service))),
    ]));
  }
}

class BusinessDetailsScreen extends StatelessWidget {
  final BusinessService service;
  const BusinessDetailsScreen({super.key, required this.service});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Business details')),
      body: FutureBuilder<BusinessProfile>(
        future: service.profile(),
        builder: (context, snap) {
          if (snap.connectionState != ConnectionState.done) return const Center(child: CircularProgressIndicator());
          if (snap.hasError) return Center(child: Text('${snap.error}'));
          final p = snap.data!;
          Widget row(String k, String? v) => ListTile(dense: true, title: Text(k, style: const TextStyle(fontSize: 12)), subtitle: Text(v == null || v.isEmpty ? 'Not added' : v, style: const TextStyle(fontSize: 15)));
          return ListView(children: [
            row('Business name', p.businessName),
            row('Type', p.category),
            row('Contact person', p.contactName),
            row('Mobile', p.phone),
            row('Email', p.email),
            row('GST number', p.gstin),
            row('Address', p.address),
            row('Status', p.verified ? 'Verified' : p.rejected ? 'Not approved' : 'In review'),
            row('Wallet balance', rupees(p.walletBalance)),
          ]);
        },
      ),
    );
  }
}

const _days = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

class BusinessSchedulesScreen extends StatefulWidget {
  final BusinessService service;
  final Future<List<PlaceResult>> Function(String) search;
  final Future<PlaceResult?> Function(double, double)? addressAt;
  final Future<(double, double)> Function()? myPosition;
  const BusinessSchedulesScreen({super.key, required this.service, required this.search, this.addressAt, this.myPosition});
  @override
  State<BusinessSchedulesScreen> createState() => _BusinessSchedulesScreenState();
}

class _BusinessSchedulesScreenState extends State<BusinessSchedulesScreen> {
  List<BusinessSchedule>? _items;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final s = await widget.service.schedules();
      if (mounted) setState(() { _items = s; _error = null; });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  Future<void> _cancel(BusinessSchedule s) async {
    try {
      await widget.service.cancelSchedule(s.id);
      await _load();
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _create() async {
    final created = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => _NewScheduleScreen(service: widget.service, search: widget.search, addressAt: widget.addressAt, myPosition: widget.myPosition)));
    if (created == true) await _load();
  }

  @override
  Widget build(BuildContext context) {
    final items = _items?.where((s) => s.active).toList();
    return Scaffold(
      appBar: AppBar(title: const Text('Scheduled deliveries')),
      floatingActionButton: FloatingActionButton.extended(key: const ValueKey('biz_new_schedule'), onPressed: _create, icon: const Icon(Icons.add), label: const Text('New schedule')),
      body: _error != null
          ? Center(child: Text(_error!))
          : items == null
              ? const Center(child: CircularProgressIndicator())
              : items.isEmpty
                  ? const Center(child: Padding(padding: EdgeInsets.all(24), child: Text('No schedules yet. Create one for deliveries that repeat, like a daily restock.', key: ValueKey('biz_no_schedules'), textAlign: TextAlign.center)))
                  : ListView(padding: const EdgeInsets.fromLTRB(16, 16, 16, 90), children: [
                      for (final s in items)
                        Card(
                          key: ValueKey('schedule_${s.id}'),
                          child: ListTile(
                            title: Text('${s.pickupAddress ?? 'Pickup'} → ${s.dropAddress ?? 'Drop'}', maxLines: 2, overflow: TextOverflow.ellipsis),
                            subtitle: Text('${s.type == 'ONE_TIME' ? 'Once on ${s.futureDate ?? ''}' : s.days.join(', ')} at ${s.timeOfDay}\n${s.vehicleName ?? ''}'),
                            isThreeLine: true,
                            trailing: TextButton(key: ValueKey('cancel_${s.id}'), onPressed: () => _cancel(s), child: const Text('Cancel')),
                          ),
                        ),
                    ]),
    );
  }
}

class _NewScheduleScreen extends StatefulWidget {
  final BusinessService service;
  final Future<List<PlaceResult>> Function(String) search;
  final Future<PlaceResult?> Function(double, double)? addressAt;
  final Future<(double, double)> Function()? myPosition;
  const _NewScheduleScreen({required this.service, required this.search, this.addressAt, this.myPosition});
  @override
  State<_NewScheduleScreen> createState() => _NewScheduleScreenState();
}

class _NewScheduleScreenState extends State<_NewScheduleScreen> {
  bool _recurring = true;
  final Set<String> _selectedDays = {'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'};
  TimeOfDay _time = const TimeOfDay(hour: 8, minute: 0);
  DateTime? _date;
  String _vehicle = 'v_ace';
  PlaceResult? _pickup, _drop;
  final _goods = TextEditingController(text: 'Commercial goods');
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _goods.dispose();
    super.dispose();
  }

  Future<PlaceResult?> _pick(String title) => AddressSearchSheet.show(context, title: title, search: widget.search, addressAt: widget.addressAt, myPosition: widget.myPosition);

  String get _hhmm => '${_time.hour.toString().padLeft(2, '0')}:${_time.minute.toString().padLeft(2, '0')}';

  Future<void> _save() async {
    String? problem;
    if (_pickup == null || _drop == null) {
      problem = 'Choose both the pickup and the drop address.';
    } else if (_recurring && _selectedDays.isEmpty) {
      problem = 'Choose at least one day.';
    } else if (!_recurring && _date == null) {
      problem = 'Choose the date.';
    }
    if (problem != null) {
      setState(() => _error = problem);
      return;
    }
    setState(() { _busy = true; _error = null; });
    try {
      final d = _date;
      await widget.service.createSchedule(
        type: _recurring ? 'RECURRING' : 'ONE_TIME',
        timeOfDay: _hhmm,
        days: _recurring ? _days.where(_selectedDays.contains).toList() : const [],
        // A repeating schedule starts today; a one-time one runs on its date.
        futureDate: _recurring ? DateTime.now().toIso8601String().substring(0, 10) : d!.toIso8601String().substring(0, 10),
        vehicleId: _vehicle,
        vehicleName: fleetVehicleChoices[_vehicle]!,
        pickup: _pickup!,
        drop: _drop!,
        itemDescription: _goods.text.trim().isEmpty ? 'Commercial goods' : _goods.text.trim(),
      );
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) setState(() { _busy = false; _error = e.toString(); });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('New schedule')),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SegmentedButton<bool>(
            key: const ValueKey('sched_kind'),
            segments: const [ButtonSegment(value: true, label: FittedBox(fit: BoxFit.scaleDown, child: Text('Repeats', maxLines: 1, softWrap: false))), ButtonSegment(value: false, label: FittedBox(fit: BoxFit.scaleDown, child: Text('One time', maxLines: 1, softWrap: false)))],
            selected: {_recurring},
            onSelectionChanged: (s) => setState(() => _recurring = s.first),
          ),
          const SizedBox(height: 12),
          if (_recurring)
            Wrap(spacing: 6, children: [
              for (final d in _days) FilterChip(key: ValueKey('day_$d'), label: Text(d), selected: _selectedDays.contains(d), onSelected: (on) => setState(() => on ? _selectedDays.add(d) : _selectedDays.remove(d))),
            ])
          else
            OutlinedButton.icon(
              key: const ValueKey('sched_date'),
              icon: const Icon(Icons.calendar_today, size: 18),
              label: Text(_date == null ? 'Choose the date' : _date!.toIso8601String().substring(0, 10)),
              onPressed: () async {
                final now = DateTime.now();
                final picked = await showDatePicker(context: context, initialDate: now, firstDate: now, lastDate: now.add(const Duration(days: 365)));
                if (picked != null) setState(() => _date = picked);
              },
            ),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            key: const ValueKey('sched_time'),
            icon: const Icon(Icons.schedule, size: 18),
            label: Text('Dispatch at $_hhmm'),
            onPressed: () async {
              final t = await showTimePicker(context: context, initialTime: _time);
              if (t != null) setState(() => _time = t);
            },
          ),
          const SizedBox(height: 8),
          OutlinedButton.icon(key: const ValueKey('sched_pickup'), icon: const Icon(Icons.trip_origin), label: Text(_pickup == null ? 'Choose pickup' : _pickup!.title), onPressed: () async { final p = await _pick('Pickup'); if (p != null) setState(() => _pickup = p); }),
          const SizedBox(height: 8),
          OutlinedButton.icon(key: const ValueKey('sched_drop'), icon: const Icon(Icons.place_outlined), label: Text(_drop == null ? 'Choose drop' : _drop!.title), onPressed: () async { final p = await _pick('Drop'); if (p != null) setState(() => _drop = p); }),
          const SizedBox(height: 8),
          DropdownButtonFormField<String>(
            initialValue: _vehicle,
            decoration: InputDecoration(labelText: 'Vehicle', filled: true, fillColor: context.vc.surface, border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(16)), borderSide: BorderSide(color: Color(0xFFD5DCE8)))),
            items: [for (final e in fleetVehicleChoices.entries) DropdownMenuItem(value: e.key, child: Text(e.value))],
            onChanged: (v) => setState(() => _vehicle = v ?? _vehicle),
          ),
          const SizedBox(height: 8),
          TextField(controller: _goods, decoration: InputDecoration(labelText: 'What is being sent', filled: true, fillColor: context.vc.surface, border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(16)), borderSide: BorderSide(color: Color(0xFFD5DCE8))))),
          if (_error != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text(_error!, key: const ValueKey('sched_error'), style: const TextStyle(color: Colors.redAccent))),
          const SizedBox(height: 14),
          SizedBox(width: double.infinity, child: FilledButton(key: const ValueKey('sched_save'), onPressed: _busy ? null : _save, child: Text(_busy ? 'Saving...' : 'Save schedule'))),
        ]),
      ),
    );
  }
}

class BusinessTeamScreen extends StatefulWidget {
  final BusinessService service;
  const BusinessTeamScreen({super.key, required this.service});
  @override
  State<BusinessTeamScreen> createState() => _BusinessTeamScreenState();
}

class _BusinessTeamScreenState extends State<BusinessTeamScreen> {
  List<StaffMember>? _staff;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final s = await widget.service.staff();
      if (mounted) setState(() { _staff = s; _error = null; });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  Future<void> _add() async {
    final name = TextEditingController();
    final phone = TextEditingController();
    final branch = TextEditingController();
    var role = 'STORE_MANAGER';
    String? error;
    var busy = false;
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) => Padding(
          padding: EdgeInsets.fromLTRB(20, 4, 20, MediaQuery.of(ctx).viewInsets.bottom + 20),
          child: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Add a team member', style: TextStyle(fontFamily: 'Montserrat', fontSize: 18, fontWeight: FontWeight.w800, fontVariations: const [FontVariation('wght', 800)], color: context.vc.textPrimary)),
              const SizedBox(height: 10),
              TextField(key: const ValueKey('staff_name'), controller: name, textCapitalization: TextCapitalization.words, decoration: InputDecoration(labelText: 'Name', filled: true, fillColor: context.vc.surface, border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(16)), borderSide: BorderSide(color: Color(0xFFD5DCE8))))),
              const SizedBox(height: 8),
              TextField(key: const ValueKey('staff_phone'), controller: phone, keyboardType: TextInputType.phone, decoration: InputDecoration(labelText: 'Mobile number', filled: true, fillColor: context.vc.surface, border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(16)), borderSide: BorderSide(color: Color(0xFFD5DCE8))))),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                initialValue: role,
                decoration: InputDecoration(labelText: 'Role', filled: true, fillColor: context.vc.surface, border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(16)), borderSide: BorderSide(color: Color(0xFFD5DCE8)))),
                items: [for (final e in staffRoles.entries) DropdownMenuItem(value: e.key, child: Text(e.value))],
                onChanged: (v) => setSheet(() => role = v ?? role),
              ),
              const SizedBox(height: 8),
              TextField(controller: branch, decoration: InputDecoration(labelText: 'Branch (optional)', filled: true, fillColor: context.vc.surface, border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(16)), borderSide: BorderSide(color: Color(0xFFD5DCE8))))),
              if (error != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(error!, key: const ValueKey('staff_error'), style: const TextStyle(color: Colors.redAccent))),
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  key: const ValueKey('staff_save'),
                  onPressed: busy
                      ? null
                      : () async {
                          if (name.text.trim().length < 2 || phone.text.replaceAll(RegExp(r'\D'), '').length < 10) {
                            setSheet(() => error = 'Enter a name and a 10-digit mobile number.');
                            return;
                          }
                          setSheet(() { busy = true; error = null; });
                          try {
                            await widget.service.addStaff(name: name.text.trim(), phone: phone.text.replaceAll(RegExp(r'\D'), ''), role: role, branch: branch.text.trim());
                            if (ctx.mounted) Navigator.of(ctx).pop();
                          } catch (e) {
                            setSheet(() { busy = false; error = e.toString(); });
                          }
                        },
                  child: Text(busy ? 'Adding...' : 'Add'),
                ),
              ),
            ]),
          ),
        ),
      ),
    );
    name.dispose();
    phone.dispose();
    branch.dispose();
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final staff = _staff;
    return Scaffold(
      appBar: AppBar(title: const Text('Team')),
      floatingActionButton: FloatingActionButton.extended(key: const ValueKey('biz_add_staff'), onPressed: _add, icon: const Icon(Icons.person_add_alt_1), label: const Text('Add member')),
      body: _error != null
          ? Center(child: Text(_error!))
          : staff == null
              ? const Center(child: CircularProgressIndicator())
              : staff.isEmpty
                  ? const Center(child: Padding(padding: EdgeInsets.all(24), child: Text('No team members yet.', key: ValueKey('biz_no_staff'))))
                  : ListView(padding: const EdgeInsets.fromLTRB(16, 16, 16, 90), children: [
                      for (final m in staff) Card(key: ValueKey('staff_${m.id}'), child: ListTile(title: Text(m.name), subtitle: Text('${staffRoles[m.role] ?? m.role} · ${m.branch}\n${m.phone}'), isThreeLine: true)),
                    ]),
    );
  }
}
