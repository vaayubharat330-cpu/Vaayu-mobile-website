import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../core/network/api_client.dart';
import '../../../core/theme/vaayu_colors.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/driver/driver_kyc_models.dart';
import 'driver_my_application_screen.dart';
import 'driver_guided_documents_screen.dart';
import 'driver_kyc_camera_screen.dart';

/// Where a driver sees every document, its status and why something needs attention.
/// Tapping a document opens the camera for exactly that document.
class DriverKycStatusScreen extends StatefulWidget {
  final ApiClient apiClient;
  final String driverId;
  const DriverKycStatusScreen({super.key, required this.apiClient, required this.driverId});
  @override State<DriverKycStatusScreen> createState() => _DriverKycStatusScreenState();
}

class _DriverKycStatusScreenState extends State<DriverKycStatusScreen> {
  DriverKycChecklist? _checklist;
  String? _error;
  bool _loading = true;

  @override
  void initState() { super.initState(); _load(); }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    try {
      final response = await widget.apiClient.get('/api/documents', queryParameters: {'driver_id': widget.driverId});
      if (!mounted) return;
      if (!response.isSuccess || response.data is! Map) {
        setState(() { _loading = false; _error = 'Could not load your documents. Pull down to try again.'; });
        return;
      }
      final data = Map<String, dynamic>.from(response.data as Map);
      final summary = data['kyc_summary'] is Map ? Map<String, dynamic>.from(data['kyc_summary'] as Map) : null;
      setState(() { _checklist = DriverKycChecklist.fromSummary(summary); _loading = false; });
    } catch (_) {
      if (mounted) setState(() { _loading = false; _error = 'Could not load your documents. Check your connection and try again.'; });
    }
  }

  Future<void> _open(KycDocumentItem item) async {
    await Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => DriverKycCameraScreen(apiClient: widget.apiClient, driverId: widget.driverId, initialDocument: item.documentType),
    ));
    if (mounted) _load();
  }

  Future<void> _openApplication() async {
    await Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => DriverMyApplicationScreen(apiClient: widget.apiClient, driverId: widget.driverId),
    ));
  }

  Future<void> _openGuide() async {
    await Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => DriverGuidedDocumentsScreen(apiClient: widget.apiClient, driverId: widget.driverId),
    ));
    if (mounted) _load();
  }

  Color _statusColor(VaayuColors c, KycDocumentItem item) {
    if (item.isVerified) return c.success;
    if (item.needsAction) return c.danger;
    if (item.isInReview) return c.warning;
    return c.textSecondary;
  }

  IconData _statusIcon(KycDocumentItem item) {
    if (item.isVerified) return Icons.check_circle;
    if (item.needsAction) return Icons.error_outline;
    if (item.isInReview) return Icons.hourglass_top;
    return Icons.upload_file;
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final checklist = _checklist;
    return Scaffold(
      appBar: AppBar(title: const Text('Identity and KYC')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Padding(padding: const EdgeInsets.all(24), child: Column(mainAxisSize: MainAxisSize.min, children: [
                  Text(_error!, textAlign: TextAlign.center, style: TextStyle(color: colors.textSecondary)),
                  const SizedBox(height: 12),
                  FilledButton(key: const ValueKey('kyc_retry'), onPressed: _load, child: const Text('Try again')),
                ])))
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(padding: const EdgeInsets.all(VaayuSpacing.md), children: [
                    if (checklist != null) _Banner(checklist: checklist, colors: colors),
                    const SizedBox(height: VaayuSpacing.md),
                    if (checklist != null && checklist.requiredItems.any((i) => !i.isVerified)) ...[
                      FilledButton.icon(
                        key: const ValueKey('kyc_guide_me'),
                        style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(54)),
                        onPressed: _openGuide,
                        icon: const Icon(Icons.record_voice_over),
                        label: const Text('Guide me step by step'),
                      ),
                      const SizedBox(height: VaayuSpacing.md),
                    ],
                    if (checklist != null) ...[
                      OutlinedButton.icon(
                        key: const ValueKey('kyc_my_application'),
                        style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
                        onPressed: _openApplication,
                        icon: const Icon(Icons.assignment_outlined),
                        label: const Text('My application and messages'),
                      ),
                      const SizedBox(height: VaayuSpacing.md),
                    ],
                    if (checklist != null) ...checklist.items.map((item) => Padding(
                          padding: const EdgeInsets.only(bottom: VaayuSpacing.sm),
                          child: Card(
                            color: colors.surface,
                            child: ListTile(
                              key: ValueKey('kyc_doc_${item.group}'),
                              leading: Icon(_statusIcon(item), color: _statusColor(colors, item)),
                              title: Text(item.required ? item.title : '${item.title} (recommended)', style: TextStyle(color: colors.textPrimary, fontWeight: FontWeight.w700)),
                              subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                Text(item.statusLabel, style: TextStyle(color: _statusColor(colors, item), fontWeight: FontWeight.w600)),
                                if (item.isVerified && item.verifiedByAi) Text('Checked automatically', style: TextStyle(color: colors.textSecondary, fontSize: 12)),
                                ...item.messages.take(2).map((m) => Padding(padding: const EdgeInsets.only(top: 4), child: Text(m, style: TextStyle(color: colors.textSecondary, fontSize: 13)))),
                              ]),
                              trailing: item.isVerified ? null : Icon(Icons.chevron_right, color: colors.textSecondary),
                              onTap: item.isVerified ? null : () => _open(item),
                            ),
                          ),
                        )),
                    const SizedBox(height: VaayuSpacing.sm),
                    Text('Your documents are used only to verify you as a Vaayu partner and are stored securely.', style: TextStyle(color: colors.textSecondary, fontSize: 12)),
                  ]),
                ),
    );
  }
}

class _Banner extends StatelessWidget {
  final DriverKycChecklist checklist;
  final VaayuColors colors;
  const _Banner({required this.checklist, required this.colors});
  @override
  Widget build(BuildContext context) {
    final color = checklist.approved ? colors.success : (checklist.requiredItems.any((i) => i.needsAction) ? colors.danger : colors.primary);
    return Card(
      color: colors.surface,
      child: Padding(padding: const EdgeInsets.all(VaayuSpacing.md), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(checklist.headline, key: const ValueKey('kyc_headline'), style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: color)),
        const SizedBox(height: 6),
        Text(checklist.subline, style: TextStyle(color: colors.textSecondary)),
        const SizedBox(height: 10),
        ClipRRect(borderRadius: BorderRadius.circular(6), child: LinearProgressIndicator(value: checklist.requiredCount == 0 ? 0 : checklist.verifiedCount / checklist.requiredCount, minHeight: 8, color: color, backgroundColor: colors.border)),
        const SizedBox(height: 6),
        Text('${checklist.verifiedCount} of ${checklist.requiredCount} verified', style: TextStyle(color: colors.textSecondary, fontSize: 12)),
      ])),
    );
  }
}
