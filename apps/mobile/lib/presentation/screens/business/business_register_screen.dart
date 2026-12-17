import 'package:flutter/material.dart' hide Text;
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/i18n/tr_text.dart';

import '../../../domain/business/business_service.dart';

const businessCategories = ['Retail Store', 'Wholesale / Distributor', 'Restaurant / Food', 'Manufacturing', 'E-commerce seller', 'Construction / Hardware', 'Other'];

/// Register a business on the same mobile number. No second sign-in code is needed.
class BusinessRegisterScreen extends StatefulWidget {
  final BusinessService service;
  final String phone;
  final String? contactName;
  final ValueChanged<BusinessProfile> onRegistered;
  const BusinessRegisterScreen({super.key, required this.service, required this.phone, this.contactName, required this.onRegistered});

  @override
  State<BusinessRegisterScreen> createState() => _BusinessRegisterScreenState();
}

class _BusinessRegisterScreenState extends State<BusinessRegisterScreen> {
  late final _name = TextEditingController();
  late final _contact = TextEditingController(text: widget.contactName ?? '');
  final _email = TextEditingController();
  final _gstin = TextEditingController();
  final _address = TextEditingController();
  String _category = businessCategories.first;
  bool _busy = false;
  String? _error;

  static final _gstShape = RegExp(r'^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$');

  @override
  void dispose() {
    for (final c in [_name, _contact, _email, _gstin, _address]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    final gst = _gstin.text.trim().toUpperCase();
    final email = _email.text.trim();
    String? problem;
    if (_name.text.trim().length < 2) {
      problem = 'Enter your business name.';
    } else if (_contact.text.trim().length < 2) {
      problem = 'Enter the contact person\'s name.';
    } else if (gst.isNotEmpty && !_gstShape.hasMatch(gst)) {
      problem = 'That GST number does not look right. It has 15 letters and digits, for example 36ABCDE1234F1Z5. Leave it empty if you do not have one.';
    } else if (email.isNotEmpty && !RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(email)) {
      problem = 'Enter a valid email address, or leave it empty.';
    }
    if (problem != null) {
      setState(() => _error = problem);
      return;
    }
    setState(() { _busy = true; _error = null; });
    try {
      final p = await widget.service.register(
        phone: widget.phone,
        businessName: _name.text.trim(),
        category: _category,
        contactName: _contact.text.trim(),
        email: email,
        gstin: gst,
        address: _address.text.trim(),
      );
      if (mounted) widget.onRegistered(p);
    } catch (e) {
      if (mounted) setState(() { _busy = false; _error = e.toString(); });
    }
  }

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Set up your business', style: TextStyle(fontFamily: 'Montserrat', fontSize: 18, fontWeight: FontWeight.w800, fontVariations: const [FontVariation('wght', 800)], color: context.vc.textPrimary)),
        const SizedBox(height: 4),
        Text('Uses the same mobile number (${widget.phone}). You can start booking while Vaayu reviews your details.', style: const TextStyle(fontSize: 13, color: Color(0xFF5A6A82))),
        const SizedBox(height: 14),
        TextField(key: const ValueKey('biz_name'), controller: _name, textCapitalization: TextCapitalization.words, decoration: InputDecoration(labelText: 'Business name', filled: true, fillColor: context.vc.surface, border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(16)), borderSide: BorderSide(color: Color(0xFFD5DCE8))))),
        const SizedBox(height: 10),
        DropdownButtonFormField<String>(
          key: const ValueKey('biz_category'),
          initialValue: _category,
          decoration: InputDecoration(labelText: 'Type of business', filled: true, fillColor: context.vc.surface, border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(16)), borderSide: BorderSide(color: Color(0xFFD5DCE8)))),
          items: [for (final c in businessCategories) DropdownMenuItem(value: c, child: Text(c))],
          onChanged: (v) => setState(() => _category = v ?? _category),
        ),
        const SizedBox(height: 10),
        TextField(key: const ValueKey('biz_contact'), controller: _contact, textCapitalization: TextCapitalization.words, decoration: InputDecoration(labelText: 'Contact person', filled: true, fillColor: context.vc.surface, border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(16)), borderSide: BorderSide(color: Color(0xFFD5DCE8))))),
        const SizedBox(height: 10),
        TextField(key: const ValueKey('biz_email'), controller: _email, keyboardType: TextInputType.emailAddress, decoration: InputDecoration(labelText: 'Business email (optional)', filled: true, fillColor: context.vc.surface, border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(16)), borderSide: BorderSide(color: Color(0xFFD5DCE8))))),
        const SizedBox(height: 10),
        TextField(key: const ValueKey('biz_gstin'), controller: _gstin, textCapitalization: TextCapitalization.characters, decoration: InputDecoration(labelText: 'GST number (optional)', filled: true, fillColor: context.vc.surface, border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(16)), borderSide: BorderSide(color: Color(0xFFD5DCE8))))),
        const SizedBox(height: 10),
        TextField(key: const ValueKey('biz_address'), controller: _address, maxLines: 2, decoration: InputDecoration(labelText: 'Business address (optional)', filled: true, fillColor: context.vc.surface, border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(16)), borderSide: BorderSide(color: Color(0xFFD5DCE8))))),
        const SizedBox(height: 12),
        Container(
          key: const ValueKey('biz_reg_fee_note'),
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: Colors.amber.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(10)),
          child: const Text('One-time registration fee: ₹250 (GST included). It is added to your first business booking.', style: TextStyle(fontSize: 13)),
        ),
        if (_error != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text(_error!, key: const ValueKey('biz_error'), style: const TextStyle(color: Colors.redAccent))),
        const SizedBox(height: 14),
        SizedBox(width: double.infinity, child: FilledButton(key: const ValueKey('biz_submit'), onPressed: _busy ? null : _submit, child: Text(_busy ? 'Registering...' : 'Register business'))),
      ]),
    );
  }
}
