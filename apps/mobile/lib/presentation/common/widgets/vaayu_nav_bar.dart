import 'package:flutter/material.dart' hide Text;
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/i18n/tr_text.dart';

/// One place in the bottom bar. The `raised` item is the orange button in the middle.
class VaayuNavItem {
  final String keyName;
  final IconData icon;
  final IconData activeIcon;
  final String label;
  final bool active;
  final bool raised;
  final VoidCallback onTap;
  const VaayuNavItem({required this.keyName, required this.icon, required this.activeIcon, required this.label, required this.active, required this.onTap, this.raised = false});
}

/// The bottom bar for Personal and Business mode: same colours, same raised orange middle button.
class VaayuNavBar extends StatelessWidget {
  final List<VaayuNavItem> items;
  final Key? barKey;
  const VaayuNavBar({super.key, required this.items, this.barKey});

  static const _orange = Color(0xFFFE8006);

  Widget _item(BuildContext context, VaayuNavItem i) {
    final c = context.vc;
    final navyC = c.primary;
    final slateC = c.textSecondary;
    if (i.raised) {
      return Expanded(
        child: Center(
          child: GestureDetector(
            key: ValueKey(i.keyName),
            onTap: i.onTap,
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              AnimatedContainer(
                duration: const Duration(milliseconds: 200),
                width: 52, height: 40,
                decoration: BoxDecoration(
                  color: i.active ? c.surfaceElevated : _orange,
                  borderRadius: BorderRadius.circular(14),
                  boxShadow: const [BoxShadow(color: Color(0x40FE8006), blurRadius: 10, offset: Offset(0, 4))],
                ),
                child: Icon(i.activeIcon, color: i.active ? _orange : c.onCta),
              ),
              const SizedBox(height: 3),
              Text(i.label, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: navyC)),
            ]),
          ),
        ),
      );
    }
    return Expanded(
      child: InkWell(
        key: ValueKey(i.keyName),
        onTap: i.onTap,
        child: Column(mainAxisSize: MainAxisSize.min, mainAxisAlignment: MainAxisAlignment.center, children: [
          Icon(i.active ? i.activeIcon : i.icon, color: i.active ? navyC : slateC, size: 24),
          const SizedBox(height: 3),
          Text(i.label, style: TextStyle(fontSize: 11, fontWeight: i.active ? FontWeight.w800 : FontWeight.w500, color: i.active ? navyC : slateC)),
          const SizedBox(height: 3),
          AnimatedContainer(
            duration: const Duration(milliseconds: 200),
            width: i.active ? 18 : 0,
            height: 3,
            decoration: BoxDecoration(color: _orange, borderRadius: BorderRadius.circular(2)),
          ),
        ]),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Material(
      key: barKey,
      color: context.vc.surface,
      elevation: 12,
      shadowColor: const Color(0x33082346),
      child: SafeArea(
        top: false,
        child: SizedBox(height: 66, child: Row(children: [for (final i in items) _item(context, i)])),
      ),
    );
  }
}
