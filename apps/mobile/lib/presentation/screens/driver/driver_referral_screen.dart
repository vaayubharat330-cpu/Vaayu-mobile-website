import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import 'package:flutter/services.dart';

import '../../../core/theme/vaayu_theme.dart';
import '../../../domain/driver/referral_service.dart';

/// Refer and earn: the driver's own code to give friends who want to drive with Vaayu.
class DriverReferralScreen extends StatefulWidget {
  final Future<ReferralInfo> Function() load;
  const DriverReferralScreen({super.key, required this.load});

  @override
  State<DriverReferralScreen> createState() => _DriverReferralScreenState();
}

class _DriverReferralScreenState extends State<DriverReferralScreen> {
  ReferralInfo? _info;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final info = await widget.load();
      if (mounted) setState(() => _info = info);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final info = _info;
    return Scaffold(
      appBar: AppBar(title: const Text('Refer and earn')),
      body: Padding(
        padding: const EdgeInsets.all(20),
        child: _error != null
            ? Column(mainAxisSize: MainAxisSize.min, children: [
                Text(_error!, key: const Key('referral_error'), style: TextStyle(color: colors.textSecondary)),
                const SizedBox(height: 12),
                OutlinedButton(onPressed: _load, child: const Text('Try again')),
              ])
            : info == null
                ? const Center(child: CircularProgressIndicator())
                : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Text('Bring a friend to drive with Vaayu. They enter your code when they apply.', style: TextStyle(color: colors.textSecondary, height: 1.4)),
                    const SizedBox(height: 20),
                    Container(
                      padding: const EdgeInsets.symmetric(vertical: 20),
                      decoration: BoxDecoration(color: colors.surfaceElevated, borderRadius: BorderRadius.circular(14), border: Border.all(color: colors.border)),
                      child: Column(children: [
                        Text('YOUR CODE', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, letterSpacing: 1, color: colors.textTertiary)),
                        const SizedBox(height: 6),
                        SelectableText(info.code, key: const Key('referral_code'), style: TextStyle(fontSize: 30, fontWeight: FontWeight.w800, letterSpacing: 3, color: colors.textPrimary)),
                      ]),
                    ),
                    const SizedBox(height: 12),
                    FilledButton.icon(
                      key: const Key('referral_copy'),
                      icon: const Icon(Icons.copy),
                      label: const Text('Copy message to share'),
                      onPressed: () async {
                        await Clipboard.setData(ClipboardData(text: info.shareText));
                        if (!context.mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Copied. Paste it in WhatsApp or SMS.')));
                      },
                    ),
                    const SizedBox(height: 20),
                    Text('${info.applied} applied · ${info.approved} approved', key: const Key('referral_counts'), style: TextStyle(fontWeight: FontWeight.w700, color: colors.textPrimary)),
                    const SizedBox(height: 6),
                    Text(info.rewardText ?? 'The reward amount will be announced by Vaayu. Referrals made now are recorded.', style: TextStyle(fontSize: 12, color: colors.textSecondary)),
                  ]),
      ),
    );
  }
}
