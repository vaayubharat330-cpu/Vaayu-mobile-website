import 'dart:io' show Platform;

import 'package:flutter/material.dart' hide Text;
import 'package:flutter_tts/flutter_tts.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/i18n/app_language.dart';
import '../../../core/i18n/tr_text.dart';
import '../../../core/network/api_client.dart';
import '../../../core/theme/vaayu_colors.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/driver/driver_kyc_models.dart';
import 'photo_capture_screen.dart';

/// Reads a sentence out loud in the app language. One-way: the driver answers with buttons, not by speaking.
abstract class GuideVoice {
  Future<void> speak(String text, String language);
  Future<void> stop();
}

class DeviceGuideVoice implements GuideVoice {
  FlutterTts? _tts;
  static const _locale = {'en': 'en-IN', 'hi': 'hi-IN', 'te': 'te-IN'};

  @override
  Future<void> speak(String text, String language) async {
    if (Platform.environment.containsKey('FLUTTER_TEST')) return;
    try {
      final tts = _tts ??= FlutterTts();
      await tts.stop();
      await tts.setLanguage(_locale[language] ?? 'en-IN');
      await tts.setSpeechRate(0.42);
      await tts.speak(text);
    } catch (_) {}
  }

  @override
  Future<void> stop() async {
    if (Platform.environment.containsKey('FLUTTER_TEST')) return;
    try {
      await _tts?.stop();
    } catch (_) {}
  }
}

typedef GuidePhotoTaker = Future<String?> Function(BuildContext context, String title, bool selfie);

/// The number drivers are sent to for a person to help. Set at build time: --dart-define=VAAYU_SUPPORT_WHATSAPP=91XXXXXXXXXX
const String kSupportWhatsapp = String.fromEnvironment('VAAYU_SUPPORT_WHATSAPP');

enum _Stage { loading, consent, profile, document, bank, done, failed }

/// Step-by-step document collection. Asks, out loud and on screen, for one document at a time, checks each photo
/// straight away, and asks again with the reason when it is not good enough. After three tries it offers WhatsApp help.
class DriverGuidedDocumentsScreen extends StatefulWidget {
  final ApiClient apiClient;
  final String driverId;
  final GuideVoice? voice;
  final GuidePhotoTaker? takePhoto;
  const DriverGuidedDocumentsScreen({super.key, required this.apiClient, required this.driverId, this.voice, this.takePhoto});

  @override
  State<DriverGuidedDocumentsScreen> createState() => _DriverGuidedDocumentsScreenState();
}

class _DriverGuidedDocumentsScreenState extends State<DriverGuidedDocumentsScreen> {
  static const consentVersion = 'v1';
  static const maxTries = 3;

  late final GuideVoice _voice = widget.voice ?? DeviceGuideVoice();
  _Stage _stage = _Stage.loading;
  List<KycDocumentItem> _todo = const [];
  int _total = 0;
  int _index = 0;
  bool _muted = false;
  bool _busy = false;
  String? _feedback; // what the check said about the last photo
  bool _feedbackGood = false;
  final Map<String, int> _tries = {};
  Map<String, dynamic> _details = {};
  final _name = TextEditingController();
  final _addressLine = TextEditingController();
  final _city = TextEditingController();
  final _pincode = TextEditingController();
  final _holder = TextEditingController();
  final _ifsc = TextEditingController();
  final _account = TextEditingController();
  int _attemptCounter = 0;

  static const _prompts = <String, String>{
    'DRIVING_LICENSE': 'Please take a clear photo of your driving licence. Keep the whole card inside the frame, with no glare.',
    'PAN': 'Now take a photo of your PAN card. Keep all four corners inside the frame.',
    'VEHICLE_PHOTO': 'Take a photo of your vehicle. The number plate must be large and sharp.',
    'PROFILE_PHOTO': 'Take a selfie in good light. Look straight at the camera, and take off your cap or sunglasses.',
    'AADHAAR': 'Take a photo of the front of your Aadhaar card. We keep only the last four digits. You can skip this for now.',
    'BANK_PASSBOOK': 'Take a photo of the first page of your bank passbook, or a cancelled cheque. The account number and IFSC code must be clear. Or type your bank details instead.',
    'RC': 'Take a photo of your vehicle registration certificate, the RC. You can skip this for now.',
    'PUC': 'Take a photo of your pollution certificate, the PUC. You can skip this for now.',
    'INSURANCE': 'Take a photo of your vehicle insurance. You can skip this if you do not have it yet.',
  };

  static const _profilePrompt =
      'First, tell us about you. Type your full name as it is on your documents, and your current address. We already have your phone number from sign in.';
  static const _bankPrompt = 'Type your bank details. We keep only the account holder name, the IFSC code and the last four digits of the account number.';

  static const _titles = <String, String>{
    'DRIVING_LICENSE': 'Driving licence',
    'PAN': 'PAN card',
    'VEHICLE_PHOTO': 'Vehicle photo',
    'PROFILE_PHOTO': 'Selfie',
    'AADHAAR': 'Aadhaar card',
    'BANK_PASSBOOK': 'Bank passbook',
    'RC': 'Vehicle RC',
    'PUC': 'Pollution certificate (PUC)',
    'INSURANCE': 'Vehicle insurance',
  };

  static const _consentText =
      'To approve you as a driver, we check your documents and your identity, and we may run a police verification. '
      'We keep your photos and details safely and use them only for this. Do you agree?';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _voice.stop();
    for (final c in [_name, _addressLine, _city, _pincode, _holder, _ifsc, _account]) {
      c.dispose();
    }
    super.dispose();
  }

  String get _lang => AppLanguage.code.value;

  void _say(String english) {
    if (_muted) return;
    _voice.speak(tr(english), _lang);
  }

  Future<void> _load() async {
    setState(() => _stage = _Stage.loading);
    try {
      final docs = await widget.apiClient.get('/api/documents', queryParameters: {'driver_id': widget.driverId});
      final consent = await widget.apiClient.get('/api/documents/consent', queryParameters: {'driver_id': widget.driverId});
      if (!mounted) return;
      if (!docs.isSuccess || docs.data is! Map) {
        setState(() => _stage = _Stage.failed);
        return;
      }
      final data = Map<String, dynamic>.from(docs.data as Map);
      final summary = data['kyc_summary'] is Map ? Map<String, dynamic>.from(data['kyc_summary'] as Map) : null;
      final list = DriverKycChecklist.guidedFromSummary(summary);
      _total = list.length;
      _todo = list.where((i) => !i.isVerified).toList();
      _index = 0;
      final agreed = consent.isSuccess && consent.data is Map && (consent.data as Map)['consent'] != null;
      if (!agreed) {
        setState(() => _stage = _Stage.consent);
        _say(_consentText);
      } else {
        await _afterConsent();
      }
    } catch (_) {
      if (mounted) setState(() => _stage = _Stage.failed);
    }
  }

  /// Name and address come first; if they are already saved the flow goes straight to the photos.
  Future<void> _afterConsent() async {
    final r = await widget.apiClient.get('/api/driver/messages', queryParameters: {'driver_id': widget.driverId});
    if (!mounted) return;
    final data = r.data is Map ? Map<String, dynamic>.from(r.data as Map) : <String, dynamic>{};
    _details = data['details'] is Map ? Map<String, dynamic>.from(data['details'] as Map) : {};
    if (_details['fullName'] == null || _details['currentAddress'] == null) {
      setState(() { _stage = _Stage.profile; _feedback = null; });
      _say(_profilePrompt);
    } else {
      _enterDocument();
    }
  }

  Future<void> _saveProfile() async {
    setState(() { _busy = true; _feedback = null; });
    final r = await widget.apiClient.post('/api/documents/personal-details', body: {
      'driver_id': widget.driverId,
      'full_name': _name.text.trim(),
      'current_address': {'line': _addressLine.text.trim(), 'city': _city.text.trim(), 'pincode': _pincode.text.trim()},
    });
    if (!mounted) return;
    final data = r.data is Map ? Map<String, dynamic>.from(r.data as Map) : <String, dynamic>{};
    if (r.isSuccess) {
      _details = {..._details, 'fullName': _name.text.trim(), 'currentAddress': true};
      setState(() => _busy = false);
      _enterDocument();
    } else {
      final reason = (data['error'] ?? tr('Could not save. Check your details and try again.')).toString();
      setState(() { _busy = false; _feedbackGood = false; _feedback = reason; });
      _say(reason);
    }
  }

  Future<void> _saveBank() async {
    setState(() { _busy = true; _feedback = null; });
    final r = await widget.apiClient.post('/api/documents/personal-details', body: {
      'driver_id': widget.driverId,
      'bank': {'holderName': _holder.text.trim(), 'ifsc': _ifsc.text.trim(), 'accountNumber': _account.text.trim()},
    });
    if (!mounted) return;
    final data = r.data is Map ? Map<String, dynamic>.from(r.data as Map) : <String, dynamic>{};
    if (r.isSuccess) {
      _details = {..._details, 'bank': true};
      setState(() => _busy = false);
      _index++;
      _enterDocument();
    } else {
      final reason = (data['error'] ?? tr('Could not save. Check your details and try again.')).toString();
      setState(() { _busy = false; _feedbackGood = false; _feedback = reason; });
      _say(reason);
    }
  }

  void _openBankForm() {
    setState(() { _stage = _Stage.bank; _feedback = null; });
    _say(_bankPrompt);
  }

  void _skip() {
    _index++;
    _enterDocument();
  }

  void _enterDocument() {
    // Bank details typed earlier count as done for the passbook step.
    while (_index < _todo.length && _todo[_index].documentType == 'BANK_PASSBOOK' && _details['bank'] != null) {
      _index++;
    }
    if (_index >= _todo.length) {
      setState(() => _stage = _Stage.done);
      _say('All your documents are in. We will tell you as soon as you are approved.');
      return;
    }
    setState(() {
      _stage = _Stage.document;
      _feedback = null;
    });
    _say(_prompts[_todo[_index].documentType] ?? 'Please upload this document.');
  }

  Future<void> _agree() async {
    setState(() => _busy = true);
    final r = await widget.apiClient.post('/api/documents/consent', body: {
      'driver_id': widget.driverId,
      'agreed': true,
      'version': consentVersion,
      'language': _lang,
      'channel': 'APP',
    });
    if (!mounted) return;
    setState(() => _busy = false);
    if (!r.isSuccess) {
      setState(() => _feedback = tr('Could not save your answer. Check your connection and try again.'));
      return;
    }
    await _afterConsent();
  }

  Future<void> _takePhoto() async {
    if (_busy) return;
    final item = _todo[_index];
    final selfie = item.documentType == 'PROFILE_PHOTO';
    final title = _titles[item.documentType] ?? item.title;
    final taker = widget.takePhoto ?? (c, t, s) => PhotoCaptureScreen.open(c, title: t, selfie: s);
    final photo = await taker(context, tr(title), selfie);
    if (photo == null || !mounted) return;
    setState(() {
      _busy = true;
      _feedback = null;
    });
    _say('Checking your photo.');
    final key = 'guided-${widget.driverId}-${item.documentType}-${DateTime.now().microsecondsSinceEpoch}-${_attemptCounter++}';
    final r = await widget.apiClient.post('/api/documents/upload', body: {
      'driver_id': widget.driverId,
      'doc_type': item.documentType,
      'document_type': item.documentType,
      'image_data': photo,
    }, idempotencyKey: key);
    if (!mounted) return;
    final data = r.data is Map ? Map<String, dynamic>.from(r.data as Map) : <String, dynamic>{};
    final verification = data['verification'] is Map ? Map<String, dynamic>.from(data['verification'] as Map) : <String, dynamic>{};
    final decision = (verification['decision'] ?? data['status'] ?? '').toString();
    final messages = data['messages'] is List ? (data['messages'] as List).map((e) => e.toString()).toList() : <String>[];
    final approved = r.isSuccess && (decision == 'VERIFIED' || decision == 'AI_APPROVED');
    if (approved) {
      setState(() {
        _busy = false;
        _feedbackGood = true;
        _feedback = tr('Verified. Thank you.');
      });
      _say('Verified. Thank you.');
      await Future<void>.delayed(const Duration(milliseconds: 1400));
      if (!mounted) return;
      _index++;
      _enterDocument();
      return;
    }
    if (r.isSuccess) {
      // Received but waiting for a person: nothing for the driver to redo.
      setState(() {
        _busy = false;
        _feedbackGood = true;
        _feedback = tr('Received. We will check it and tell you.');
      });
      _say('Received. We will check it and tell you.');
      await Future<void>.delayed(const Duration(milliseconds: 1400));
      if (!mounted) return;
      _index++;
      _enterDocument();
      return;
    }
    final tries = (_tries[item.documentType] ?? 0) + 1;
    _tries[item.documentType] = tries;
    final reason = messages.isNotEmpty ? messages.first : 'This photo could not be used. Please try again.';
    setState(() {
      _busy = false;
      _feedbackGood = false;
      _feedback = reason;
    });
    _say(reason);
  }

  Future<void> _openWhatsapp() async {
    final text = Uri.encodeComponent('Hello Vaayu, I need help with my driver documents. Driver ID: ${widget.driverId}');
    final uri = Uri.parse('https://wa.me/$kSupportWhatsapp?text=$text');
    try {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {}
  }

  void _toggleMute() {
    setState(() => _muted = !_muted);
    if (_muted) {
      _voice.stop();
    } else {
      _repeat();
    }
  }

  void _repeat() {
    if (_stage == _Stage.consent) {
      _say(_consentText);
    } else if (_stage == _Stage.profile) {
      _say(_profilePrompt);
    } else if (_stage == _Stage.bank) {
      _say(_bankPrompt);
    } else if (_stage == _Stage.document && _index < _todo.length) {
      _say(_prompts[_todo[_index].documentType] ?? 'Please upload this document.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Your documents'),
        actions: [
          IconButton(
            key: const ValueKey('guide_mute'),
            tooltip: _muted ? tr('Turn the voice on') : tr('Turn the voice off'),
            icon: Icon(_muted ? Icons.volume_off : Icons.volume_up),
            onPressed: _toggleMute,
          ),
        ],
      ),
      body: SafeArea(child: Padding(padding: const EdgeInsets.all(VaayuSpacing.md), child: _body(colors))),
    );
  }

  Widget _body(VaayuColors colors) {
    switch (_stage) {
      case _Stage.loading:
        return const Center(child: CircularProgressIndicator());
      case _Stage.failed:
        return Center(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const Text('Could not load your documents. Check your connection and try again.', textAlign: TextAlign.center),
            const SizedBox(height: 12),
            FilledButton(onPressed: _load, child: const Text('Try again')),
          ]),
        );
      case _Stage.consent:
        return _consent(colors);
      case _Stage.profile:
        return _profileForm(colors);
      case _Stage.bank:
        return _bankForm(colors);
      case _Stage.document:
        return _document(colors);
      case _Stage.done:
        return Center(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Icon(Icons.check_circle, size: 72, color: colors.success),
            const SizedBox(height: 16),
            Text(tr('All your documents are in. We will tell you as soon as you are approved.'),
                textAlign: TextAlign.center, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: colors.textPrimary)),
            const SizedBox(height: 20),
            FilledButton(key: const ValueKey('guide_finish'), onPressed: () => Navigator.of(context).maybePop(), child: const Text('Done')),
          ]),
        );
    }
  }

  Widget _consent(VaayuColors colors) {
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(tr('Before we start'), style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: colors.textPrimary)),
      const SizedBox(height: 12),
      Text(tr(_consentText), style: TextStyle(fontSize: 17, height: 1.4, color: colors.textPrimary)),
      if (_feedback != null) ...[
        const SizedBox(height: 12),
        Text(_feedback!, style: TextStyle(color: colors.danger)),
      ],
      const Spacer(),
      TextButton.icon(onPressed: _repeat, icon: const Icon(Icons.replay), label: const Text('Say it again')),
      const SizedBox(height: 8),
      FilledButton(
        key: const ValueKey('guide_agree'),
        style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(54)),
        onPressed: _busy ? null : _agree,
        child: const Text('I agree'),
      ),
      const SizedBox(height: 8),
      OutlinedButton(
        style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(50)),
        onPressed: () => Navigator.of(context).maybePop(),
        child: const Text('Not now'),
      ),
    ]);
  }

  Widget _field(String key, TextEditingController c, String label, {TextInputType? type, int? max, TextCapitalization caps = TextCapitalization.none}) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: TextField(key: ValueKey(key), controller: c, keyboardType: type, maxLength: max, textCapitalization: caps, decoration: InputDecoration(labelText: tr(label), counterText: '')),
    );
  }

  Widget _feedbackBox(VaayuColors colors) {
    if (_feedback == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Text(_feedback!, key: const ValueKey('guide_feedback'), style: TextStyle(color: _feedbackGood ? colors.success : colors.danger, fontSize: 16)),
    );
  }

  Widget _profileForm(VaayuColors colors) {
    return ListView(children: [
      Text(tr('About you'), style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: colors.textPrimary)),
      const SizedBox(height: 10),
      Text(tr(_profilePrompt), style: TextStyle(fontSize: 17, height: 1.4, color: colors.textPrimary)),
      const SizedBox(height: 16),
      _field('guide_name', _name, 'Full name', caps: TextCapitalization.words),
      _field('guide_address', _addressLine, 'Current address (house, street, area)'),
      _field('guide_city', _city, 'City'),
      _field('guide_pincode', _pincode, 'Pincode', type: TextInputType.number, max: 6),
      _feedbackBox(colors),
      TextButton.icon(onPressed: _repeat, icon: const Icon(Icons.replay), label: const Text('Say it again')),
      FilledButton(key: const ValueKey('guide_save_profile'), style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(54)), onPressed: _busy ? null : _saveProfile, child: const Text('Continue')),
    ]);
  }

  Widget _bankForm(VaayuColors colors) {
    return ListView(children: [
      Text(tr('Bank details'), style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: colors.textPrimary)),
      const SizedBox(height: 10),
      Text(tr(_bankPrompt), style: TextStyle(fontSize: 17, height: 1.4, color: colors.textPrimary)),
      const SizedBox(height: 16),
      _field('guide_holder', _holder, 'Account holder name', caps: TextCapitalization.words),
      _field('guide_ifsc', _ifsc, 'IFSC code', max: 11, caps: TextCapitalization.characters),
      _field('guide_account', _account, 'Account number', type: TextInputType.number, max: 18),
      _feedbackBox(colors),
      TextButton.icon(onPressed: _repeat, icon: const Icon(Icons.replay), label: const Text('Say it again')),
      FilledButton(key: const ValueKey('guide_save_bank'), style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(54)), onPressed: _busy ? null : _saveBank, child: const Text('Save')),
      TextButton(onPressed: () { setState(() { _stage = _Stage.document; _feedback = null; }); _say(_prompts['BANK_PASSBOOK']!); }, child: const Text('Take a photo of the passbook instead')),
    ]);
  }

  Widget _document(VaayuColors colors) {
    final item = _todo[_index];
    final done = _total - _todo.length + _index;
    final tries = _tries[item.documentType] ?? 0;
    final needHelp = tries >= maxTries;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('${tr('Step')} ${done + 1} / $_total', style: TextStyle(fontWeight: FontWeight.w700, color: colors.textSecondary)),
      const SizedBox(height: 8),
      LinearProgressIndicator(value: _total == 0 ? 0 : done / _total, minHeight: 6),
      const SizedBox(height: 20),
      Text(tr(_titles[item.documentType] ?? item.title), style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: colors.textPrimary)),
      const SizedBox(height: 10),
      Text(tr(_prompts[item.documentType] ?? 'Please upload this document.'),
          style: TextStyle(fontSize: 18, height: 1.4, color: colors.textPrimary)),
      const SizedBox(height: 16),
      if (_busy)
        Row(children: [const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5)), const SizedBox(width: 12), Text(tr('Checking your photo...'))])
      else if (_feedback != null)
        Container(
          key: const ValueKey('guide_feedback'),
          width: double.infinity,
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: (_feedbackGood ? colors.success : colors.danger).withValues(alpha: 0.10),
            borderRadius: BorderRadius.circular(14),
          ),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Icon(_feedbackGood ? Icons.check_circle : Icons.error_outline, color: _feedbackGood ? colors.success : colors.danger),
            const SizedBox(width: 10),
            Expanded(child: Text(_feedback!, style: TextStyle(fontSize: 16, color: colors.textPrimary))),
          ]),
        ),
      const Spacer(),
      if (needHelp) ...[
        Text(tr('Still not working? A person can help you on WhatsApp.'), style: TextStyle(color: colors.textSecondary)),
        const SizedBox(height: 8),
        if (kSupportWhatsapp.isNotEmpty)
          OutlinedButton.icon(
            key: const ValueKey('guide_whatsapp'),
            style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(50)),
            onPressed: _openWhatsapp,
            icon: const Icon(Icons.chat),
            label: const Text('Chat on WhatsApp'),
          ),
        const SizedBox(height: 8),
      ],
      TextButton.icon(onPressed: _repeat, icon: const Icon(Icons.replay), label: const Text('Say it again')),
      if (item.documentType == 'BANK_PASSBOOK')
        OutlinedButton(key: const ValueKey('guide_type_bank'), style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)), onPressed: _busy ? null : _openBankForm, child: const Text('Type bank details instead')),
      if (!item.required)
        TextButton(key: const ValueKey('guide_skip'), onPressed: _busy ? null : _skip, child: const Text('Skip for now')),
      const SizedBox(height: 8),
      FilledButton.icon(
        key: const ValueKey('guide_take_photo'),
        style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(56)),
        onPressed: _busy ? null : _takePhoto,
        icon: const Icon(Icons.photo_camera),
        label: Text(_feedback != null && !_feedbackGood ? tr('Try again') : tr('Take photo')),
      ),
    ]);
  }
}
