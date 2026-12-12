import 'dart:async';
import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/driver/driver_models.dart';
import '../../common/widgets/metric_chip.dart';
import '../../common/widgets/vaayu_button.dart';
import '../../common/widgets/vaayu_card.dart';
import 'dart:math' as math;
import '../../common/widgets/live_trip_map.dart';
import '../../../core/i18n/app_language.dart';
import '../../../domain/driver/order_alert.dart';

/// Incoming Dispatch Offer Sheet.
///
/// Displays dispatched ride offer with:
/// - Authoritative fare earnings & trip distance
/// - Circular countdown timer synced to server expiration timestamp
/// - Realtime route origin & destination waypoints
/// - One-tap Accept and Decline actions
double _kmBetween((double, double) a, (double, double) b) {
  const r = 6371.0;
  double rad(double d) => d * math.pi / 180;
  final dLat = rad(b.$1 - a.$1), dLng = rad(b.$2 - a.$2);
  final h = math.sin(dLat / 2) * math.sin(dLat / 2) + math.cos(rad(a.$1)) * math.cos(rad(b.$1)) * math.sin(dLng / 2) * math.sin(dLng / 2);
  return 2 * r * math.asin(math.sqrt(h));
}

class DriverIncomingOfferSheet extends StatefulWidget {
  final DriverOffer offer;
  final VoidCallback onAccept;
  final VoidCallback onDecline;
  final bool isAccepting;
  final Duration serverClockOffset;
  final int? initialRemainingSeconds;

  final bool enableTimer;

  /// Road route for the preview map. Without it the offer shows no map.
  final RouteLoader? loadRoute;

  /// Where the driver is now, to show how far the pickup is.
  final (double, double)? driverAt;

  const DriverIncomingOfferSheet({
    super.key,
    required this.offer,
    required this.onAccept,
    required this.onDecline,
    this.isAccepting = false,
    this.serverClockOffset = Duration.zero,
    this.initialRemainingSeconds,
    this.enableTimer = true,
    this.loadRoute,
    this.driverAt,
  });

  @override
  State<DriverIncomingOfferSheet> createState() => _DriverIncomingOfferSheetState();
}

class _DriverIncomingOfferSheetState extends State<DriverIncomingOfferSheet> {
  Timer? _countdownTimer;
  late int _remainingSeconds;
  /// The full countdown, for the progress bar: the time the offer had when it was shown.
  int _totalDurationSeconds = 45;

  @override
  void initState() {
    super.initState();
    OrderAlert.play(orderId: widget.offer.orderId, fare: widget.offer.estimatedFare);
    _remainingSeconds = widget.initialRemainingSeconds ??
        widget.offer.remainingSeconds(widget.serverClockOffset);
    if (_remainingSeconds <= 0 && widget.initialRemainingSeconds == null) {
      _remainingSeconds = _totalDurationSeconds;
    }
    if (_remainingSeconds > _totalDurationSeconds) _totalDurationSeconds = _remainingSeconds;
    if (_remainingSeconds > 0) {
      _startTimer();
    }
  }

  @override
  void didUpdateWidget(covariant DriverIncomingOfferSheet oldWidget) {
    super.didUpdateWidget(oldWidget);
    // A re-offer of the same order carries a new deadline: restart the countdown for it.
    if (oldWidget.offer.orderId != widget.offer.orderId ||
        oldWidget.initialRemainingSeconds != widget.initialRemainingSeconds ||
        (widget.offer.expiresAt.difference(oldWidget.offer.expiresAt).inSeconds).abs() >= 3) {
      _remainingSeconds = widget.initialRemainingSeconds ??
          widget.offer.remainingSeconds(widget.serverClockOffset);
      _countdownTimer?.cancel();
      if (_remainingSeconds > 0) {
        _startTimer();
      }
    }
  }

  void _startTimer() {
    if (!widget.enableTimer) return;
    _countdownTimer?.cancel();
    _countdownTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) return;
      setState(() {
        if (_remainingSeconds > 0) {
          _remainingSeconds--;
        } else {
          _countdownTimer?.cancel();
        }
      });
    });
  }

  @override
  void dispose() {
    _countdownTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final isExpired = _remainingSeconds <= 0;
    final progress = (_remainingSeconds / _totalDurationSeconds).clamp(0.0, 1.0);
    final offer = widget.offer;
    final pickupKm = widget.driverAt == null
        ? null
        : _kmBetween(widget.driverAt!, (offer.pickupLat, offer.pickupLng));
    final low = _remainingSeconds <= 10;

    Widget label(String t) => Text(t,
        style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 0.8, color: colors.textTertiary));
    Widget address(String t) => Text(t,
        maxLines: 2,
        overflow: TextOverflow.ellipsis,
        style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: colors.textPrimary));

    return VaayuCard(
      elevation: VaayuElevation.high,
      backgroundColor: colors.surfaceElevated,
      borderColor: isExpired ? colors.border : colors.primary.withValues(alpha: 0.6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // One decision: what you earn, how far, and how long you have to answer.
          Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(
                  color: isExpired ? colors.surface : colors.primary.withValues(alpha: 0.15),
                  borderRadius: VaayuRadius.smBorder,
                ),
                child: Text(
                  isExpired ? 'Offer expired' : 'New delivery request',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: isExpired ? colors.textTertiary : colors.primary,
                  ),
                ),
              ),
              const Spacer(),
              MetricChip(
                icon: Icons.confirmation_number_outlined,
                value: offer.orderId.length > 8 ? '...${offer.orderId.substring(offer.orderId.length - 6)}' : offer.orderId,
              ),
            ],
          ),
          const SizedBox(height: VaayuSpacing.md),
          Text(
            '₹${offer.estimatedFare.toStringAsFixed(2)}',
            style: TextStyle(fontSize: 34, fontWeight: FontWeight.w900, color: colors.primary),
          ),
          Text(
            tr('You earn (guaranteed net fare)'),
            style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: colors.textSecondary),
          ),
          const SizedBox(height: VaayuSpacing.sm),
          Wrap(
            spacing: VaayuSpacing.xs,
            runSpacing: VaayuSpacing.xs,
            children: [
              MetricChip(icon: Icons.route, value: '${offer.distanceKm.toStringAsFixed(1)} km trip', accentColor: colors.secondary),
              if (pickupKm != null)
                MetricChip(icon: Icons.near_me_outlined, value: '${pickupKm.toStringAsFixed(1)} km to pickup'),
            ],
          ),
          const SizedBox(height: VaayuSpacing.sm),
          // The time left, as a bar across the card: it empties from right to left.
          Semantics(
            label: '$_remainingSeconds seconds left to answer',
            child: Row(
              children: [
                Expanded(
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(4),
                    child: LinearProgressIndicator(
                      value: progress,
                      minHeight: 6,
                      backgroundColor: colors.surface,
                      valueColor: AlwaysStoppedAnimation<Color>(low ? colors.danger : colors.primary),
                    ),
                  ),
                ),
                const SizedBox(width: VaayuSpacing.sm),
                Text(
                  '${_remainingSeconds}s',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: low ? colors.danger : colors.textPrimary),
                ),
              ],
            ),
          ),
          const SizedBox(height: VaayuSpacing.md),
          // Accept / Decline sit right under the fare so a driver can answer before the timer runs out,
          // without scrolling past the map.
          Row(
            children: [
              Expanded(
                flex: 1,
                child: VaayuButton(
                  key: const Key('btn_offer_decline'),
                  label: tr('Decline'),
                  variant: VaayuButtonVariant.outlined,
                  onPressed: isExpired ? null : widget.onDecline,
                ),
              ),
              const SizedBox(width: VaayuSpacing.md),
              Expanded(
                flex: 2,
                child: VaayuButton(
                  key: const Key('btn_offer_accept'),
                  label: isExpired ? 'EXPIRED' : 'ACCEPT RIDE',
                  variant: VaayuButtonVariant.primary,
                  isLoading: widget.isAccepting,
                  onPressed: isExpired ? null : widget.onAccept,
                ),
              ),
            ],
          ),
          const SizedBox(height: VaayuSpacing.md),
          const Divider(),
          const SizedBox(height: VaayuSpacing.sm),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Column(
                children: [
                  Icon(Icons.trip_origin, color: colors.primary, size: 18),
                  Container(width: 2, height: 34, color: colors.border),
                  Icon(Icons.location_on, color: colors.secondary, size: 18),
                ],
              ),
              const SizedBox(width: VaayuSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    label('PICKUP'),
                    address(offer.pickupAddress.isNotEmpty
                        ? offer.pickupAddress
                        : 'Pickup Point (${offer.pickupLat.toStringAsFixed(4)}, ${offer.pickupLng.toStringAsFixed(4)})'),
                    const SizedBox(height: 12),
                    label('DROP'),
                    address(offer.dropAddress.isNotEmpty
                        ? offer.dropAddress
                        : 'Dropoff Point (${offer.dropLat.toStringAsFixed(4)}, ${offer.dropLng.toStringAsFixed(4)})'),
                  ],
                ),
              ),
            ],
          ),
          if (offer.parcelSummary != null) ...[
            const SizedBox(height: VaayuSpacing.md),
            Row(
              children: [
                Icon(Icons.inventory_2_outlined, size: 18, color: colors.textSecondary),
                const SizedBox(width: VaayuSpacing.sm),
                Expanded(
                  child: Text(
                    'Parcel: ${offer.parcelSummary}',
                    key: const Key('offer_parcel'),
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: colors.textPrimary),
                  ),
                ),
              ],
            ),
          ],
          if (offer.goodsDeclared) ...[
            const SizedBox(height: VaayuSpacing.xs),
            Row(
              children: [
                Icon(Icons.verified_user_outlined, size: 18, color: colors.textSecondary),
                const SizedBox(width: VaayuSpacing.sm),
                Expanded(
                  child: Text(
                    tr('Customer declared: no prohibited items'),
                    key: const Key('offer_goods_declared'),
                    style: TextStyle(fontSize: 12, color: colors.textSecondary),
                  ),
                ),
              ],
            ),
          ],
          if (widget.loadRoute != null) ...[
            const SizedBox(height: VaayuSpacing.md),
            LiveTripMap(
              tripId: offer.orderId,
              pickup: (offer.pickupLat, offer.pickupLng),
              drop: (offer.dropLat, offer.dropLng),
              driver: widget.driverAt,
              loadRoute: widget.loadRoute!,
              height: 170,
            ),
            if (pickupKm != null) ...[
              const SizedBox(height: VaayuSpacing.xs),
              Text(
                'Pickup is ${pickupKm.toStringAsFixed(1)} km from you (straight line)',
                key: const Key('offer_pickup_distance'),
                style: TextStyle(fontSize: 12, color: colors.textSecondary),
              ),
            ],
          ],
        ],
      ),
    );
  }
}
