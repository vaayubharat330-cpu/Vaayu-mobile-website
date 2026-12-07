import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

/// Asks before raising an SOS (a stray tap must not alarm the team), sends it, and says plainly
/// whether it reached Vaayu. On failure it points to 112 / 108, which always work.
Future<void> confirmAndSendSos(BuildContext context, Future<String> Function() send) async {
  final messenger = ScaffoldMessenger.of(context);
  final yes = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      key: const Key('sos_confirm_dialog'),
      title: const Text('Send SOS?'),
      content: const Text(
        'The Vaayu operations team will be alerted with this order and your location, and will call you.\n\n'
        'For police call 112. For an ambulance call 108.',
      ),
      actions: [
        TextButton(key: const Key('sos_cancel'), onPressed: () => Navigator.of(ctx).pop(false), child: const Text('Cancel')),
        FilledButton(
          key: const Key('sos_send'),
          style: FilledButton.styleFrom(backgroundColor: Colors.red),
          onPressed: () => Navigator.of(ctx).pop(true),
          child: const Text('Send SOS'),
        ),
      ],
    ),
  );
  if (yes != true) return;
  try {
    final msg = await send();
    messenger.showSnackBar(SnackBar(
      key: const Key('sos_sent'),
      content: Text(msg),
      backgroundColor: Colors.red.shade700,
      duration: const Duration(seconds: 8),
    ));
  } catch (e) {
    final text = e.toString().replaceFirst('Exception: ', '');
    messenger.showSnackBar(SnackBar(
      key: const Key('sos_failed'),
      content: Text('SOS not sent: $text Call 112 for police or 108 for an ambulance.'),
      backgroundColor: Colors.black87,
      duration: const Duration(seconds: 10),
    ));
  }
}
