import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../core/network/api_error.dart';
import '../../../domain/profile/profile_service.dart';
import '../../common/widgets/vaayu_button.dart';

/// "My details": name, email, city and how the customer wants to hear from Vaayu.
/// The mobile number is shown but cannot be changed here: it is what the account is signed in with.
class ProfileScreen extends StatefulWidget {
  final ProfileService service;
  const ProfileScreen({super.key, required this.service});

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _city = TextEditingController();
  bool _sms = true;
  bool _whatsapp = false;
  bool _loading = true;
  bool _saving = false;
  String? _error;
  String? _saved;
  String _phone = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _city.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final p = await widget.service.load();
      if (!mounted) return;
      setState(() {
        _name.text = p.name;
        _email.text = p.email;
        _city.text = p.city;
        _sms = p.notifySms;
        _whatsapp = p.notifyWhatsapp;
        _phone = p.phone;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Could not load your details. Check your connection and try again.';
      });
    }
  }

  Future<void> _save() async {
    final name = _name.text.trim();
    final email = _email.text.trim();
    if (name.isEmpty) return setState(() => _error = 'Please enter your name.');
    if (email.isNotEmpty && !RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(email)) {
      return setState(() => _error = 'Please enter a valid email address.');
    }
    if (_city.text.trim().isEmpty) return setState(() => _error = 'Please enter your city.');
    setState(() {
      _saving = true;
      _error = null;
      _saved = null;
    });
    try {
      await widget.service.save(name: name, email: email, city: _city.text, notifySms: _sms, notifyWhatsapp: _whatsapp);
      if (mounted) setState(() => _saved = 'Saved.');
    } catch (e) {
      if (mounted) setState(() => _error = e is ApiException ? e.message : 'Could not save. Please try again.');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    return Scaffold(
      backgroundColor: colors.background,
      appBar: AppBar(title: const Text('My details')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: VaayuSpacing.pagePadding,
              children: [
                TextField(key: const Key('profile_name'), controller: _name, textCapitalization: TextCapitalization.words, decoration: const InputDecoration(labelText: 'Full name')),
                const SizedBox(height: VaayuSpacing.md),
                InputDecorator(
                  decoration: const InputDecoration(labelText: 'Mobile number'),
                  child: Text(_phone.isEmpty ? '-' : _phone, key: const Key('profile_phone')),
                ),
                const SizedBox(height: VaayuSpacing.md),
                TextField(
                  key: const Key('profile_email'),
                  controller: _email,
                  keyboardType: TextInputType.emailAddress,
                  decoration: const InputDecoration(labelText: 'Email', helperText: 'Your sign-in codes are sent here.'),
                ),
                const SizedBox(height: VaayuSpacing.md),
                TextField(key: const Key('profile_city'), controller: _city, textCapitalization: TextCapitalization.words, decoration: const InputDecoration(labelText: 'City')),
                const SizedBox(height: VaayuSpacing.md),
                SwitchListTile(
                  key: const Key('profile_sms'),
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Trip updates by SMS'),
                  value: _sms,
                  onChanged: (v) => setState(() => _sms = v),
                ),
                SwitchListTile(
                  key: const Key('profile_whatsapp'),
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Trip updates on WhatsApp'),
                  value: _whatsapp,
                  onChanged: (v) => setState(() => _whatsapp = v),
                ),
                if (_error != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_error!, key: const Key('profile_error'), style: TextStyle(color: colors.danger))),
                if (_saved != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_saved!, key: const Key('profile_saved'), style: TextStyle(color: colors.success))),
                const SizedBox(height: VaayuSpacing.lg),
                VaayuButton(key: const Key('profile_save'), label: _saving ? 'Saving…' : 'Save', onPressed: _saving ? null : _save),
              ],
            ),
    );
  }
}
