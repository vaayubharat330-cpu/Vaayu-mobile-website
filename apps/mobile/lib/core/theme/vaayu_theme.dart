import 'package:flutter/material.dart';
import 'vaayu_colors.dart';
import 'vaayu_tokens.dart';
import 'vaayu_typography.dart';

/// Central theme factory for the Vaayu apps (brand guide v1.0).
/// Customer app: Cloud background, white cards with Navy Light borders, navy text, orange buttons
/// with navy labels. Driver app (Vaayu Partner): Cloud base with a Slate header.
class VaayuTheme {
  /// Resolves the semantic color tokens from BuildContext, falling back to brightness defaults
  static VaayuColors colorsOf(BuildContext context) {
    return Theme.of(context).extension<VaayuColors>() ??
        (Theme.of(context).brightness == Brightness.dark ? VaayuColors.dark : VaayuColors.light);
  }

  /// Dark theme: Vaayu Navy surfaces.
  static ThemeData dark() => _build(VaayuColors.dark, Brightness.dark);

  /// Light theme for the customer app.
  static ThemeData light() => _build(VaayuColors.light, Brightness.light);

  /// Light theme for the driver app: Slate header on a Cloud page.
  static ThemeData driverLight() => _build(VaayuColors.driverLight, Brightness.light);

  static ThemeData _build(VaayuColors colors, Brightness brightness) {
    final textTheme = VaayuTypography.createTextTheme(colors.textPrimary, colors.textSecondary);
    final isDark = brightness == Brightness.dark;

    final colorScheme = (isDark ? const ColorScheme.dark() : const ColorScheme.light()).copyWith(
      primary: colors.primary,
      onPrimary: colors.onPrimary,
      secondary: colors.secondary,
      onSecondary: colors.onSecondary,
      surface: colors.surface,
      onSurface: colors.textPrimary,
      error: colors.danger,
      onError: colors.onDanger,
      outline: colors.border,
    );

    final cardBorder = BorderSide(color: colors.border, width: 1);
    final fieldBorder = OutlineInputBorder(
      borderRadius: VaayuRadius.mdBorder,
      borderSide: BorderSide(color: colors.border, width: 1),
    );

    return ThemeData(
      useMaterial3: true,
      brightness: brightness,
      colorScheme: colorScheme,
      fontFamily: 'NotoSans',
      fontFamilyFallback: const ['NotoSansTelugu', 'NotoSansDevanagari'],
      scaffoldBackgroundColor: colors.background,
      textTheme: textTheme,
      extensions: <ThemeExtension<dynamic>>[colors],
      appBarTheme: AppBarTheme(
        backgroundColor: colors.header,
        foregroundColor: colors.onHeader,
        surfaceTintColor: Colors.transparent,
        elevation: VaayuElevation.flat,
        centerTitle: true,
        titleTextStyle: textTheme.titleLarge?.copyWith(color: colors.onHeader),
        iconTheme: IconThemeData(color: colors.onHeader),
      ),
      cardTheme: CardThemeData(
        color: colors.surfaceElevated,
        surfaceTintColor: Colors.transparent,
        elevation: VaayuElevation.flat,
        shape: RoundedRectangleBorder(borderRadius: VaayuRadius.lgBorder, side: cardBorder),
        margin: EdgeInsets.zero,
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: colors.cta,
          foregroundColor: colors.onCta,
          shape: const RoundedRectangleBorder(borderRadius: VaayuRadius.mdBorder),
          padding: VaayuSpacing.buttonPadding,
          textStyle: textTheme.labelLarge,
          elevation: VaayuElevation.flat,
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: colors.cta,
          foregroundColor: colors.onCta,
          shape: const RoundedRectangleBorder(borderRadius: VaayuRadius.mdBorder),
          padding: VaayuSpacing.buttonPadding,
          textStyle: textTheme.labelLarge,
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: colors.textPrimary,
          side: BorderSide(color: colors.border, width: 1.5),
          shape: const RoundedRectangleBorder(borderRadius: VaayuRadius.mdBorder),
          padding: VaayuSpacing.buttonPadding,
          textStyle: textTheme.labelLarge,
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(foregroundColor: colors.isDarkSurface ? colors.cta : colors.primary, textStyle: textTheme.labelLarge),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: colors.surface,
        border: fieldBorder,
        enabledBorder: fieldBorder,
        focusedBorder: OutlineInputBorder(
          borderRadius: VaayuRadius.mdBorder,
          borderSide: BorderSide(color: colors.isDarkSurface ? colors.cta : colors.primary, width: 2),
        ),
        labelStyle: TextStyle(color: colors.textSecondary),
        hintStyle: TextStyle(color: colors.textSecondary),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: colors.surface,
        surfaceTintColor: Colors.transparent,
        indicatorColor: colors.cta,
        iconTheme: WidgetStateProperty.resolveWith((states) =>
            IconThemeData(color: states.contains(WidgetState.selected) ? colors.onCta : colors.textSecondary)),
        labelTextStyle: WidgetStateProperty.resolveWith((states) =>
            textTheme.labelMedium?.copyWith(color: states.contains(WidgetState.selected) ? colors.textPrimary : colors.textSecondary)),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: colors.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: VaayuRadius.lgBorder, side: cardBorder),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: colors.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: const BorderRadius.vertical(top: Radius.circular(VaayuRadius.xl)),
          side: cardBorder,
        ),
      ),
      snackBarTheme: SnackBarThemeData(
        backgroundColor: isDark ? colors.surfaceElevated : const Color(0xFF082346),
        contentTextStyle: textTheme.bodyMedium?.copyWith(color: Colors.white),
        behavior: SnackBarBehavior.floating,
      ),
      chipTheme: ChipThemeData(
        backgroundColor: colors.surface,
        selectedColor: colors.primary,
        checkmarkColor: colors.onPrimary,
        side: BorderSide(color: colors.border),
        labelStyle: TextStyle(color: colors.textPrimary, fontWeight: FontWeight.w600),
        secondaryLabelStyle: TextStyle(color: colors.onPrimary, fontWeight: FontWeight.w600),
        shape: const StadiumBorder(),
      ),
      segmentedButtonTheme: SegmentedButtonThemeData(
        style: ButtonStyle(
          backgroundColor: WidgetStateProperty.resolveWith(
              (s) => s.contains(WidgetState.selected) ? colors.primary : colors.surface),
          foregroundColor: WidgetStateProperty.resolveWith(
              (s) => s.contains(WidgetState.selected) ? colors.onPrimary : colors.textPrimary),
          side: WidgetStatePropertyAll(BorderSide(color: colors.border)),
          textStyle: WidgetStatePropertyAll(textTheme.labelLarge),
        ),
      ),
      dividerTheme: DividerThemeData(color: colors.divider, thickness: 1, space: 1),
    );
  }
}
