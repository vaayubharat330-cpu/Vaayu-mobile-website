import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import 'package:url_launcher/url_launcher.dart';
import 'vaayu_button.dart';

/// Google Maps directions link to a point (opens the Maps app when installed, else the browser).
Uri directionsUri(double lat, double lng) => Uri.parse(
    'https://www.google.com/maps/dir/?api=1&destination=${lat.toStringAsFixed(6)},${lng.toStringAsFixed(6)}&travelmode=driving');

typedef UrlOpener = Future<bool> Function(Uri uri);
Future<bool> _openExternally(Uri uri) => launchUrl(uri, mode: LaunchMode.externalApplication);

/// "Navigate to …" button: hands the driver over to Google Maps turn-by-turn directions.
class NavigateButton extends StatelessWidget {
  final String label;
  final double lat;
  final double lng;
  final UrlOpener open;

  const NavigateButton({super.key, required this.label, required this.lat, required this.lng, this.open = _openExternally});

  @override
  Widget build(BuildContext context) => VaayuButton(
        key: const Key('btn_navigate'),
        label: label,
        leadingIcon: Icons.navigation,
        variant: VaayuButtonVariant.secondary,
        onPressed: () async {
          final messenger = ScaffoldMessenger.of(context);
          var ok = false;
          try {
            ok = await open(directionsUri(lat, lng));
          } catch (_) {
            ok = false;
          }
          if (!ok) {
            messenger.showSnackBar(const SnackBar(
              key: Key('navigate_failed'),
              content: Text('Could not open Google Maps on this phone. Use the map above to find the way.'),
            ));
          }
        },
      );
}
