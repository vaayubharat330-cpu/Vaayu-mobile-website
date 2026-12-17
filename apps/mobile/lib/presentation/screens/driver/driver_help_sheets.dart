import 'package:flutter/material.dart' hide Text;
import 'package:url_launcher/url_launcher.dart';

import '../../../core/i18n/app_language.dart';
import '../../../core/i18n/tr_text.dart';
import '../../../core/network/api_client.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../domain/driver/driver_models.dart';
import '../../../domain/support/support_service.dart';
import '../../common/widgets/sos_confirm.dart';
import '../../state/driver_partner_controller.dart';
import '../common/partner_faq_screen.dart';
import '../common/support_screen.dart';
import 'driver_kyc_camera_screen.dart';

/// Opens a phone number in the dialler; replaced in tests.
typedef Dialler = Future<bool> Function(Uri uri);
Future<bool> _dial(Uri uri) => launchUrl(uri, mode: LaunchMode.externalApplication);

/// One row of a help sheet: picture or icon on the left, title, line under it, arrow.
class HelpRow extends StatelessWidget {
  final Widget leading;
  final String title;
  final String subtitle;
  final VoidCallback? onTap;
  const HelpRow({super.key, required this.leading, required this.title, required this.subtitle, this.onTap});

  @override
  Widget build(BuildContext context) {
    final off = onTap == null;
    return Material(
      color: off ? context.vc.surfaceElevated : Colors.transparent,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
          child: Opacity(
            opacity: off ? 0.45 : 1,
            child: Row(children: [
              SizedBox(width: 56, height: 56, child: Center(child: leading)),
              const SizedBox(width: 16),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(title, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: context.vc.textPrimary)),
                  const SizedBox(height: 3),
                  Text(subtitle, style: TextStyle(fontSize: 14, color: context.vc.textSecondary)),
                ]),
              ),
              Icon(Icons.chevron_right, color: context.vc.textSecondary),
            ]),
          ),
        ),
      ),
    );
  }
}

Widget _emoji(BuildContext context, String e) => Icon(const {'🚑': Icons.local_hospital_outlined, '🚨': Icons.warning_amber_outlined, '👮': Icons.local_police_outlined, '🪪': Icons.badge_outlined}[e] ?? Icons.help_outline, size: 36, color: context.vc.secondary);
Widget _roundIcon(BuildContext context, IconData icon) => Container(
      width: 52,
      height: 52,
      decoration: BoxDecoration(color: context.vc.surfaceElevated, shape: BoxShape.circle),
      child: Icon(icon, color: context.vc.textPrimary, size: 26),
    );

Future<void> _sheet(BuildContext context, {required String title, required Key key, required List<Widget> rows}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: context.vc.surface,
    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
    builder: (sheet) => SafeArea(
      child: Column(key: key, mainAxisSize: MainAxisSize.min, children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 18, 8, 12),
          child: Row(children: [
            Expanded(child: Text(title, style: TextStyle(fontFamily: 'Montserrat', fontVariations: const [FontVariation('wght', 800.0)],  fontSize: 22, fontWeight: FontWeight.w800, color: context.vc.textPrimary))),
            IconButton(key: const Key('help_sheet_close'), icon: Icon(Icons.close, size: 28, color: context.vc.textPrimary), onPressed: () => Navigator.of(sheet).pop()),
          ]),
        ),
        const Divider(height: 1),
        for (var i = 0; i < rows.length; i++) ...[
          rows[i],
          if (i < rows.length - 1) const Divider(height: 1),
        ],
        const SizedBox(height: 8),
      ]),
    ),
  );
}

/// SOS button: emergency calls, the Vaayu safety team, and the insurance card.
Future<void> showEmergencyHelp(BuildContext context, {required DriverPartnerController controller, Dialler? dial}) {
  final call = dial ?? _dial;
  Future<void> ring(BuildContext ctx, String number) async {
    final ok = await call(Uri(scheme: 'tel', path: number));
    if (!ok && ctx.mounted) {
      ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text('${tr('Could not open the dialler. Call')} $number')));
    }
  }

  return _sheet(context, title: tr('Emergency help'), key: const Key('emergency_help_sheet'), rows: [
    HelpRow(
      key: const Key('emergency_ambulance'),
      leading: _emoji(context, '🚑'),
      title: '${tr('Call ambulance')} (108)',
      subtitle: tr('For medical emergencies'),
      onTap: () => ring(context, '108'),
    ),
    HelpRow(
      key: const Key('emergency_team'),
      leading: _emoji(context, '🚨'),
      title: tr('Call accident helpline'),
      subtitle: tr('Alert our emergency team with your location; they call you back'),
      onTap: () {
        Navigator.of(context).pop();
        confirmAndSendSos(context, controller.sendSos);
      },
    ),
    HelpRow(
      key: const Key('emergency_police'),
      leading: _emoji(context, '👮'),
      title: '${tr('Call police')} (112)',
      subtitle: tr('Report a crime'),
      onTap: () => ring(context, '112'),
    ),
    HelpRow(
      key: const Key('emergency_insurance'),
      leading: _emoji(context, '🪪'),
      title: tr('Insurance card'),
      subtitle: tr('View your insurance details'),
      onTap: () {
        Navigator.of(context).pop();
        Navigator.of(context).push(MaterialPageRoute(builder: (_) => InsuranceCardScreen(apiClient: controller.apiClient, profile: controller.profileState.data)));
      },
    ),
  ]);
}

/// Help button: answers, tickets, ID card, language and reporting rain.
Future<void> showHowCanWeHelp(BuildContext context, {required DriverPartnerController controller, SupportService? support, required bool isOnline}) {
  return _sheet(context, title: tr('How can we help?'), key: const Key('how_can_we_help_sheet'), rows: [
    HelpRow(
      key: const Key('help_center'),
      leading: _roundIcon(context, Icons.help_outline),
      title: tr('Help center'),
      subtitle: tr('Find answers to queries and raise ticket'),
      onTap: () {
        Navigator.of(context).pop();
        Navigator.of(context).push(MaterialPageRoute(
          builder: (_) => PartnerFaqScreen(
            onRaiseTicket: support == null
                ? null
                : (ctx) => Navigator.of(ctx).push(MaterialPageRoute(builder: (_) => SupportScreen(service: support, isDriver: true))),
          ),
        ));
      },
    ),
    HelpRow(
      key: const Key('help_tickets'),
      leading: _roundIcon(context, Icons.confirmation_number_outlined),
      title: tr('Support tickets'),
      subtitle: tr('Check status of tickets raised'),
      onTap: support == null
          ? null
          : () {
              Navigator.of(context).pop();
              Navigator.of(context).push(MaterialPageRoute(builder: (_) => SupportScreen(service: support, isDriver: true)));
            },
    ),
    HelpRow(
      key: const Key('help_id_card'),
      leading: _roundIcon(context, Icons.badge_outlined),
      title: tr('Show ID card'),
      subtitle: tr('See your Vaayu Partner ID card'),
      onTap: () {
        Navigator.of(context).pop();
        Navigator.of(context).push(MaterialPageRoute(builder: (_) => PartnerIdCardScreen(apiClient: controller.apiClient, profile: controller.profileState.data)));
      },
    ),
    HelpRow(
      key: const Key('help_language'),
      leading: _roundIcon(context, Icons.translate),
      title: tr('Change language'),
      subtitle: tr('Use app in your language of choice'),
      onTap: () {
        Navigator.of(context).pop();
        _pickLanguage(context);
      },
    ),
    HelpRow(
      key: const Key('help_rain'),
      leading: _roundIcon(context, Icons.thunderstorm_outlined),
      title: tr('Report rain'),
      subtitle: isOnline ? tr('Tell Vaayu it is raining where you are') : tr('Available only when online'),
      onTap: !isOnline || support == null
          ? null
          : () async {
              Navigator.of(context).pop();
              final fix = controller.locationSender?.latest;
              final where = fix == null ? 'location not known' : '${fix.lat.toStringAsFixed(5)}, ${fix.lng.toStringAsFixed(5)}';
              final messenger = ScaffoldMessenger.of(context);
              try {
                await support.createTicket(
                  topic: 'Rain report',
                  subject: 'Rain reported by a driver',
                  description: 'Driver reports rain at $where.',
                );
                messenger.showSnackBar(SnackBar(content: Text(tr('Thanks. Rain reported to the Vaayu team.'))));
              } catch (_) {
                messenger.showSnackBar(SnackBar(content: Text(tr('Could not send. Please try again.'))));
              }
            },
    ),
  ]);
}

Future<void> _pickLanguage(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    builder: (sheet) => SafeArea(
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        for (final entry in AppLanguage.supported.entries)
          ListTile(
            key: Key('driver_language_${entry.key}'),
            title: Text(entry.value),
            trailing: entry.key == AppLanguage.code.value ? const Icon(Icons.check) : null,
            onTap: () async {
              Navigator.of(sheet).pop();
              await AppLanguage.set(entry.key);
            },
          ),
      ]),
    ),
  );
}

/// Reads the driver's KYC summary (document statuses and numbers) for the insurance and ID cards.
Future<Map<String, dynamic>?> _kycSummary(ApiClient api, String? driverId) async {
  if (driverId == null || driverId.isEmpty) return null;
  try {
    final r = await api.get('/api/documents', queryParameters: {'driver_id': driverId});
    if (r.isSuccess && r.data is Map && (r.data as Map)['kyc_summary'] is Map) {
      return Map<String, dynamic>.from((r.data as Map)['kyc_summary'] as Map);
    }
  } catch (_) {}
  return null;
}

Map<String, dynamic> _group(Map<String, dynamic>? summary, String name) {
  final c = summary?['checklist'];
  if (c is Map && c[name] is Map) return Map<String, dynamic>.from(c[name] as Map);
  return const {};
}

String _statusWord(String? s) => switch (s) {
      'VERIFIED' => 'Verified',
      'IN_REVIEW' => 'In review',
      'ACTION_REQUIRED' => 'Action needed',
      _ => 'Not uploaded',
    };

/// Insurance card: the vehicle insurance on file, and the emergency numbers.
class InsuranceCardScreen extends StatefulWidget {
  final ApiClient apiClient;
  final DriverProfile? profile;
  const InsuranceCardScreen({super.key, required this.apiClient, required this.profile});

  @override
  State<InsuranceCardScreen> createState() => _InsuranceCardScreenState();
}

class _InsuranceCardScreenState extends State<InsuranceCardScreen> {
  Map<String, dynamic>? _summary;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final s = await _kycSummary(widget.apiClient, widget.profile?.id);
    if (mounted) setState(() { _summary = s; _loading = false; });
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final ins = _group(_summary, 'insurance');
    final status = ins['status']?.toString();
    final number = ins['number']?.toString();
    final p = widget.profile;
    return Scaffold(
      appBar: AppBar(title: Text(tr('Insurance card'))),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(padding: const EdgeInsets.all(16), children: [
              Container(
                key: const Key('insurance_card'),
                padding: const EdgeInsets.all(18),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(22),
                  color: context.vc.background,
                ),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Icon(Icons.favorite_outline, size: 26, color: context.vc.secondary),
                    const SizedBox(width: 10),
                    Expanded(child: Text(tr('Vehicle insurance'), style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: context.vc.textPrimary))),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                      decoration: BoxDecoration(color: context.vc.surface.withValues(alpha: 0.8), borderRadius: BorderRadius.circular(999)),
                      child: Text(tr(_statusWord(status)), key: const Key('insurance_status'), style: TextStyle(fontWeight: FontWeight.w700, fontSize: 12, color: context.vc.textPrimary)),
                    ),
                  ]),
                  const SizedBox(height: 16),
                  _line(tr('Policy number'), number ?? '—'),
                  _line(tr('Vehicle'), p?.vehiclePlate ?? '—'),
                  _line(tr('Partner'), p?.name ?? '—'),
                ]),
              ),
              const SizedBox(height: 12),
              if (status == null || status == 'MISSING' || status == 'ACTION_REQUIRED')
                FilledButton.icon(
                  key: const Key('insurance_upload'),
                  icon: const Icon(Icons.upload_file),
                  label: Text(tr('Upload your vehicle insurance')),
                  onPressed: p == null
                      ? null
                      : () async {
                          await Navigator.of(context).push(MaterialPageRoute(builder: (_) => DriverKycCameraScreen(apiClient: widget.apiClient, driverId: p.id, initialDocument: 'INSURANCE')));
                          if (mounted) _load();
                        },
                ),
              const SizedBox(height: 16),
              Text(tr('In an accident'), style: TextStyle(fontWeight: FontWeight.w800, color: colors.textPrimary)),
              const SizedBox(height: 6),
              Text(
                tr('Call 108 for an ambulance or 112 for police. Then tap SOS so the Vaayu team knows. Keep this card and your licence ready for the police and the insurer.'),
                style: TextStyle(color: colors.textSecondary, height: 1.4),
              ),
            ]),
    );
  }

  Widget _line(String label, String value) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Row(children: [
          SizedBox(width: 120, child: Text(label, style: TextStyle(color: context.vc.textSecondary))),
          Expanded(child: Text(value, style: TextStyle(fontWeight: FontWeight.w700, color: context.vc.textPrimary))),
        ]),
      );
}

/// The Vaayu Partner ID card: name, partner ID, vehicle, rating and whether the partner is verified.
class PartnerIdCardScreen extends StatefulWidget {
  final ApiClient apiClient;
  final DriverProfile? profile;
  const PartnerIdCardScreen({super.key, required this.apiClient, required this.profile});

  @override
  State<PartnerIdCardScreen> createState() => _PartnerIdCardScreenState();
}

class _PartnerIdCardScreenState extends State<PartnerIdCardScreen> {
  Map<String, dynamic>? _summary;

  @override
  void initState() {
    super.initState();
    _kycSummary(widget.apiClient, widget.profile?.id).then((s) { if (mounted) setState(() => _summary = s); });
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.profile;
    final verified = _summary?['status'] == 'APPROVED';
    final name = p?.name ?? 'Vaayu Partner';
    final initials = name.trim().isEmpty ? 'V' : name.trim().split(RegExp(r'\s+')).take(2).map((w) => w[0].toUpperCase()).join();
    final partnerId = (p?.profileId ?? p?.id ?? '').toString();
    return Scaffold(
      appBar: AppBar(title: Text(tr('ID card'))),
      backgroundColor: context.vc.background,
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Container(
            key: const Key('partner_id_card'),
            constraints: const BoxConstraints(maxWidth: 360),
            decoration: BoxDecoration(color: context.vc.surface, borderRadius: BorderRadius.circular(22), boxShadow: const [BoxShadow(color: Color(0x22082346), blurRadius: 18, offset: Offset(0, 8))]),
            clipBehavior: Clip.antiAlias,
            child: Column(children: [
              Container(
                width: double.infinity,
                color: context.vc.textPrimary,
                padding: const EdgeInsets.symmetric(vertical: 14),
                child: const Text('Vaayu partner', textAlign: TextAlign.center, style: TextStyle(color: Color(0xFFFE8006), fontWeight: FontWeight.w800, letterSpacing: 2)),
              ),
              const SizedBox(height: 22),
              CircleAvatar(radius: 44, backgroundColor: const Color(0xFFFE8006), child: Text(initials, style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800, color: Color(0xFF082346)))),
              const SizedBox(height: 12),
              Text(name, key: const Key('id_card_name'), style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: context.vc.textPrimary)),
              const SizedBox(height: 6),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
                decoration: BoxDecoration(color: verified ? context.vc.surfaceElevated : context.vc.surfaceElevated, borderRadius: BorderRadius.circular(999)),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  Icon(verified ? Icons.verified : Icons.hourglass_top, size: 16, color: verified ? context.vc.success : context.vc.secondary),
                  const SizedBox(width: 6),
                  Text(verified ? tr('Verified partner') : tr('Verification in progress'), style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: verified ? context.vc.success : context.vc.secondary)),
                ]),
              ),
              const SizedBox(height: 18),
              const Divider(height: 1),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 14, 20, 20),
                child: Column(children: [
                  _row(tr('Partner ID'), partnerId.isEmpty ? '—' : partnerId),
                  _row(tr('Vehicle'), p?.vehiclePlate ?? '—'),
                  _row(tr('Phone'), p?.phone ?? '—'),
                  _row(tr('Rating'), p?.rating == null ? tr('New partner') : '★ ${p!.rating!.toStringAsFixed(1)}'),
                ]),
              ),
            ]),
          ),
        ),
      ),
    );
  }

  Widget _row(String label, String value) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(children: [
          Expanded(child: Text(label, style: TextStyle(color: context.vc.textSecondary))),
          Text(value, style: TextStyle(fontWeight: FontWeight.w700, color: context.vc.textPrimary)),
        ]),
      );
}
