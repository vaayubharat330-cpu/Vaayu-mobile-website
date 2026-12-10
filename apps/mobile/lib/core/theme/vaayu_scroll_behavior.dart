import 'package:flutter/material.dart';

/// Scrolling stops at the top and bottom of a screen instead of stretching like rubber and springing back.
class VaayuScrollBehavior extends MaterialScrollBehavior {
  const VaayuScrollBehavior();

  @override
  Widget buildOverscrollIndicator(BuildContext context, Widget child, ScrollableDetails details) => child;

  @override
  ScrollPhysics getScrollPhysics(BuildContext context) => const ClampingScrollPhysics();
}
