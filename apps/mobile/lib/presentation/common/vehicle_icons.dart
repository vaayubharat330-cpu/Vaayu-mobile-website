import 'package:flutter/material.dart';

/// One icon per vehicle class, from the catalog id (v_2w, v_mini_3w, v_3w, v_ace, v_pickup_8ft …),
/// so a truck driver never sees a motorbike.
IconData vehicleIconFor(String? vehicleId) {
  final id = (vehicleId ?? '').toLowerCase();
  if (id.isEmpty) return Icons.local_shipping_outlined;
  if (id.contains('2w')) return Icons.two_wheeler;
  if (id.contains('3w')) return Icons.electric_rickshaw;
  return Icons.local_shipping_outlined;
}
