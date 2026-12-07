import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import '../../../core/network/api_client.dart';
import '../../../domain/driver/driver_application_service.dart';
import 'photo_capture_screen.dart';

typedef PhotoTaker = Future<String?> Function(BuildContext context, String title, bool selfie);

/// Apply to drive with Vaayu: details, vehicle, four photos, phone code, then "waiting for approval".
/// Same steps and server checks as the web driver page.
class DriverApplicationScreen extends StatefulWidget {
  final ApiClient apiClient;
  final String initialPhone;
  final PhotoTaker? takePhoto;

  const DriverApplicationScreen({super.key, required this.apiClient, this.initialPhone = '', this.takePhoto});

  @override
  State<DriverApplicationScreen> createState() => _DriverApplicationScreenState();
}

enum _Step { details, vehicle, photos, verify, done }

class _DriverApplicationScreenState extends State<DriverApplicationScreen> {
  late final DriverApplicationService _service = DriverApplicationService(widget.apiClient);
  final DriverApplication _app = DriverApplication();
  _Step _step = _Step.details;
  String? _error;
  bool _busy = false;
  String? _progress;

  List<Map<String, dynamic>> _vehicles = const [];
  bool _vehiclesLoading = true;

  final _name = TextEditingController();
  final _phone = TextEditingController();
  final _email = TextEditingController();
  final _city = TextEditingController(text: 'Hyderabad');
  final _licence = TextEditingController();
  final _plate = TextEditingController();
  final _rcOwner = TextEditingController();
  final _code = TextEditingController();
  final _referral = TextEditingController();

  String? _sentTo;
  String? _verificationId;
  String? _reference;

  @override
  void initState() {
    super.initState();
    _phone.text = widget.initialPhone;
    _loadVehicles();
  }

  @override
  void dispose() {
    for (final c in [_name, _phone, _email, _city, _licence, _plate, _rcOwner, _code, _referral]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _loadVehicles() async {
    final response = await widget.apiClient.get('/api/vehicles');
    if (!mounted) return;
    final list = response.data is Map ? (response.data as Map)['vehicles'] : null;
    setState(() {
      _vehiclesLoading = false;
      _vehicles = list is List ? list.whereType<Map>().map((m) => Map<String, dynamic>.from(m)).toList() : const [];
      if (_vehicles.isEmpty) _error = 'Could not load vehicle types. Check your connection and reopen this screen.';
    });
  }

  void _go(_Step step) => setState(() {
        _error = null;
        _step = step;
      });

  void _fail(String message) => setState(() => _error = message);

  void _continueFromDetails() {
    final phone = DriverApplicationService.cleanPhone(_phone.text);
    final email = _email.text.trim();
    if (_name.text.trim().length < 2) return _fail('Enter your full name as on your driving licence.');
    if (phone == null) return _fail('Enter a valid 10-digit mobile number.');
    if (!RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(email)) return _fail('Enter your email address. We send your verification code there.');
    if (_app.vehicleId.isEmpty) return _fail('Choose the vehicle you will drive.');
    if (_licence.text.trim().length < 8) return _fail('Enter a valid driving licence number.');
    _app
      ..name = _name.text.trim()
      ..phone = phone
      ..email = email
      ..city = _city.text.trim().isEmpty ? 'Hyderabad' : _city.text.trim()
      ..licenseNumber = _licence.text.trim().toUpperCase()
      ..referralCode = _referral.text.trim().toUpperCase();
    _go(_Step.vehicle);
  }

  void _continueFromVehicle() {
    if (!DriverApplicationService.validVehicleNumber(_plate.text)) {
      return _fail('Enter the vehicle number as on the RC, for example TS09EA4589.');
    }
    if (!_app.ownVehicle) {
      if (_rcOwner.text.trim().length < 2) return _fail('Enter the vehicle owner\'s name as printed on the RC.');
      if (!_app.ownerConsent) return _fail('Confirm that the owner allows you to drive this vehicle for Vaayu.');
    }
    _app
      ..vehicleNumber = _plate.text.replaceAll(RegExp(r'\s'), '').toUpperCase()
      ..rcOwnerName = _rcOwner.text.trim();
    _go(_Step.photos);
  }

  Future<void> _takePhoto(String key) async {
    final selfie = key == 'driver_selfie';
    final title = driverApplicationPhotos[key]!;
    final taker = widget.takePhoto ?? (ctx, t, s) => PhotoCaptureScreen.open(ctx, title: t, selfie: s);
    final uri = await taker(context, title, selfie);
    if (uri != null && mounted) {
      setState(() {
        _app.photos[key] = uri;
        _error = null;
      });
    }
  }

  Future<void> _continueFromPhotos() async {
    final missing = _app.missingPhotos;
    if (missing.isNotEmpty) {
      return _fail('Add these photos first: ${missing.map((k) => driverApplicationPhotos[k]).join(', ')}.');
    }
    await _sendCode();
    if (_sentTo != null && mounted) _go(_Step.verify);
  }

  Future<void> _sendCode() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final to = await _service.sendCode(_app);
      if (mounted) setState(() => _sentTo = to);
    } catch (e) {
      if (mounted) _fail(e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _verifyAndSubmit() async {
    final code = _code.text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(code) && _verificationId == null) return _fail('Enter the 6-digit code.');
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      // A code works once: if a photo or the filing fails after it was accepted, retry with the same verification.
      _verificationId ??= await _service.verifyPhone(_app.phone, code);
      final keys = driverApplicationPhotos.keys.toList();
      for (var i = 0; i < keys.length; i++) {
        if (mounted) setState(() => _progress = 'Sending photos... ${i + 1} of ${keys.length}');
        await _service.uploadPhoto(_app.phone, _verificationId!, keys[i], _app.photos[keys[i]]!);
      }
      if (mounted) setState(() => _progress = 'Submitting your application...');
      final reference = await _service.submit(_app, _verificationId!);
      if (!mounted) return;
      setState(() {
        _reference = reference;
        _progress = null;
      });
      _go(_Step.done);
    } catch (e) {
      final message = e.toString();
      // An expired or refused verification needs a new code.
      if (message.contains('Verify your mobile number')) _verificationId = null;
      if (mounted) {
        setState(() => _progress = null);
        _fail(message);
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final titles = {
      _Step.details: 'Apply to drive (1 of 4)',
      _Step.vehicle: 'Your vehicle (2 of 4)',
      _Step.photos: 'Photos (3 of 4)',
      _Step.verify: 'Verify your number (4 of 4)',
      _Step.done: 'Application sent',
    };
    final back = {
      _Step.vehicle: _Step.details,
      _Step.photos: _Step.vehicle,
      _Step.verify: _Step.photos,
    }[_step];
    return PopScope(
      canPop: back == null && !_busy,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && back != null && !_busy) _go(back);
      },
      child: Scaffold(
        appBar: AppBar(title: Text(titles[_step]!)),
        body: SafeArea(
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              ..._body(),
              if (_progress != null) ...[const SizedBox(height: 12), Text(_progress!, key: const Key('apply_progress'))],
              if (_error != null) ...[
                const SizedBox(height: 12),
                Text(_error!, key: const Key('apply_error'), style: TextStyle(color: Theme.of(context).colorScheme.error)),
              ],
            ],
          ),
        ),
      ),
    );
  }

  List<Widget> _body() {
    switch (_step) {
      case _Step.details:
        return [
          const Text('Tell us about you. An admin checks every application before you can take orders.'),
          const SizedBox(height: 12),
          TextField(key: const Key('apply_name'), controller: _name, textCapitalization: TextCapitalization.words,
              decoration: const InputDecoration(labelText: 'Full name (as on driving licence)')),
          TextField(key: const Key('apply_phone'), controller: _phone, keyboardType: TextInputType.phone,
              decoration: const InputDecoration(labelText: 'Mobile number', prefixText: '+91 ')),
          TextField(key: const Key('apply_email'), controller: _email, keyboardType: TextInputType.emailAddress,
              decoration: const InputDecoration(labelText: 'Email address', helperText: 'Your verification code is sent here.')),
          TextField(key: const Key('apply_city'), controller: _city, decoration: const InputDecoration(labelText: 'City')),
          const SizedBox(height: 8),
          if (_vehiclesLoading)
            const LinearProgressIndicator()
          else
            DropdownButtonFormField<String>(
              key: const Key('apply_vehicle'),
              initialValue: _app.vehicleId.isEmpty ? null : _app.vehicleId,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'Vehicle you will drive'),
              items: _vehicles
                  .map((v) => DropdownMenuItem<String>(
                        value: v['id'].toString(),
                        child: Text('${v['name']} (up to ${v['capacityKg']} kg)', overflow: TextOverflow.ellipsis),
                      ))
                  .toList(),
              onChanged: (v) => setState(() => _app.vehicleId = v ?? ''),
            ),
          TextField(key: const Key('apply_licence'), controller: _licence, textCapitalization: TextCapitalization.characters,
              decoration: const InputDecoration(labelText: 'Driving licence number')),
          const SizedBox(height: 12),
          TextField(key: const Key('apply_referral'), controller: _referral, textCapitalization: TextCapitalization.characters, maxLength: 8,
              decoration: const InputDecoration(labelText: 'Referral code (optional)', hintText: 'From a Vaayu driver who told you about us', counterText: '')),
          const SizedBox(height: 16),
          FilledButton(key: const Key('apply_continue'), onPressed: _continueFromDetails, child: const Text('Continue')),
        ];
      case _Step.vehicle:
        return [
          TextField(key: const Key('apply_plate'), controller: _plate, textCapitalization: TextCapitalization.characters,
              decoration: const InputDecoration(labelText: 'Vehicle number', hintText: 'TS09EA4589')),
          const SizedBox(height: 12),
          const Text('Who owns this vehicle?'),
          Wrap(spacing: 8, children: [
            ChoiceChip(
              key: const Key('apply_owner_self'),
              label: const Text('I own it'),
              selected: _app.ownVehicle,
              onSelected: (_) => setState(() => _app.ownVehicle = true),
            ),
            ChoiceChip(
              key: const Key('apply_owner_other'),
              label: const Text('Someone else owns it'),
              selected: !_app.ownVehicle,
              onSelected: (_) => setState(() => _app.ownVehicle = false),
            ),
          ]),
          if (!_app.ownVehicle) ...[
            TextField(key: const Key('apply_rc_owner'), controller: _rcOwner, textCapitalization: TextCapitalization.words,
                decoration: const InputDecoration(labelText: 'Owner name (as on RC)')),
            CheckboxListTile(
              key: const Key('apply_owner_consent'),
              value: _app.ownerConsent,
              onChanged: (v) => setState(() => _app.ownerConsent = v ?? false),
              title: const Text('The owner allows me to drive this vehicle for Vaayu'),
              controlAffinity: ListTileControlAffinity.leading,
            ),
          ],
          const SizedBox(height: 16),
          FilledButton(key: const Key('apply_continue'), onPressed: _continueFromVehicle, child: const Text('Continue')),
        ];
      case _Step.photos:
        return [
          const Text('Take four clear photos. An admin checks them against your details.'),
          const SizedBox(height: 8),
          for (final entry in driverApplicationPhotos.entries)
            ListTile(
              key: Key('apply_photo_${entry.key}'),
              leading: Icon(_app.photos.containsKey(entry.key) ? Icons.check_circle : Icons.photo_camera_outlined,
                  color: _app.photos.containsKey(entry.key) ? Colors.green : null),
              title: Text(entry.value),
              subtitle: Text(_app.photos.containsKey(entry.key) ? 'Added. Tap to retake.' : 'Tap to take the photo'),
              onTap: _busy ? null : () => _takePhoto(entry.key),
            ),
          const SizedBox(height: 16),
          FilledButton(
            key: const Key('apply_continue'),
            onPressed: _busy ? null : _continueFromPhotos,
            child: Text(_busy ? 'Sending code...' : 'Continue'),
          ),
        ];
      case _Step.verify:
        return [
          Text('Enter the 6-digit code sent to ${_sentTo ?? 'your email'}.', key: const Key('apply_sent_to')),
          TextField(key: const Key('apply_code'), controller: _code, keyboardType: TextInputType.number, maxLength: 6,
              decoration: const InputDecoration(labelText: 'Verification code', counterText: '')),
          const SizedBox(height: 16),
          FilledButton(
            key: const Key('apply_submit'),
            onPressed: _busy ? null : _verifyAndSubmit,
            child: Text(_busy ? 'Please wait...' : 'Verify and submit application'),
          ),
          TextButton(onPressed: _busy ? null : _sendCode, child: const Text('Send a new code')),
        ];
      case _Step.done:
        return [
          const Icon(Icons.verified_outlined, size: 56),
          const SizedBox(height: 12),
          const Text('Your application has been sent.', key: Key('apply_done'), textAlign: TextAlign.center,
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          Text(
            'An admin will check your details and photos. You can sign in once it is approved.'
            '${_reference != null && _reference!.isNotEmpty ? '\n\nReference: $_reference' : ''}',
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 16),
          FilledButton(onPressed: () => Navigator.of(context).pop(_app.phone), child: const Text('Back to sign in')),
        ];
    }
  }
}
