import 'package:flutter/material.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../common/widgets/vaayu_card.dart';
import '../../common/widgets/metric_chip.dart';
import '../../../domain/customer/customer_models.dart';

/// Vehicle picker for a parcel booking. The list and capacities come from the server (/api/vehicles).
class VehicleTierSelector extends StatelessWidget {
  final List<VehicleOption> vehicles;
  final String? selectedVehicleId;
  final ValueChanged<String> onTierSelected;
  final Map<String, double>? estimatedFares;

  const VehicleTierSelector({
    super.key,
    required this.vehicles,
    required this.selectedVehicleId,
    required this.onTierSelected,
    this.estimatedFares,
  });

  static IconData iconFor(VehicleOption v) {
    final id = v.id.toLowerCase();
    if (id.contains('2w')) return Icons.two_wheeler;
    if (id.contains('3w')) return Icons.electric_rickshaw;
    return Icons.local_shipping_outlined;
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Choose a vehicle',
          style: TextStyle(
            fontSize: 15,
            fontWeight: FontWeight.w700,
            color: colors.textPrimary,
          ),
        ),
        const SizedBox(height: VaayuSpacing.sm),
        ...vehicles.map((tier) {
          final isSelected = tier.id == selectedVehicleId;
          final fare = estimatedFares?[tier.id];

          return Padding(
            padding: const EdgeInsets.only(bottom: VaayuSpacing.sm),
            child: VaayuCard(
              key: ValueKey('vehicle_${tier.id}'),
              onTap: () => onTierSelected(tier.id),
              borderColor: isSelected ? colors.primary : colors.border,
              backgroundColor: isSelected ? colors.primary.withValues(alpha: 0.08) : colors.surfaceElevated,
              padding: const EdgeInsets.symmetric(horizontal: VaayuSpacing.md, vertical: VaayuSpacing.sm * 1.5),
              child: Row(
                children: [
                  Container(
                    width: 44,
                    height: 44,
                    decoration: BoxDecoration(
                      color: isSelected ? colors.primary.withValues(alpha: 0.15) : colors.surface,
                      borderRadius: VaayuRadius.mdBorder,
                    ),
                    child: Icon(
                      iconFor(tier),
                      color: isSelected ? colors.primary : colors.textPrimary,
                      size: 26,
                    ),
                  ),
                  const SizedBox(width: VaayuSpacing.md),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          tier.name,
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w700,
                            color: colors.textPrimary,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          [tier.capacityLabel, tier.description].where((t) => t.isNotEmpty).join(' • '),
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 12,
                            color: colors.textSecondary,
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (fare != null)
                    MetricChip(
                      value: '₹${fare.toStringAsFixed(0)}',
                      accentColor: isSelected ? colors.primary : colors.textPrimary,
                    )
                  else
                    Icon(
                      isSelected ? Icons.radio_button_checked : Icons.radio_button_off,
                      color: isSelected ? colors.primary : colors.textTertiary,
                      size: 20,
                    ),
                ],
              ),
            ),
          );
        }),
      ],
    );
  }
}
