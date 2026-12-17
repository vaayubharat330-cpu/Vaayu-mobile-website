import 'package:flutter/material.dart';
import '../../../core/theme/vaayu_theme.dart';

/// The navy balance card used for wallets in both Personal and Business mode, so the two look the same.
class VaayuNavyCard extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  const VaayuNavyCard({super.key, required this.child, this.padding = const EdgeInsets.fromLTRB(20, 20, 20, 18)});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: padding,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(24),
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: context.vc.isDarkSurface ? [context.vc.surfaceElevated, context.vc.surface] : const [Color(0xFF082346), Color(0xFF1B3A66)],
        ),
        boxShadow: context.vc.isDarkSurface ? null : const [BoxShadow(color: Color(0x33082346), blurRadius: 18, offset: Offset(0, 8))],
      ),
      child: DefaultTextStyle.merge(style: const TextStyle(color: Colors.white), child: child),
    );
  }
}
