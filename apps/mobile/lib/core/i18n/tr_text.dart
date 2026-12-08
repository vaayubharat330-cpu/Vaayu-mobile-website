import 'package:flutter/material.dart' as m;
import 'package:flutter/widgets.dart';

import 'app_language.dart';

/// A drop-in for Flutter's `Text` that shows the plain string in the chosen language
/// (through [tr]). Screens hide Flutter's own `Text` and import this one, so every label that
/// matches a translation changes language without each call being wrapped by hand. A string with
/// no translation shows as written.
class Text extends StatelessWidget {
  const Text(
    this.data, {
    super.key,
    this.style,
    this.strutStyle,
    this.textAlign,
    this.textDirection,
    this.locale,
    this.softWrap,
    this.overflow,
    this.textScaler,
    this.maxLines,
    this.semanticsLabel,
    this.textWidthBasis,
    this.textHeightBehavior,
    this.selectionColor,
  }) : textSpan = null;

  const Text.rich(
    InlineSpan this.textSpan, {
    super.key,
    this.style,
    this.strutStyle,
    this.textAlign,
    this.textDirection,
    this.locale,
    this.softWrap,
    this.overflow,
    this.textScaler,
    this.maxLines,
    this.semanticsLabel,
    this.textWidthBasis,
    this.textHeightBehavior,
    this.selectionColor,
  }) : data = null;

  final String? data;
  final InlineSpan? textSpan;
  final TextStyle? style;
  final StrutStyle? strutStyle;
  final TextAlign? textAlign;
  final TextDirection? textDirection;
  final Locale? locale;
  final bool? softWrap;
  final TextOverflow? overflow;
  final TextScaler? textScaler;
  final int? maxLines;
  final String? semanticsLabel;
  final TextWidthBasis? textWidthBasis;
  final TextHeightBehavior? textHeightBehavior;
  final Color? selectionColor;

  @override
  Widget build(BuildContext context) {
    final span = textSpan;
    if (span != null) {
      return m.Text.rich(span,
          style: style, strutStyle: strutStyle, textAlign: textAlign, textDirection: textDirection, locale: locale,
          softWrap: softWrap, overflow: overflow, textScaler: textScaler, maxLines: maxLines,
          semanticsLabel: semanticsLabel, textWidthBasis: textWidthBasis, textHeightBehavior: textHeightBehavior,
          selectionColor: selectionColor);
    }
    // Listens to the language itself, so a `const Text(...)` that Flutter would not rebuild still
    // changes language the moment the person picks one.
    return ValueListenableBuilder<String>(
      valueListenable: AppLanguage.code,
      builder: (_, __, ___) => m.Text(tr(data ?? ''),
          style: style, strutStyle: strutStyle, textAlign: textAlign, textDirection: textDirection, locale: locale,
          softWrap: softWrap, overflow: overflow, textScaler: textScaler, maxLines: maxLines,
          semanticsLabel: semanticsLabel, textWidthBasis: textWidthBasis, textHeightBehavior: textHeightBehavior,
          selectionColor: selectionColor),
    );
  }
}
