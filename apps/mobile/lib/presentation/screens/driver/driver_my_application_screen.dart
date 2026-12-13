import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/app_language.dart';
import '../../../core/i18n/tr_text.dart';
import '../../../core/network/api_client.dart';
import '../../../core/theme/vaayu_colors.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';

/// Where the driver's application stands, the messages Vaayu has sent, and the two personal details the
/// background check needs (date of birth and one emergency contact). Nothing else is asked.
class DriverMyApplicationScreen extends StatefulWidget {
  final ApiClient apiClient;
  final String driverId;
  const DriverMyApplicationScreen({super.key, required this.apiClient, required this.driverId});

  @override
  State<DriverMyApplicationScreen> createState() => _DriverMyApplicationScreenState();
}

class _DriverMyApplicationScreenState extends State<DriverMyApplicationScreen> {
  final _dob = TextEditingController();
  final _contactName = TextEditingController();
  final _contactPhone = TextEditingController();
  bool _loading = true;
  bool _saving = false;
  String? _error;
  String? _saved;
  String _status = '';
  List<Map<String, dynamic>> _messages = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _dob.dispose();
    _contactName.dispose();
    _contactPhone.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final r = await widget.apiClient.get('/api/driver/messages', queryParameters: {'driver_id': widget.driverId});
    if (!mounted) return;
    final data = r.data is Map ? Map<String, dynamic>.from(r.data as Map) : <String, dynamic>{};
    setState(() {
      _loading = false;
      _status = (data['status'] ?? '').toString();
      _messages = ((data['messages'] as List?) ?? const []).map((m) => Map<String, dynamic>.from(m as Map)).toList();
      if (!r.isSuccess) _error = tr('Could not load. Pull down to try again.');
    });
  }

  Future<void> _save() async {
    setState(() { _saving = true; _error = null; _saved = null; });
    final r = await widget.apiClient.post('/api/documents/personal-details', body: {
      'driver_id': widget.driverId,
      'date_of_birth': _dob.text.trim(),
      'emergency_contact': {'name': _contactName.text.trim(), 'phone': _contactPhone.text.trim()},
    });
    if (!mounted) return;
    final data = r.data is Map ? Map<String, dynamic>.from(r.data as Map) : <String, dynamic>{};
    setState(() {
      _saving = false;
      if (r.isSuccess) {
        _saved = tr('Saved. Thank you.');
      } else {
        _error = (data['error'] ?? tr('Could not save. Check the details and try again.')).toString();
      }
    });
  }

  String _statusLine() {
    switch (_status) {
      case 'APPLIED': return tr('Application started');
      case 'DOCUMENTS_IN': return tr('Documents received');
      case 'NEEDS_ATTENTION': return tr('A document needs to be taken again');
      case 'POLICE_PENDING': return tr('Documents verified. Police check is next');
      case 'POLICE_SUBMITTED': return tr('Police check in progress');
      case 'CLEARED': return tr('Police check cleared');
      case 'ACTIVE': return tr('You are approved');
      case 'ADVERSE': return tr('Not approved');
      default: return tr('Not started');
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    return Scaffold(
      appBar: AppBar(title: const Text('My application')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(padding: const EdgeInsets.all(VaayuSpacing.md), children: [
                Card(
                  color: colors.surface,
                  child: Padding(
                    padding: const EdgeInsets.all(VaayuSpacing.md),
                    child: Text(_statusLine(), key: const ValueKey('app_status'), style: Theme.of(context).textTheme.titleMedium),
                  ),
                ),
                const SizedBox(height: VaayuSpacing.md),
                Text('Two details for the background check', style: Theme.of(context).textTheme.titleSmall),
                const SizedBox(height: VaayuSpacing.sm),
                TextField(key: const ValueKey('app_dob'), controller: _dob, keyboardType: TextInputType.datetime, decoration: const InputDecoration(labelText: 'Date of birth (YYYY-MM-DD)')),
                const SizedBox(height: VaayuSpacing.sm),
                TextField(key: const ValueKey('app_contact_name'), controller: _contactName, decoration: const InputDecoration(labelText: 'Emergency contact name')),
                const SizedBox(height: VaayuSpacing.sm),
                TextField(key: const ValueKey('app_contact_phone'), controller: _contactPhone, keyboardType: TextInputType.phone, maxLength: 10, decoration: const InputDecoration(labelText: 'Emergency contact phone (10 digits)', counterText: '')),
                if (_error != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_error!, key: const ValueKey('app_error'), style: TextStyle(color: colors.danger))),
                if (_saved != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_saved!, key: const ValueKey('app_saved'))),
                const SizedBox(height: VaayuSpacing.sm),
                FilledButton(key: const ValueKey('app_save'), style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)), onPressed: _saving ? null : _save, child: const Text('Save')),
                const SizedBox(height: VaayuSpacing.lg),
                Text('Messages from Vaayu', style: Theme.of(context).textTheme.titleSmall),
                const SizedBox(height: VaayuSpacing.sm),
                if (_messages.isEmpty) const Text('No messages yet.'),
                ..._messages.map((m) => Card(color: colors.surface, child: Padding(padding: const EdgeInsets.all(VaayuSpacing.md), child: Text((m['text'] ?? '').toString())))),
              ]),
            ),
    );
  }
}
