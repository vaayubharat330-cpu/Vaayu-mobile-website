import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/customer/customer_models.dart';
import '../../common/widgets/vaayu_button.dart';
import '../../common/widgets/status_badge.dart';

/// Modal bottom sheet displaying transparent fare breakdown from authoritative server estimate.
class FareBreakdownSheet extends StatelessWidget {
  final FareEstimateResult estimate;

  const FareBreakdownSheet({
    super.key,
    required this.estimate,
  });

  static Future<void> show(BuildContext context, FareEstimateResult estimate) {
    return showModalBottomSheet(
      context: context,
      backgroundColor: Colors.transparent,
      isScrollControlled: true,
      builder: (ctx) => FareBreakdownSheet(estimate: estimate),
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final breakdown = estimate.fareBreakdown ?? {};

    // Only what the server priced: no made-up defaults.
    final baseFare = (breakdown['baseFare'] as num?)?.toDouble() ?? 0.0;
    final distanceFare = (breakdown['distanceFare'] as num?)?.toDouble() ?? 0.0;
    final outstationCharge = (breakdown['outstationCharge'] as num?)?.toDouble() ?? 0.0;
    final previousCancellationFee = estimate.previousCancellationFee;
    final timeFare = (breakdown['timeFare'] as num?)?.toDouble() ?? 0.0;
    final helperFee = (breakdown['helperFee'] as num?)?.toDouble() ?? 0.0;
    final extraDropsFee = (breakdown['extraDropsFee'] as num?)?.toDouble() ?? 0.0;
    final waitingFee = (breakdown['waitingFee'] as num?)?.toDouble() ?? 0.0;
    final tollFee = (breakdown['tollFee'] as num?)?.toDouble() ?? 0.0;
    final surgeAdjustment = (breakdown['surgeAdjustment'] as num?)?.toDouble() ?? 0.0;
    final surgeMultiplier = (breakdown['surgeMultiplier'] as num?)?.toDouble() ?? 1.0;
    final hasSurge = surgeMultiplier > 1.0 || surgeAdjustment > 0;
    // Priced by the Vaayu engines: the driver keeps the driver fare; the platform fee and GST are added on top.
    final platformFee = (breakdown['platformFee'] as num?)?.toDouble();
    final platformFeeGst = (breakdown['platformFeeGst'] as num?)?.toDouble() ?? 0.0;
    final fareGst = (breakdown['fareGst'] as num?)?.toDouble() ?? 0.0;
    final surgeTypes = (breakdown['appliedSurges'] as List?)?.whereType<Map>().map((s) => s['type']).toSet() ?? const {};
    final surgeLabel = surgeTypes.contains('NIGHT')
        ? 'Night charge'
        : surgeTypes.contains('RAIN')
            ? 'Rain charge'
            : surgeTypes.contains('PEAK_HOURS')
                ? 'Peak hours charge'
                : 'Demand adjustment';
    final farPickupCharge = (breakdown['farPickupCharge'] as num?)?.toDouble() ?? 0.0;
    final stopsCount = (breakdown['stopsCount'] as num?)?.toInt() ?? 0;
    final totalFare = (estimate.estimatedFare ?? 0.0) + previousCancellationFee;

    return Container(
      decoration: BoxDecoration(
        color: colors.surfaceElevated,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(VaayuRadius.xl)),
        border: Border.all(color: colors.border),
      ),
      padding: const EdgeInsets.all(VaayuSpacing.lg),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 36,
                height: 4,
                decoration: BoxDecoration(
                  color: colors.border,
                  borderRadius: VaayuRadius.pillBorder,
                ),
              ),
            ),
            const SizedBox(height: VaayuSpacing.md),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Text(
                    'Fare breakdown',
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w700,
                      color: colors.textPrimary,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                if (hasSurge)
                  StatusBadge(
                    label: '${surgeMultiplier.toStringAsFixed(1)}x Surge',
                    type: StatusBadgeType.warning,
                  )
                else
                  const StatusBadge(
                    label: 'Guaranteed',
                    type: StatusBadgeType.online,
                  ),
              ],
            ),
            const SizedBox(height: VaayuSpacing.sm),
            Text(
              'Distance: ${estimate.distanceKm?.toStringAsFixed(1) ?? "--"} km • Duration: ~${estimate.durationMins?.toStringAsFixed(0) ?? "--"} mins',
              style: TextStyle(
                fontSize: 13,
                color: colors.textSecondary,
              ),
            ),
            const SizedBox(height: VaayuSpacing.md),
            const Divider(),
            const SizedBox(height: VaayuSpacing.sm),
            _buildRow('Base Fare', '₹${baseFare.toStringAsFixed(2)}', colors),
            _buildRow('Distance Charge', '₹${distanceFare.toStringAsFixed(2)}', colors),
            if (timeFare > 0)
              _buildRow('Transit Time Charge', '₹${timeFare.toStringAsFixed(2)}', colors),
            if (helperFee > 0)
              _buildRow('Loading Helper Fee', '₹${helperFee.toStringAsFixed(2)}', colors),
            if (extraDropsFee > 0)
              _buildRow('Extra Stops Fee', '₹${extraDropsFee.toStringAsFixed(2)}', colors),
            if (waitingFee > 0)
              _buildRow('Waiting Time Charge', '₹${waitingFee.toStringAsFixed(2)}', colors),
            if (tollFee > 0)
              _buildRow('Toll & Zone Fee', '₹${tollFee.toStringAsFixed(2)}', colors),
            if (outstationCharge > 0)
              _buildRow('Outstation charge (driver allowance & return trip)', '₹${outstationCharge.toStringAsFixed(2)}', colors),
            if (farPickupCharge > 0)
              _buildRow('Far pickup (nearest driver over 3 km away)', '₹${farPickupCharge.toStringAsFixed(2)}', colors),
            if (previousCancellationFee > 0)
              _buildRow('Unpaid charges from an earlier order', '₹${previousCancellationFee.toStringAsFixed(2)}', colors, valueColor: colors.warning),
            if (hasSurge)
              _buildRow(
                surgeTypes.isNotEmpty ? surgeLabel : 'Dynamic Demand Adjustment (${surgeMultiplier.toStringAsFixed(1)}x)',
                surgeAdjustment > 0 ? '₹${surgeAdjustment.toStringAsFixed(2)}' : 'Applied',
                colors,
                valueColor: colors.warning,
              ),
            if (platformFee == null)
              _buildRow('Platform & Regulatory Compliance', 'Included', colors)
            else ...[
              _buildRow('Platform fee', '₹${platformFee.toStringAsFixed(2)}', colors),
              _buildRow('GST on platform fee (18%)', '₹${platformFeeGst.toStringAsFixed(2)}', colors),
              if (fareGst > 0) _buildRow('GST on transport (5%)', '₹${fareGst.toStringAsFixed(2)}', colors),
            ],
            const SizedBox(height: VaayuSpacing.sm),
            const Divider(),
            const SizedBox(height: VaayuSpacing.sm),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Text(
                    'Total Estimated Fare',
                    style: TextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w800,
                      color: colors.textPrimary,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Text(
                  '₹${totalFare.toStringAsFixed(2)}',
                  style: TextStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.w900,
                    color: colors.primary,
                  ),
                ),
              ],
            ),
            const SizedBox(height: VaayuSpacing.sm),
            Text(
              [
                'Tolls are not included; pay them on the way if the route has any.',
                if (stopsCount > 0) 'At each stop the first 3 minutes of waiting are free, then a per-minute charge applies.',
                'Waiting beyond the free time is added to the final bill.',
                'This price is held for 5 minutes.',
              ].join('\n'),
              key: const ValueKey('fare_notes'),
              style: TextStyle(fontSize: 12, color: colors.textSecondary),
            ),
            const SizedBox(height: VaayuSpacing.lg),
            VaayuButton(
              label: 'Close',
              variant: VaayuButtonVariant.outlined,
              onPressed: () => Navigator.of(context).pop(),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildRow(String label, String value, dynamic colors, {Color? valueColor}) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4.0),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Expanded(
            child: Text(label, style: TextStyle(fontSize: 14, color: colors.textSecondary)),
          ),
          const SizedBox(width: 8),
          Text(
            value,
            style: TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w600,
              color: valueColor ?? colors.textPrimary,
            ),
          ),
        ],
      ),
    );
  }
}
