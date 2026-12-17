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

  /// New-look customer theme: navy app bars, soft white cards, tall rounded buttons,
  /// filled fields without outlines, sheets with a drag handle. Every screen picks it up.
  static ThemeData customerFresh({bool dark = false}) {
    final c = dark ? VaayuColors.dark : VaayuColors.fresh;
    final base = _build(c, dark ? Brightness.dark : Brightness.light);
    final lineColor = dark ? c.border : const Color(0xFFE1E7F0);
    final strongLine = dark ? c.border : const Color(0xFFD3DBE6);
    final fieldFill = dark ? c.surface : const Color(0xFFF2F5FA);
    final cardFill = dark ? c.surfaceElevated : Colors.white;
    final t = base.textTheme;
    final soft = BorderSide(color: lineColor);
    final field = OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none);
    return base.copyWith(
      appBarTheme: base.appBarTheme.copyWith(
        backgroundColor: c.header,
        foregroundColor: c.onHeader,
        centerTitle: false,
        titleSpacing: 4,
        toolbarHeight: 60,
        titleTextStyle: t.titleLarge?.copyWith(color: c.onHeader, fontSize: 19),
        iconTheme: IconThemeData(color: c.onHeader),
        actionsIconTheme: IconThemeData(color: c.onHeader),
        shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(bottom: Radius.circular(20))),
      ),
      cardTheme: base.cardTheme.copyWith(
        elevation: 0,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20), side: soft),
      ),
      floatingActionButtonTheme: FloatingActionButtonThemeData(backgroundColor: c.cta, foregroundColor: c.onCta, elevation: 2, extendedTextStyle: const TextStyle(fontWeight: FontWeight.w800)),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: c.cta,
          foregroundColor: c.onCta,
          minimumSize: const Size(64, 52),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          textStyle: t.labelLarge?.copyWith(fontSize: 15, fontWeight: FontWeight.w800),
          elevation: 0,
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: c.cta,
          foregroundColor: c.onCta,
          minimumSize: const Size(64, 52),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          textStyle: t.labelLarge?.copyWith(fontSize: 15, fontWeight: FontWeight.w800),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: c.textPrimary,
          backgroundColor: cardFill,
          minimumSize: const Size(64, 52),
          side: BorderSide(color: strongLine, width: 1.2),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          textStyle: t.labelLarge?.copyWith(fontSize: 15, fontWeight: FontWeight.w700),
        ),
      ),
      inputDecorationTheme: base.inputDecorationTheme.copyWith(
        filled: true,
        fillColor: fieldFill,
        border: field,
        enabledBorder: field,
        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: c.cta, width: 2)),
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
      ),
      listTileTheme: ListTileThemeData(
        iconColor: c.primary,
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 2),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        titleTextStyle: t.titleMedium?.copyWith(fontWeight: FontWeight.w700),
        subtitleTextStyle: t.bodyMedium,
      ),
      bottomSheetTheme: base.bottomSheetTheme.copyWith(
        showDragHandle: true,
        dragHandleColor: dark ? c.textTertiary : const Color(0xFFC9D2DF),
        shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(28))),
      ),
      dialogTheme: base.dialogTheme.copyWith(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
      ),
      chipTheme: base.chipTheme.copyWith(
        backgroundColor: cardFill,
        side: soft,
        selectedColor: c.primary,
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      ),
      switchTheme: SwitchThemeData(
        thumbColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? c.primary : cardFill),
        trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? c.cta : strongLine),
        trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
      ),
      tabBarTheme: TabBarThemeData(
        labelColor: c.primary,
        unselectedLabelColor: c.textSecondary,
        indicatorColor: c.cta,
        indicatorSize: TabBarIndicatorSize.label,
        labelStyle: t.labelLarge?.copyWith(fontWeight: FontWeight.w800),
        dividerColor: Colors.transparent,
      ),
    );
  }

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
      borderRadius: BorderRadius.circular(14),
      borderSide: colors.isDarkSurface ? BorderSide(color: colors.border, width: 1) : BorderSide.none,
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
        shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(bottom: Radius.circular(20))),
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
        fillColor: colors.isDarkSurface ? colors.surface : const Color(0xFFF2F5FA),
        border: fieldBorder,
        enabledBorder: fieldBorder,
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide(color: colors.cta, width: 2),
        ),
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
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

/// Short access to the Vaayu colour tokens: `context.vc.surface`, `context.vc.textPrimary`.
extension VaayuContextColors on BuildContext {
  VaayuColors get vc => VaayuTheme.colorsOf(this);
}
