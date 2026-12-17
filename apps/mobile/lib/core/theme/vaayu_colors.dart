import 'package:flutter/material.dart';

/// Semantic color tokens for the Vaayu Design System.
/// Provides centralized access to brand, semantic, surface, and high-contrast color roles.
class VaayuColors extends ThemeExtension<VaayuColors> {
  final Color primary;
  final Color onPrimary;
  final Color secondary;
  final Color onSecondary;
  /// Call-to-action fill (Vaayu Orange) and its label colour (Vaayu Navy): brand rule, never white on orange.
  final Color cta;
  final Color onCta;
  /// Header bar colours (Slate in the driver app, Navy in the customer app).
  final Color header;
  final Color onHeader;
  final Color surface;
  final Color surfaceElevated;
  final Color background;
  final Color onBackground;
  final Color success;
  final Color onSuccess;
  final Color warning;
  final Color onWarning;
  final Color danger;
  final Color onDanger;
  final Color textPrimary;
  final Color textSecondary;
  final Color textTertiary;
  final Color border;
  final Color divider;

  const VaayuColors({
    required this.primary,
    required this.onPrimary,
    required this.secondary,
    required this.onSecondary,
    required this.cta,
    required this.onCta,
    required this.header,
    required this.onHeader,
    required this.surface,
    required this.surfaceElevated,
    required this.background,
    required this.onBackground,
    required this.success,
    required this.onSuccess,
    required this.warning,
    required this.onWarning,
    required this.danger,
    required this.onDanger,
    required this.textPrimary,
    required this.textSecondary,
    required this.textTertiary,
    required this.border,
    required this.divider,
  });

  /// Dark palette: near-black surfaces with Cloud text, Slate for secondary text and borders,
  /// orange calls to action with navy labels. Navy appears only as the label colour on orange and on Cloud.
  static const dark = VaayuColors(
    primary: Color(0xFFF2F5FA), // Cloud: selected pills, active icons
    onPrimary: Color(0xFF082346), // Navy label on Cloud
    secondary: Color(0xFFFE8006), // Vaayu Orange (fine on black: 8:1)
    onSecondary: Color(0xFF082346),
    cta: Color(0xFFFE8006),
    onCta: Color(0xFF082346),
    header: Color(0xFF10151D),
    onHeader: Color(0xFFF2F5FA),
    surface: Color(0xFF161B24),
    surfaceElevated: Color(0xFF1C2230),
    background: Color(0xFF0B0E14),
    onBackground: Color(0xFFF2F5FA),
    success: Color(0xFF4CD08A),
    onSuccess: Color(0xFF082346),
    warning: Color(0xFFFE8006),
    onWarning: Color(0xFF082346),
    danger: Color(0xFFFF8A80),
    onDanger: Color(0xFF082346),
    textPrimary: Color(0xFFF2F5FA),
    textSecondary: Color(0xFFA3B0C4), // light Slate
    textTertiary: Color(0xFF8493AA),
    border: Color(0xFF2B3444),
    divider: Color(0xFF232B38),
  );

  /// Light palette (customer app): Cloud background, white cards, Navy Light borders,
  /// navy text, Slate secondary text, orange calls to action with navy labels.
  static const light = VaayuColors(
    primary: Color(0xFF082346), // Vaayu Navy
    onPrimary: Color(0xFFFFFFFF),
    secondary: Color(0xFFB05804), // Deep Orange: the only orange allowed for text on light (4.5:1+)
    onSecondary: Color(0xFFFFFFFF),
    cta: Color(0xFFFE8006), // Vaayu Orange
    onCta: Color(0xFF082346),
    header: Color(0xFFF2F5FA), // Cloud, same as the page
    onHeader: Color(0xFF082346),
    surface: Color(0xFFFFFFFF),
    surfaceElevated: Color(0xFFFFFFFF),
    background: Color(0xFFF2F5FA), // Cloud
    onBackground: Color(0xFF082346),
    success: Color(0xFF1B7F3B),
    onSuccess: Color(0xFFFFFFFF),
    warning: Color(0xFFB05804),
    onWarning: Color(0xFFFFFFFF),
    danger: Color(0xFFC62828),
    onDanger: Color(0xFFFFFFFF),
    textPrimary: Color(0xFF082346),
    textSecondary: Color(0xFF5A6A82), // Slate
    textTertiary: Color(0xFF5A6A82),
    border: Color(0xFF1B3A66), // Navy Light
    divider: Color(0xFFD9E0EB),
  );

  /// New-look customer palette: navy headers with white text, white cards with soft hairlines
  /// instead of navy outlines, Cloud page, orange calls to action with navy labels.
  static const fresh = VaayuColors(
    primary: Color(0xFF082346),
    onPrimary: Color(0xFFFFFFFF),
    secondary: Color(0xFFB05804),
    onSecondary: Color(0xFFFFFFFF),
    cta: Color(0xFFFE8006),
    onCta: Color(0xFF082346),
    header: Color(0xFF082346),
    onHeader: Color(0xFFFFFFFF),
    surface: Color(0xFFFFFFFF),
    surfaceElevated: Color(0xFFFFFFFF),
    background: Color(0xFFF2F5FA),
    onBackground: Color(0xFF082346),
    success: Color(0xFF1B7F3B),
    onSuccess: Color(0xFFFFFFFF),
    warning: Color(0xFFB05804),
    onWarning: Color(0xFFFFFFFF),
    danger: Color(0xFFC62828),
    onDanger: Color(0xFFFFFFFF),
    textPrimary: Color(0xFF082346),
    textSecondary: Color(0xFF5A6A82),
    textTertiary: Color(0xFF5A6A82),
    border: Color(0xFFE1E7F0),
    divider: Color(0xFFEAEFF5),
  );

  /// Driver light palette (Vaayu Partner): Cloud base, Navy header, same as the customer app.
  /// Anything a driver must read at a glance goes on Cloud or white in navy (14:1), not on Slate.
  static const driverLight = VaayuColors(
    primary: Color(0xFF082346),
    onPrimary: Color(0xFFFFFFFF),
    secondary: Color(0xFFB05804),
    onSecondary: Color(0xFFFFFFFF),
    cta: Color(0xFFFE8006),
    onCta: Color(0xFF082346),
    header: Color(0xFF082346), // Navy, same as the customer app
    onHeader: Color(0xFFFFFFFF),
    surface: Color(0xFFFFFFFF),
    surfaceElevated: Color(0xFFFFFFFF),
    background: Color(0xFFF2F5FA),
    onBackground: Color(0xFF082346),
    success: Color(0xFF1B7F3B),
    onSuccess: Color(0xFFFFFFFF),
    warning: Color(0xFFB05804),
    onWarning: Color(0xFFFFFFFF),
    danger: Color(0xFFC62828),
    onDanger: Color(0xFFFFFFFF),
    textPrimary: Color(0xFF082346),
    textSecondary: Color(0xFF5A6A82),
    textTertiary: Color(0xFF5A6A82),
    border: Color(0xFFC3CCDA),
    divider: Color(0xFFD9E0EB),
  );

  /// True for the dark palette (orange is allowed as text/accents on navy).
  bool get isDarkSurface => background.computeLuminance() < 0.2;

  @override
  ThemeExtension<VaayuColors> copyWith({
    Color? primary,
    Color? onPrimary,
    Color? secondary,
    Color? onSecondary,
    Color? cta,
    Color? onCta,
    Color? header,
    Color? onHeader,
    Color? surface,
    Color? surfaceElevated,
    Color? background,
    Color? onBackground,
    Color? success,
    Color? onSuccess,
    Color? warning,
    Color? onWarning,
    Color? danger,
    Color? onDanger,
    Color? textPrimary,
    Color? textSecondary,
    Color? textTertiary,
    Color? border,
    Color? divider,
  }) {
    return VaayuColors(
      primary: primary ?? this.primary,
      onPrimary: onPrimary ?? this.onPrimary,
      secondary: secondary ?? this.secondary,
      onSecondary: onSecondary ?? this.onSecondary,
      cta: cta ?? this.cta,
      onCta: onCta ?? this.onCta,
      header: header ?? this.header,
      onHeader: onHeader ?? this.onHeader,
      surface: surface ?? this.surface,
      surfaceElevated: surfaceElevated ?? this.surfaceElevated,
      background: background ?? this.background,
      onBackground: onBackground ?? this.onBackground,
      success: success ?? this.success,
      onSuccess: onSuccess ?? this.onSuccess,
      warning: warning ?? this.warning,
      onWarning: onWarning ?? this.onWarning,
      danger: danger ?? this.danger,
      onDanger: onDanger ?? this.onDanger,
      textPrimary: textPrimary ?? this.textPrimary,
      textSecondary: textSecondary ?? this.textSecondary,
      textTertiary: textTertiary ?? this.textTertiary,
      border: border ?? this.border,
      divider: divider ?? this.divider,
    );
  }

  @override
  ThemeExtension<VaayuColors> lerp(ThemeExtension<VaayuColors>? other, double t) {
    if (other is! VaayuColors) return this;
    return VaayuColors(
      primary: Color.lerp(primary, other.primary, t)!,
      onPrimary: Color.lerp(onPrimary, other.onPrimary, t)!,
      secondary: Color.lerp(secondary, other.secondary, t)!,
      onSecondary: Color.lerp(onSecondary, other.onSecondary, t)!,
      cta: Color.lerp(cta, other.cta, t)!,
      onCta: Color.lerp(onCta, other.onCta, t)!,
      header: Color.lerp(header, other.header, t)!,
      onHeader: Color.lerp(onHeader, other.onHeader, t)!,
      surface: Color.lerp(surface, other.surface, t)!,
      surfaceElevated: Color.lerp(surfaceElevated, other.surfaceElevated, t)!,
      background: Color.lerp(background, other.background, t)!,
      onBackground: Color.lerp(onBackground, other.onBackground, t)!,
      success: Color.lerp(success, other.success, t)!,
      onSuccess: Color.lerp(onSuccess, other.onSuccess, t)!,
      warning: Color.lerp(warning, other.warning, t)!,
      onWarning: Color.lerp(onWarning, other.onWarning, t)!,
      danger: Color.lerp(danger, other.danger, t)!,
      onDanger: Color.lerp(onDanger, other.onDanger, t)!,
      textPrimary: Color.lerp(textPrimary, other.textPrimary, t)!,
      textSecondary: Color.lerp(textSecondary, other.textSecondary, t)!,
      textTertiary: Color.lerp(textTertiary, other.textTertiary, t)!,
      border: Color.lerp(border, other.border, t)!,
      divider: Color.lerp(divider, other.divider, t)!,
    );
  }
}
