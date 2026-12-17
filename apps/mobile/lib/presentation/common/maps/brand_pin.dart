import 'package:flutter/widgets.dart';

import '../../../core/theme/vaayu_colors.dart';

/// The Vaayu pin for pickup and drop points: navy with a white ring in light mode,
/// orange with a navy ring in dark mode. The tip sits at the bottom centre.
class BrandPin {
  BrandPin._();

  /// Width over height of the pin image.
  static const double aspect = 240 / 321;

  static const Color _navy = Color(0xFF082346);
  static const Color _orange = Color(0xFFFE8006);

  /// Route line: Vaayu Orange in dark mode, Vaayu Navy in light mode.
  static Color routeColor(VaayuColors colors) => isDark(colors) ? _orange : _navy;

  /// A very thin Vaayu Orange edge around the navy route in light mode (none in dark mode).
  static Color? routeEdge(VaayuColors colors) => isDark(colors) ? null : _orange;

  static bool isDark(VaayuColors colors) => colors.background.computeLuminance() < 0.3;

  static String asset(VaayuColors colors) =>
      isDark(colors) ? 'assets/brand/pin_dark.png' : 'assets/brand/pin_light.png';

  static Widget image(VaayuColors colors, {required double width, Key? key}) => Image.asset(
        asset(colors),
        key: key,
        width: width,
        height: width / aspect,
        fit: BoxFit.contain,
        excludeFromSemantics: true,
      );
}
