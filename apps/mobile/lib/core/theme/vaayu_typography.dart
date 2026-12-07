import 'dart:ui' show FontVariation;
import 'package:flutter/material.dart';

/// Vaayu type system (brand guide v1.0): Montserrat for headlines, Noto Sans for everything the
/// person reads in the app, with Noto Sans Telugu and Devanagari as fallbacks so Telugu and Hindi
/// match in weight and colour. No letter-spacing and no italics, because Indian scripts break with them.
class VaayuTypography {
  static const _body = 'NotoSans';
  static const _display = 'Montserrat';
  static const _fallback = <String>['NotoSansTelugu', 'NotoSansDevanagari'];

  static TextStyle _style({
    required String family,
    required double size,
    required double height,
    required int weight,
    required Color color,
  }) {
    return TextStyle(
      fontFamily: family,
      fontFamilyFallback: _fallback,
      fontSize: size,
      height: height / size,
      fontWeight: FontWeight.values[(weight ~/ 100) - 1],
      fontVariations: [FontVariation('wght', weight.toDouble())],
      letterSpacing: 0,
      color: color,
    );
  }

  static TextTheme createTextTheme(Color textPrimary, Color textSecondary) {
    TextStyle d(double s, double h, int w, Color c) => _style(family: _display, size: s, height: h, weight: w, color: c);
    TextStyle b(double s, double h, int w, Color c) => _style(family: _body, size: s, height: h, weight: w, color: c);
    return TextTheme(
      displayLarge: d(48, 52, 800, textPrimary), // Display
      displayMedium: d(40, 46, 800, textPrimary),
      displaySmall: d(32, 38, 700, textPrimary),
      headlineLarge: d(32, 38, 700, textPrimary), // Heading 1
      headlineMedium: d(22, 28, 700, textPrimary), // Heading 2
      headlineSmall: d(20, 26, 700, textPrimary),
      titleLarge: d(20, 26, 700, textPrimary), // app bar titles
      titleMedium: b(16, 24, 600, textPrimary),
      titleSmall: b(14, 20, 600, textPrimary),
      bodyLarge: b(16, 24, 400, textPrimary), // Body
      bodyMedium: b(14, 20, 400, textSecondary),
      bodySmall: b(12, 16, 400, textSecondary), // Caption
      labelLarge: b(14, 20, 600, textPrimary), // Label and button
      labelMedium: b(12, 16, 600, textSecondary),
      labelSmall: b(12, 16, 400, textSecondary),
    );
  }

  /// Key info a driver must read at a glance (address, fare, codes): Noto Sans Medium 18/26.
  static TextStyle keyInfo(Color color) => _style(family: _body, size: 18, height: 26, weight: 500, color: color);
}
