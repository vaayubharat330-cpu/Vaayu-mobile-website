import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/network/api_client.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../common/widgets/vaayu_button.dart';

/// Builds the public live-tracking link for a trip. The server says which public address to use
/// (the hosted address once Vaayu is live); the secret token in the link opens the tracking page
/// without signing in, so only the person the customer shares it with can follow the delivery.
Future<String?> buildTrackingLink(ApiClient api, String token) async {
  final response = await api.get('/api/public/share-info');
  final data = response.data;
  if (!response.isSuccess || data is! Map || data['links'] is! List) return null;
  for (final l in data['links'] as List) {
    if (l is Map && l['url'] is String && (l['url'] as String).isNotEmpty) {
      final base = (l['url'] as String).replaceAll(RegExp(r'/+$'), '');
      return '$base/t/${Uri.encodeComponent(token)}';
    }
  }
  return null;
}

/// "Share live tracking": the customer sends the receiver a link they can open in any browser.
/// WhatsApp is the main way people share in India, so it comes first, then copy.
class ShareTrackingButton extends StatelessWidget {
  final ApiClient apiClient;
  final String token;
  final String? receiverName;
  const ShareTrackingButton({super.key, required this.apiClient, required this.token, this.receiverName});

  Future<void> _open(BuildContext context) async {
    final messenger = ScaffoldMessenger.of(context);
    String? link;
    try {
      link = await buildTrackingLink(apiClient, token);
    } catch (_) {
      link = null;
    }
    if (link == null) {
      messenger.showSnackBar(const SnackBar(content: Text('Could not make the tracking link. Check your internet and try again.')));
      return;
    }
    if (!context.mounted) return;
    await showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (_) => _ShareSheet(link: link!, receiverName: receiverName),
    );
  }

  @override
  Widget build(BuildContext context) {
    return VaayuButton(
      key: const Key('trip_share_open'),
      label: 'Share live tracking',
      variant: VaayuButtonVariant.outlined,
      leadingIcon: Icons.share_outlined,
      onPressed: () => _open(context),
    );
  }
}

class _ShareSheet extends StatelessWidget {
  final String link;
  final String? receiverName;
  const _ShareSheet({required this.link, this.receiverName});

  String get _message =>
      'Track my Vaayu delivery live: $link';

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final textTheme = Theme.of(context).textTheme;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('Share live tracking', style: textTheme.titleLarge?.copyWith(color: colors.textPrimary)),
            const SizedBox(height: VaayuSpacing.xs),
            Text(
              '${receiverName == null || receiverName!.isEmpty ? 'The person you send this to' : receiverName} can see where the driver is, without signing in. Share it only with people you trust.',
              style: textTheme.bodyMedium?.copyWith(color: colors.textSecondary),
            ),
            const SizedBox(height: VaayuSpacing.md),
            VaayuButton(
              key: const Key('share_whatsapp'),
              label: 'Send on WhatsApp',
              leadingIcon: Icons.chat_outlined,
              onPressed: () async {
                final uri = Uri.parse('https://wa.me/?text=${Uri.encodeComponent(_message)}');
                final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
                if (!ok && context.mounted) {
                  await Clipboard.setData(ClipboardData(text: _message));
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('WhatsApp did not open. The link is copied instead.')));
                  }
                }
                if (context.mounted) Navigator.of(context).pop();
              },
            ),
            const SizedBox(height: VaayuSpacing.sm),
            VaayuButton(
              key: const Key('share_copy'),
              label: 'Copy link',
              variant: VaayuButtonVariant.outlined,
              leadingIcon: Icons.copy,
              onPressed: () async {
                await Clipboard.setData(ClipboardData(text: link));
                if (context.mounted) {
                  Navigator.of(context).pop();
                  ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Link copied')));
                }
              },
            ),
          ],
        ),
      ),
    );
  }
}
