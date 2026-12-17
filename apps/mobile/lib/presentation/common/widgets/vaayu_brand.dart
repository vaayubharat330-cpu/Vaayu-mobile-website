import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import '../../../core/theme/vaayu_theme.dart';

/// The Vaayu logo files from the brand guide. Use them as supplied: never recolour, stretch or
/// re-space them. Wordmark: headers, sign-in. Full logo: where there is room for the descriptor.
/// Monogram: only where the name is shown nearby.
class VaayuWordmark extends StatelessWidget {
  final double height;
  final bool reversed;
  const VaayuWordmark({super.key, this.height = 28, this.reversed = false});

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Vaayu',
      image: true,
      child: Image.asset(
        (reversed || context.vc.isDarkSurface) ? 'assets/brand/wordmark_reversed.png' : 'assets/brand/wordmark.png',
        height: height,
        fit: BoxFit.contain,
        excludeFromSemantics: true,
      ),
    );
  }
}

class VaayuLogo extends StatelessWidget {
  final double width;
  final bool reversed;
  const VaayuLogo({super.key, this.width = 240, this.reversed = false});

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Vaayu Fleet Services',
      image: true,
      child: Image.asset(
        (reversed || context.vc.isDarkSurface) ? 'assets/brand/logo_full_reversed.png' : 'assets/brand/logo_full.png',
        width: width,
        fit: BoxFit.contain,
        excludeFromSemantics: true,
      ),
    );
  }
}

class VaayuMonogram extends StatelessWidget {
  final double size;
  final bool reversed;
  const VaayuMonogram({super.key, this.size = 32, this.reversed = false});

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Vaayu',
      image: true,
      child: Image.asset(
        (reversed || context.vc.isDarkSurface) ? 'assets/brand/monogram_reversed.png' : 'assets/brand/monogram.png',
        height: size,
        fit: BoxFit.contain,
        excludeFromSemantics: true,
      ),
    );
  }
}

/// "Made proudly in Bharath": sits near the logo, not part of it. Montserrat Medium per the guide.
class MadeInBharath extends StatelessWidget {
  final Color? color;
  const MadeInBharath({super.key, this.color});

  @override
  Widget build(BuildContext context) {
    return Text(
      'Made proudly in Bharath',
      textAlign: TextAlign.center,
      style: TextStyle(
        fontFamily: 'Montserrat',
        fontVariations: const [FontVariation('wght', 500)],
        fontWeight: FontWeight.w500,
        fontSize: 12,
        color: color ?? Theme.of(context).colorScheme.onSurfaceVariant,
      ),
    );
  }
}

/// The screen shown while the app starts: the wordmark, a thin progress bar and the line from the guide.
class VaayuSplash extends StatelessWidget {
  const VaayuSplash({super.key});

  @override
  Widget build(BuildContext context) {
    return const Scaffold(
      key: ValueKey('vaayu_splash'),
      body: SafeArea(
        child: Column(
          children: [
            Spacer(flex: 5),
            VaayuWordmark(height: 64),
            SizedBox(height: 28),
            SizedBox(width: 120, child: LinearProgressIndicator(minHeight: 3)),
            Spacer(flex: 4),
            MadeInBharath(),
            SizedBox(height: 24),
          ],
        ),
      ),
    );
  }
}
