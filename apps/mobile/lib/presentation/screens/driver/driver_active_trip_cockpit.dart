import '../../../domain/chat/trip_chat_service.dart';
import '../common/trip_chat_screen.dart';
import 'dart:async';
import 'dart:io' show Platform;
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import '../../../domain/maps/geo.dart';
import '../../../domain/telemetry/driver_location_sender.dart';
import '../../common/widgets/sos_confirm.dart';
import '../../common/widgets/live_trip_map.dart';
import '../../common/widgets/navigate_button.dart';
import '../../../core/projection/local_trip_projection.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_colors.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../common/widgets/metric_chip.dart';
import '../../common/widgets/status_badge.dart';
import '../../common/widgets/vaayu_button.dart';
import '../../common/widgets/vaayu_card.dart';
import '../../state/driver_partner_controller.dart';
import '../../common/widgets/cancel_order_sheet.dart';
import '../../common/widgets/waiting_timer.dart';
import '../../state/view_state.dart';
import 'driver_otp_verification_dialog.dart';
import 'driver_trips_screen.dart' show RateCustomerForm;
import '../../../domain/driver/driver_feedback_service.dart';
import 'photo_capture_screen.dart';
import '../../../core/i18n/app_language.dart';
import '../../../domain/maps/map_service.dart';

/// Driver-Partner High-Efficiency Active Trip Cockpit.
///
/// Features:
/// - Authoritative milestone progression through backend delivery state machine.
/// - Monotonic version tracking chip (`vX`) and trip ID identifier.
/// - Waypoint route progression (Pickup -> Destination).
/// - Customer contact card.
/// - OTP verification gate for trip start and trip completion.
/// - Decoupled GPS telemetry stream indicator.
/// - Double-entry ledger settlement receipt on completion.
class DriverActiveTripCockpit extends StatefulWidget {
  final DriverPartnerController controller;
  final int? telemetrySeq;

  const DriverActiveTripCockpit({
    super.key,
    required this.controller,
    this.telemetrySeq,
  });

  @override
  State<DriverActiveTripCockpit> createState() => _DriverActiveTripCockpitState();
}

class _DriverActiveTripCockpitState extends State<DriverActiveTripCockpit> {
  static final ValueNotifier<GpsFix?> _noFixes = ValueNotifier<GpsFix?>(null);
  bool _isActionInProgress = false;
  final Set<String> _ratedTrips = {};

  static final bool _inWidgetTest = Platform.environment.containsKey('FLUTTER_TEST');

  /// How much of the screen the live map takes. Dragging the handle (or pulling the details down
  /// at their top) opens the map; scrolling the details up gives the room back.
  static const double _mapMin = 0.30, _mapDefault = 0.42, _mapMax = 0.82;
  double _mapShare = _mapDefault;
  bool _dragging = false;

  /// The phone's own position, used until the duty GPS has sent one, so the driver always sees
  /// where they are on the map.
  GeoPoint? _ownFix;
  Timer? _ownGps;

  @override
  void initState() {
    super.initState();
    if (!_inWidgetTest) {
      _readOwnGps();
      _ownGps = Timer.periodic(const Duration(seconds: 5), (_) => _readOwnGps());
    }
  }

  @override
  void dispose() {
    _ownGps?.cancel();
    super.dispose();
  }

  Future<void> _readOwnGps() async {
    if (widget.controller.locationSender?.latest != null) return; // the duty GPS is already live
    try {
      final p = await MapService.myPosition();
      if (mounted) setState(() => _ownFix = p);
    } catch (_) {
      // Location off or not allowed: the map still shows the route; the banner says so.
    }
  }

  void _setMapShare(double v) {
    final next = v.clamp(_mapMin, _mapMax).toDouble();
    if ((next - _mapShare).abs() > 0.001) setState(() => _mapShare = next);
  }

  /// Opens the map wide, or brings it back to the normal size.
  void _toggleMap() => setState(() => _mapShare = _mapShare > (_mapDefault + _mapMax) / 2 - 0.05 ? _mapDefault : _mapMax);

  Future<void> _advanceAction(String action, {String? otp, Map<String, dynamic>? proof, Map<String, dynamic>? metadata}) async {
    setState(() => _isActionInProgress = true);
    try {
      final success = await widget.controller.advanceState(
        action: action,
        otp: otp,
        proof: proof,
        metadata: metadata,
      );
      if (!mounted) return;
      if (!success) {
        final err = widget.controller.activeDeliveryState.errorMessage ?? 'Transition failed';
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(err),
            backgroundColor: Colors.red,
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _isActionInProgress = false);
    }
  }

  /// Pickup: the SENDER (the person who booked) holds the pickup code.
  void _handlePickupOtpFlow() {
    DriverOtpVerificationDialog.show(
      context,
      title: tr('Pickup code'),
      subtitle: tr('Ask the sender for the 4-digit pickup code shown in their Vaayu app.'),
      actionLabel: 'Confirm pickup',
      onVerify: (otp) async {
        final confirmed = await widget.controller.advanceState(
          action: 'confirm-pickup',
          otp: otp,
        );
        if (!confirmed) {
          throw Exception(widget.controller.activeDeliveryState.errorMessage ?? 'Wrong pickup code.');
        }
        // Goods are on board; start the drive to the drop location.
        await widget.controller.advanceState(action: 'start-transit');
        return true;
      },
    );
  }

  /// An extra stop: the person there gives the driver the stop's 4-digit code.
  void _handleStopCodeFlow(TripStop stop) {
    DriverOtpVerificationDialog.show(
      context,
      title: tr('Stop code'),
      subtitle: stop.isPickup
          ? 'Ask the person at this stop for the 4-digit code, then confirm the pickup.'
          : 'Ask the person at this stop for the 4-digit code, then confirm the drop.',
      actionLabel: stop.isPickup ? 'Confirm pickup' : 'Confirm drop',
      onVerify: (otp) async {
        final ok = await widget.controller.advanceState(action: 'stop-done', otp: otp, metadata: {'stopId': stop.id});
        if (!ok) throw Exception(widget.controller.activeDeliveryState.errorMessage ?? 'Wrong stop code.');
        return true;
      },
    );
  }

  /// Drop: the RECEIVER holds the delivery code (the sender holds it only when they
  /// are also the receiver). Payment settlement runs on the server after a valid code.
  Future<void> _handleCompleteTripFlow() async {
    // Optional proof first: the receiver's name and a photo of the delivered parcel.
    final proofInput = await showModalBottomSheet<_ProofInput>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => const _ProofSheet(),
    );
    if (proofInput == null || !mounted) return;
    Map<String, dynamic>? proof;
    if (proofInput.photo != null || proofInput.receiverName.isNotEmpty) {
      String? ref;
      if (proofInput.photo != null) {
        try {
          ref = await widget.controller.uploadProofPhoto(proofInput.photo!);
        } catch (e) {
          if (!mounted) return;
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString().replaceFirst('Exception: ', '')), backgroundColor: Colors.red));
          return;
        }
      }
      proof = {if (proofInput.receiverName.isNotEmpty) 'receiverName': proofInput.receiverName, if (ref != null) 'podPhotoUrl': ref};
    }
    if (!mounted) return;
    DriverOtpVerificationDialog.show(
      context,
      title: tr('Delivery code'),
      subtitle: tr('Ask the receiver for the 4-digit delivery code sent to their phone.'),
      actionLabel: 'Confirm delivery',
      onVerify: (otp) async {
        final delivered = await widget.controller.advanceState(
          action: 'complete',
          otp: otp,
          proof: proof,
        );
        if (!delivered) {
          throw Exception(widget.controller.activeDeliveryState.errorMessage ?? 'Wrong delivery code.');
        }
        return true;
      },
    );
  }

  /// Receiver not at the drop point: after the wait, the parcel goes back to the sender.
  static const List<(String, String)> returnReasons = [
    ('RECEIVER_NOT_AVAILABLE', 'Receiver not available'),
    ('RECEIVER_REFUSED', 'Receiver refused the parcel'),
    ('WRONG_ADDRESS', 'Address is wrong or cannot be reached'),
  ];

  Future<void> _openReturnSheet() async {
    final code = await showModalBottomSheet<String>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Column(
          key: const Key('return_reason_sheet'),
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
              child: Text(tr('Why can\'t you deliver?'), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
              child: Text(tr('Call the receiver first. The parcel goes back to the sender, who pays a return charge.'), style: const TextStyle(fontSize: 12)),
            ),
            for (final r in returnReasons)
              ListTile(
                key: Key('return_reason_${r.$1}'),
                title: Text(r.$2),
                onTap: () => Navigator.of(ctx).pop(r.$1),
              ),
          ],
        ),
      ),
    );
    if (code == null || !mounted) return;
    setState(() => _isActionInProgress = true);
    try {
      final ok = await widget.controller.advanceState(action: 'return-to-sender', reasonCode: code);
      if (!mounted) return;
      if (!ok) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: Text(widget.controller.activeDeliveryState.errorMessage ?? 'Could not start the return.'),
          backgroundColor: Colors.red,
        ));
      }
    } finally {
      if (mounted) setState(() => _isActionInProgress = false);
    }
  }

  /// Back at the pickup: the sender reads their pickup code to close the order as returned.
  void _handleReturnedFlow() {
    DriverOtpVerificationDialog.show(
      context,
      title: "Sender's code",
      subtitle: tr('Give the parcel back and ask the sender for their 4-digit pickup code.'),
      actionLabel: 'Confirm return',
      onVerify: (otp) async {
        final done = await widget.controller.advanceState(action: 'returned', otp: otp);
        if (!done) {
          throw Exception(widget.controller.activeDeliveryState.errorMessage ?? 'Wrong code.');
        }
        return true;
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);

    return StreamBuilder<ViewState<LocalTripProjection>>(
      stream: widget.controller.activeDeliveryStream,
      initialData: widget.controller.activeDeliveryState,
      builder: (context, snapshot) {
        final tripState = snapshot.data ?? widget.controller.activeDeliveryState;
        final projection = tripState.data;

        if (projection == null) {
          return Center(
            child: Text(
              tr('No active delivery session.'),
              style: TextStyle(color: colors.textSecondary),
            ),
          );
        }

        final status = projection.status.toUpperCase();
        final isEnRoutePickup = status == 'DRIVER_ACCEPTED' || status == 'DRIVER_ARRIVING';
        final isAtPickup = status == 'DRIVER_AT_PICKUP';
        final isInTransit = status == 'PICKUP_CONFIRMED' || status == 'IN_TRANSIT' || status == 'PICKED_UP';
        final isAtDropoff = status == 'DRIVER_AT_DROPOFF';
        final isCompleted = status == 'DELIVERED' || status == 'COMPLETED';
        final isReturning = projection.isReturning;

        final wasReturned = projection.wasReturned;
        final isCancelled = (status == 'CANCELLED' || status == 'FAILED') && !wasReturned;

        final live = !isCompleted && !isCancelled && !wasReturned;
        final details = NotificationListener<ScrollNotification>(
          // Pulling the details down at their top opens the map; scrolling them up shrinks it back.
          onNotification: (n) {
            if (!live) return false;
            if (n is OverscrollNotification && n.overscroll < 0 && n.dragDetails != null) {
              _setMapShare(_mapShare + (-n.overscroll) / (MediaQuery.of(context).size.height));
            } else if (n is ScrollUpdateNotification && n.dragDetails != null && (n.scrollDelta ?? 0) > 0 && _mapShare > _mapDefault) {
              _setMapShare(_mapShare - (n.scrollDelta ?? 0) / (MediaQuery.of(context).size.height));
            }
            return false;
          },
          child: SingleChildScrollView(
          key: const Key('driver_cockpit_details'),
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(VaayuSpacing.md, VaayuSpacing.md, VaayuSpacing.md, VaayuSpacing.sm),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // 1. Status Bar & Monotonic Version Chips
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  StatusBadge(
                    label: _formatStatusLabel(status),
                    type: _statusBadgeType(status),
                  ),
                  Row(
                    children: [
                      // Internal version counter: only in debug builds.
                      if (kDebugMode) ...[
                      MetricChip(
                        icon: Icons.tag,
                        label: tr('Version'),
                        value: 'v${projection.version}',
                        accentColor: colors.secondary,
                      ),
                      const SizedBox(width: VaayuSpacing.xs),
                      ],
                      MetricChip(
                        icon: Icons.confirmation_number_outlined,
                        value: projection.tripId.length > 10
                            ? '...${projection.tripId.substring(projection.tripId.length - 6)}'
                            : projection.tripId,
                      ),
                    ],
                  ),
                ],
              ),

              const SizedBox(height: VaayuSpacing.md),
              Text(_phaseTitle(status, isReturning), key: const Key('driver_phase_title'), style: Theme.of(context).textTheme.headlineMedium),
              if (_phaseHint(status, isReturning) case final hint?) ...[
                const SizedBox(height: 4),
                Text(hint, style: TextStyle(fontSize: 14, color: colors.textSecondary)),
              ],

              if (!isCompleted && !isCancelled && !wasReturned) ...[
                const SizedBox(height: VaayuSpacing.sm),
                VaayuButton(
                  key: const Key('trip_chat_open'),
                  label: tr('Message the sender'),
                  variant: VaayuButtonVariant.outlined,
                  leadingIcon: Icons.chat_bubble_outline,
                  onPressed: () => Navigator.of(context).push(MaterialPageRoute(
                    builder: (_) => TripChatScreen(
                      service: TripChatService(apiClient: widget.controller.apiClient),
                      tripId: projection.tripId,
                      myRole: 'DRIVER',
                      otherPartyLabel: 'the sender',
                    ),
                  )),
                ),
              ],

              const SizedBox(height: VaayuSpacing.md),

              // Map: pickup, drop, the road route and where the driver is now.
              if (!isCompleted && !isCancelled && !wasReturned) ...[
                ValueListenableBuilder<GpsFix?>(
                  key: ValueKey('driver_trip_map_${projection.tripId}'),
                  valueListenable: widget.controller.locationSender?.fixes ?? _noFixes,
                  builder: (context, liveFix, _) {
                    final fix = liveFix ?? widget.controller.locationSender?.latest;
                    final arrived = arrivalPrompt(
                      status: status,
                      returning: isReturning,
                      driver: fix == null ? _ownFix : (fix.lat, fix.lng),
                      pickup: (projection.pickupLat, projection.pickupLng),
                      drop: (projection.dropLat, projection.dropLng),
                    );
                    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    if (arrived != null) ...[
                      Container(
                        key: const Key('arrival_prompt'),
                        padding: const EdgeInsets.all(VaayuSpacing.sm),
                        decoration: BoxDecoration(
                          color: colors.primary.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: colors.primary),
                        ),
                        child: Row(children: [
                          Icon(Icons.where_to_vote, color: colors.primary),
                          const SizedBox(width: VaayuSpacing.sm),
                          Expanded(child: Text(arrived, style: TextStyle(color: colors.textPrimary, fontWeight: FontWeight.w600))),
                        ]),
                      ),
                      const SizedBox(height: VaayuSpacing.sm),
                    ],
                    ]);
                  },
                ),
                // Before pickup, and while taking a parcel back, the driver heads to the pickup point.
                if (isEnRoutePickup || isReturning)
                  NavigateButton(
                    label: isReturning ? 'Navigate back to pickup' : 'Navigate to pickup',
                    lat: projection.pickupLat,
                    lng: projection.pickupLng,
                  )
                else if (isInTransit && projection.stops.any((x) => !x.done))
                  Builder(builder: (_) {
                    final next = projection.stops.firstWhere((x) => !x.done);
                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        VaayuCard(
                          key: const Key('next_stop_card'),
                          backgroundColor: colors.surfaceElevated,
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(next.isPickup ? 'NEXT STOP: PICK UP' : 'NEXT STOP: DROP', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, letterSpacing: 1.0, color: colors.textTertiary)),
                              const SizedBox(height: 4),
                              Text(next.address, key: const Key('next_stop_address'), style: TextStyle(fontWeight: FontWeight.w700, color: colors.textPrimary)),
                              const SizedBox(height: 2),
                              Text('Stop ${projection.stops.where((x) => x.done).length + 1} of ${projection.stops.length}', style: TextStyle(fontSize: 12, color: colors.textSecondary)),
                            ],
                          ),
                        ),
                        const SizedBox(height: VaayuSpacing.sm),
                        NavigateButton(label: tr('Navigate to stop'), lat: next.lat, lng: next.lng),
                        const SizedBox(height: VaayuSpacing.sm),
                        VaayuButton(
                          key: const Key('stop_done_button'),
                          label: next.isPickup ? 'Picked up here' : 'Dropped here',
                          isLoading: _isActionInProgress,
                          onPressed: _isActionInProgress ? null : () => _handleStopCodeFlow(next),
                        ),
                      ],
                    );
                  })
                else if (isInTransit)
                  NavigateButton(label: tr('Navigate to drop'), lat: projection.dropLat, lng: projection.dropLng),
                const SizedBox(height: VaayuSpacing.md),
              ],

              // 2. Waypoint Route Progression
              VaayuCard(
                backgroundColor: colors.surfaceElevated,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      tr('Route progression'),
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w800,
                        letterSpacing: 1.0,
                        color: colors.textTertiary,
                      ),
                    ),
                    const SizedBox(height: VaayuSpacing.md),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Column(
                          children: [
                            Icon(
                              Icons.trip_origin,
                              color: (isEnRoutePickup || isAtPickup)
                                  ? colors.primary
                                  : colors.textTertiary,
                              size: 20,
                            ),
                            Container(
                              width: 2,
                              height: 36,
                              color: (isInTransit || isAtDropoff || isCompleted)
                                  ? colors.primary
                                  : colors.border,
                            ),
                            Icon(
                              Icons.location_on,
                              color: (isInTransit || isAtDropoff)
                                  ? colors.secondary
                                  : colors.textTertiary,
                              size: 20,
                            ),
                          ],
                        ),
                        const SizedBox(width: VaayuSpacing.md),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                tr('Pickup point'),
                                style: TextStyle(
                                  fontSize: 10,
                                  fontWeight: FontWeight.w700,
                                  color: (isEnRoutePickup || isAtPickup)
                                      ? colors.primary
                                      : colors.textTertiary,
                                ),
                              ),
                              Text(
                                _place(projection.pickupAddress, projection.pickupLat, projection.pickupLng, 'Pickup location'),
                                style: TextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.w700,
                                  color: colors.textPrimary,
                                ),
                              ),
                              const SizedBox(height: 20),
                              Text(
                                tr('Destination dropoff'),
                                style: TextStyle(
                                  fontSize: 10,
                                  fontWeight: FontWeight.w700,
                                  color: (isInTransit || isAtDropoff)
                                      ? colors.secondary
                                      : colors.textTertiary,
                                ),
                              ),
                              Text(
                                _place(projection.dropAddress, projection.dropLat, projection.dropLng, 'Drop location'),
                                style: TextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.w700,
                                  color: colors.textPrimary,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),

              const SizedBox(height: VaayuSpacing.md),

              // 3. Customer Contact & Fare Overview
              VaayuCard(
                child: Row(
                  children: [
                    Container(
                      width: 44,
                      height: 44,
                      decoration: BoxDecoration(
                        color: colors.surface,
                        shape: BoxShape.circle,
                        border: Border.all(color: colors.border),
                      ),
                      child: Icon(Icons.person, color: colors.textPrimary, size: 24),
                    ),
                    const SizedBox(width: VaayuSpacing.md),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            (projection.customerName ?? '').trim().isNotEmpty ? projection.customerName!.trim() : 'Customer',
                            style: TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w700,
                              color: colors.textPrimary,
                            ),
                          ),
                          const SizedBox(height: 2),
                          if ((projection.customerPhone ?? '').trim().isNotEmpty)
                            Text(
                              projection.customerPhone!.trim(),
                              key: const Key('driver_customer_phone'),
                              style: TextStyle(fontSize: 12, color: colors.textSecondary),
                            ),
                          if (projection.goodsWeightKg != null || projection.goodsCategory != null)
                            Text(
                              'Parcel: ${[
                                if (projection.goodsCategory != null) projection.goodsCategory!,
                                if (projection.goodsWeightKg != null) 'up to ${projection.goodsWeightKg!.toStringAsFixed(0)} kg',
                              ].join(', ')}',
                              key: const Key('driver_parcel_weight'),
                              style: TextStyle(fontSize: 12, color: colors.textSecondary),
                            ),
                        ],
                      ),
                    ),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Text(
                          '₹${projection.totalFare.toStringAsFixed(2)}',
                          style: TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w900,
                            color: colors.primary,
                          ),
                        ),
                        Text(
                          tr('Order fare'),
                          style: TextStyle(fontSize: 10, color: colors.textTertiary),
                        ),
                      ],
                    ),
                  ],
                ),
              ),

              const SizedBox(height: VaayuSpacing.md),

              // 4. Live Decoupled Telemetry Stream Status
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: VaayuSpacing.md,
                  vertical: VaayuSpacing.sm,
                ),
                decoration: BoxDecoration(
                  color: colors.surface,
                  borderRadius: VaayuRadius.mdBorder,
                  border: Border.all(color: colors.border),
                ),
                child: Row(
                  children: [
                    AnimatedRotation(
                      turns: ((widget.telemetrySeq ?? 0) % 360) / 360.0,
                      duration: MediaQuery.disableAnimationsOf(context)
                          ? Duration.zero
                          : const Duration(milliseconds: 300),
                      curve: Curves.easeOutCubic,
                      child: Icon(Icons.navigation, color: colors.secondary, size: 16),
                    ),
                    const SizedBox(width: VaayuSpacing.sm),
                    Expanded(
                      child: Text(
                        (kDebugMode && widget.telemetrySeq != null)
                            ? 'Driver GPS Telemetry active (#${widget.telemetrySeq})'
                            : 'Sharing your location',
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                          color: colors.textSecondary,
                        ),
                      ),
                    ),
                    StatusBadge(label: tr('Live'), type: StatusBadgeType.online),
                  ],
                ),
              ),

              const SizedBox(height: VaayuSpacing.lg),

              // 6. Delivered Summary Receipt
              if (isCompleted)
                VaayuCard(
                  borderColor: colors.success,
                  backgroundColor: colors.success.withValues(alpha: 0.08),
                  child: Column(
                    children: [
                      Icon(Icons.check_circle, color: colors.success, size: 44),
                      const SizedBox(height: VaayuSpacing.sm),
                      Text(
                        tr('Trip completed'),
                        style: TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.w800,
                          color: colors.textPrimary,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        tr('Added to your earnings'),
                        style: TextStyle(fontSize: 12, color: colors.textSecondary),
                      ),
                      const SizedBox(height: VaayuSpacing.md),
                      const Divider(),
                      const SizedBox(height: VaayuSpacing.sm),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          // Net pay when the server has it; otherwise say plainly it is the order fare.
                          Text(projection.driverEarnings != null ? 'You earned' : 'Order fare', style: TextStyle(color: colors.textSecondary)),
                          Text(
                            '₹${(projection.driverEarnings ?? projection.totalFare).toStringAsFixed(2)}',
                            key: const Key('driver_completion_amount'),
                            style: TextStyle(
                              fontSize: 22,
                              fontWeight: FontWeight.w900,
                              color: colors.success,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: VaayuSpacing.md),
                      if (_ratedTrips.contains(projection.tripId))
                        Text(tr('Thanks, you rated this customer.'), key: const Key('completion_rated'), style: TextStyle(color: colors.textSecondary))
                      else
                        RateCustomerForm(
                          key: const Key('completion_rate_form'),
                          colors: colors,
                          popAfter: false,
                          onSubmit: (rating, tags, notes) async {
                            await DriverFeedbackService(apiClient: widget.controller.apiClient).rateCustomer(tripId: projection.tripId, driverId: projection.driverId, rating: rating, selectedTags: tags, notes: notes);
                            if (mounted) setState(() => _ratedTrips.add(projection.tripId));
                          },
                        ),
                      const SizedBox(height: VaayuSpacing.lg),
                      VaayuButton(
                        key: const Key('btn_dismiss_delivery'),
                        label: tr('Back to duty'),
                        onPressed: () => widget.controller.finishActiveDelivery(),
                      ),
                    ],
                  ),
                ),

              // 6a. Receiver was not there: the parcel goes back to the sender.
              if (isReturning)
                VaayuCard(
                  key: const Key('driver_returning_card'),
                  borderColor: colors.warning,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(tr('Take the parcel back to the sender'), style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: colors.textPrimary)),
                      const SizedBox(height: 4),
                      Text(
                        '${projection.returnReason ?? 'Not delivered'}. Return it to: ${_place(projection.pickupAddress, projection.pickupLat, projection.pickupLng, 'the pickup point')}',
                        style: TextStyle(fontSize: 13, color: colors.textSecondary),
                      ),
                      const SizedBox(height: VaayuSpacing.sm),
                      Text(
                        projection.returnCollectFromSender > 0
                            ? 'Collect ₹${projection.returnCollectFromSender.toStringAsFixed(0)} cash from the sender (fare + ₹${projection.returnCharge.toStringAsFixed(0)} return charge).'
                            : 'Paid by wallet. Do not collect cash.',
                        key: const Key('driver_return_collect'),
                        style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: colors.textPrimary),
                      ),
                      const SizedBox(height: 4),
                      Text(tr('The sender reads you their pickup code to close the order.'), style: TextStyle(fontSize: 12, color: colors.textSecondary)),
                    ],
                  ),
                ),
              if (wasReturned)
                VaayuCard(
                  key: const Key('driver_returned_card'),
                  borderColor: colors.success,
                  child: Column(
                    children: [
                      Icon(Icons.assignment_return_outlined, color: colors.success, size: 44),
                      const SizedBox(height: VaayuSpacing.sm),
                      Text(tr('Parcel returned to the sender'), style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: colors.textPrimary)),
                      if (projection.driverEarnings != null) ...[
                        const SizedBox(height: 4),
                        Text('You earned ₹${projection.driverEarnings!.toStringAsFixed(2)} for this trip and the return.',
                            key: const Key('driver_return_earned'), textAlign: TextAlign.center, style: TextStyle(fontSize: 13, color: colors.textSecondary)),
                      ],
                      const SizedBox(height: VaayuSpacing.lg),
                      VaayuButton(
                        key: const Key('btn_dismiss_returned'),
                        label: tr('Back to duty'),
                        onPressed: () => widget.controller.finishActiveDelivery(),
                      ),
                    ],
                  ),
                ),

              // 6b. Cancelled: tell the driver why and send them back to duty.
              if (isCancelled)
                VaayuCard(
                  key: const Key('driver_trip_cancelled'),
                  borderColor: colors.danger,
                  backgroundColor: colors.danger.withValues(alpha: 0.08),
                  child: Column(
                    children: [
                      Icon(Icons.cancel_outlined, color: colors.danger, size: 44),
                      const SizedBox(height: VaayuSpacing.sm),
                      Text(tr('This order was cancelled'), style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: colors.textPrimary)),
                      const SizedBox(height: 4),
                      Text(
                        (projection.cancelReason ?? '').trim().isEmpty ? 'You do not need to continue this trip.' : projection.cancelReason!,
                        key: const Key('driver_trip_cancel_reason'),
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 13, color: colors.textSecondary),
                      ),
                      if (projection.cancelDriverShareRupees > 0) ...[
                        const SizedBox(height: VaayuSpacing.sm),
                        Text(
                          'You earn ₹${projection.cancelDriverShareRupees.toStringAsFixed(0)} for the distance you drove.',
                          key: const Key('driver_trip_cancel_comp'),
                          textAlign: TextAlign.center,
                          style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: colors.success),
                        ),
                      ],
                      const SizedBox(height: VaayuSpacing.lg),
                      VaayuButton(
                        key: const Key('btn_dismiss_cancelled'),
                        label: tr('Back to duty'),
                        onPressed: () => widget.controller.finishActiveDelivery(),
                      ),
                    ],
                  ),
                ),

              const SizedBox(height: VaayuSpacing.lg),

              // Free loading / unloading time, then a waiting charge.
              if (isAtPickup && projection.arrivedPickupAt != null) ...[
                WaitingTimer(arrivedAt: projection.arrivedPickupAt!, vehicleId: projection.vehicleId),
                const SizedBox(height: VaayuSpacing.md),
              ],
              if (isAtDropoff && projection.arrivedDropAt != null) ...[
                WaitingTimer(arrivedAt: projection.arrivedDropAt!, vehicleId: projection.vehicleId, activity: 'unloading'),
                const SizedBox(height: VaayuSpacing.md),
              ],
              if (isAtDropoff) ...[
                VaayuButton(
                  key: const Key('btn_receiver_not_available'),
                  label: tr('Receiver not available'),
                  variant: VaayuButtonVariant.outlined,
                  leadingIcon: Icons.assignment_return_outlined,
                  isLoading: _isActionInProgress,
                  onPressed: _openReturnSheet,
                ),
                const SizedBox(height: VaayuSpacing.md),
              ],

              // 7. Cancel with a reason (only before pickup).
              if (isEnRoutePickup || isAtPickup) ...[
                VaayuButton(
                  key: const Key('btn_driver_cancel_order'),
                  label: tr('Cannot do this order'),
                  variant: VaayuButtonVariant.outlined,
                  leadingIcon: Icons.block,
                  onPressed: _openDriverCancelSheet,
                ),
                const SizedBox(height: VaayuSpacing.md),
              ],

              // 8. SOS Emergency Control
              if (!isCompleted && !isCancelled && !wasReturned)
                VaayuButton(
                  key: const Key('btn_driver_sos'),
                  label: tr('SOS Emergency Alert'),
                  variant: VaayuButtonVariant.danger,
                  leadingIcon: Icons.emergency,
                  onPressed: () => confirmAndSendSos(context, widget.controller.sendSos),
                ),
            ],
          ),
              ),
        );

        return Column(
          children: [
            if (live)
              Expanded(
                child: LayoutBuilder(builder: (context, box) {
                  final mapHeight = box.maxHeight * _mapShare;
                  return Column(children: [
                    AnimatedContainer(
                      key: const Key('driver_cockpit_map'),
                      duration: _dragging || MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 220),
                      curve: Curves.easeOutCubic,
                      height: mapHeight,
                      child: _liveMap(projection, status, isReturning, colors),
                    ),
                    // The handle: drag it to open or close the map, tap it to switch.
                    GestureDetector(
                      key: const Key('driver_map_handle'),
                      behavior: HitTestBehavior.opaque,
                      onTap: _toggleMap,
                      onVerticalDragStart: (_) => setState(() => _dragging = true),
                      onVerticalDragUpdate: (d) => _setMapShare(_mapShare + d.delta.dy / box.maxHeight),
                      onVerticalDragEnd: (_) => setState(() => _dragging = false),
                      child: Container(
                        width: double.infinity,
                        padding: const EdgeInsets.symmetric(vertical: 8),
                        decoration: BoxDecoration(
                          color: colors.surface,
                          borderRadius: const BorderRadius.vertical(top: Radius.circular(18)),
                          boxShadow: const [BoxShadow(color: Color(0x22000000), blurRadius: 10, offset: Offset(0, -3))],
                        ),
                        child: Column(mainAxisSize: MainAxisSize.min, children: [
                          Container(width: 44, height: 5, decoration: BoxDecoration(color: colors.border, borderRadius: BorderRadius.circular(3))),
                          const SizedBox(height: 4),
                          Text(
                            _mapShare > (_mapDefault + _mapMax) / 2 - 0.05 ? tr('Drag up for trip details') : tr('Drag down to open the map'),
                            style: TextStyle(fontSize: 11, color: colors.textSecondary),
                          ),
                        ]),
                      ),
                    ),
                    Expanded(child: Container(color: colors.surface, child: details)),
                  ]);
                }),
              )
            else
              Expanded(child: details),
            // 5. The one action for this stage stays pinned under the scrolling screen.
            if (!isCompleted && !isCancelled && !wasReturned)
              Padding(
                padding: const EdgeInsets.fromLTRB(VaayuSpacing.md, 0, VaayuSpacing.md, VaayuSpacing.md),
                child: AnimatedSwitcher(
                  duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 250),
                  switchInCurve: Curves.easeOutCubic,
                  switchOutCurve: Curves.easeInCubic,
                  child: _buildMilestoneAction(status),
                ),
              ),
          ],
        );
      },
    );
  }

  /// The live map at the top of the cockpit: the route, pickup, drop, stops and where the driver is
  /// right now (from the duty GPS, or the phone's own location until that starts).
  Widget _liveMap(LocalTripProjection projection, String status, bool isReturning, VaayuColors colors) {
    return ValueListenableBuilder<GpsFix?>(
      key: ValueKey('driver_trip_map_top_${projection.tripId}'),
      valueListenable: widget.controller.locationSender?.fixes ?? _noFixes,
      builder: (context, liveFix, _) {
        final fix = liveFix ?? widget.controller.locationSender?.latest;
        final GeoPoint? me = fix != null ? (fix.lat, fix.lng) : _ownFix;
        return Stack(children: [
          Positioned.fill(
            child: LiveTripMap(
              key: ValueKey('live_trip_map_${projection.tripId}'),
              vehicleId: projection.vehicleId ?? projection.vehicleName,
              tripId: projection.tripId,
              pickup: (projection.pickupLat, projection.pickupLng),
              drop: (projection.dropLat, projection.dropLng),
              driver: me,
              driverHeading: fix?.heading,
              stops: [for (final s in projection.stops) ((s.lat, s.lng), s.isPickup)],
              loadRoute: (a, b, c, d) => widget.controller.routeBetween(a, b, c, d, via: [for (final s in projection.stops) (s.lat, s.lng)]),
              loadEta: widget.controller.liveEta,
              audience: TripMapAudience.driver,
              height: double.infinity,
              radius: 0,
            ),
          ),
          // Live location status, bottom left.
          Positioned(
            left: 10,
            bottom: 12,
            child: Container(
              key: const Key('driver_live_location_pill'),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(
                color: me == null ? colors.warning : const Color(0xE6082346),
                borderRadius: BorderRadius.circular(999),
              ),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                Icon(me == null ? Icons.location_searching : Icons.my_location, size: 14, color: Colors.white),
                const SizedBox(width: 6),
                Text(
                  me == null ? tr('Finding your location…') : (fix != null ? tr('Live location on') : tr('Your location')),
                  style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w700),
                ),
              ]),
            ),
          ),
          // Open the map wide / back to normal (above the map's own re-centre button).
          Positioned(
            right: 10,
            bottom: 76,
            child: Material(
              color: colors.surface,
              shape: const CircleBorder(),
              elevation: 3,
              child: IconButton(
                key: const Key('driver_map_expand'),
                tooltip: _mapShare > (_mapDefault + _mapMax) / 2 - 0.05 ? tr('Smaller map') : tr('Bigger map'),
                icon: Icon(_mapShare > (_mapDefault + _mapMax) / 2 - 0.05 ? Icons.fullscreen_exit : Icons.fullscreen, color: colors.textPrimary),
                onPressed: _toggleMap,
              ),
            ),
          ),
        ]);
      },
    );
  }

  static String _phaseTitle(String status, bool returning) {
    if (returning) return tr('Take the parcel back');
    return switch (status) {
      'DRIVER_ACCEPTED' => tr('Go to the pickup'),
      'DRIVER_ARRIVING' => tr('On the way to pickup'),
      'DRIVER_AT_PICKUP' => tr('At the pickup'),
      'PICKUP_CONFIRMED' => tr('Parcel collected'),
      'IN_TRANSIT' || 'PICKED_UP' => tr('Delivering'),
      'DRIVER_AT_DROPOFF' => tr('At the drop'),
      'DELIVERED' || 'COMPLETED' => tr('Trip complete'),
      'FAILED' => tr('Parcel returned'),
      'CANCELLED' => tr('Order cancelled'),
      _ => tr('Your trip'),
    };
  }

  static String? _phaseHint(String status, bool returning) {
    if (returning) return null;
    return switch (status) {
      'DRIVER_ACCEPTED' => tr('Start the trip when you leave for the pickup.'),
      'DRIVER_ARRIVING' => tr('Tap Arrived when you reach the pickup point.'),
      'DRIVER_AT_PICKUP' => tr('Ask the sender for the pickup code.'),
      'PICKUP_CONFIRMED' => tr('Start the trip to the drop.'),
      'IN_TRANSIT' || 'PICKED_UP' => tr('Tap Arrived when you reach the drop.'),
      'DRIVER_AT_DROPOFF' => tr('Ask the receiver for the delivery code.'),
      _ => null,
    };
  }

  Future<void> _openDriverCancelSheet() async {
    final messenger = ScaffoldMessenger.of(context);
    final done = await CancelOrderSheet.show(
      context,
      title: tr('Cancel this order?'),
      reasons: driverCancelReasons,
      onConfirm: (reason) => widget.controller.cancelActiveDelivery(reason.code),
    );
    if (done == true) {
      messenger.showSnackBar(SnackBar(content: Text(tr('Order cancelled. You are back online.'))));
    }
  }

  /// The address the customer gave; coordinates only when there is no address.
  String _place(String? address, double lat, double lng, String fallback) {
    if ((address ?? '').trim().isNotEmpty) return address!.trim();
    if (lat != 0.0) return '${lat.toStringAsFixed(4)}, ${lng.toStringAsFixed(4)}';
    return fallback;
  }

  Widget _buildMilestoneAction(String status) {
    return switch (status) {
      'DRIVER_ACCEPTED' => VaayuButton(
          key: const Key('btn_action_start_arriving'),
          label: tr('Start trip to pickup'),
          leadingIcon: Icons.navigation_rounded,
          isLoading: _isActionInProgress,
          onPressed: () => _advanceAction('start-arriving'),
        ),
      'DRIVER_ARRIVING' => VaayuButton(
          key: const Key('btn_action_arrived_pickup'),
          label: tr('Arrived at pickup point'),
          leadingIcon: Icons.pin_drop,
          isLoading: _isActionInProgress,
          onPressed: () => _advanceAction('arrived-pickup'),
        ),
      'DRIVER_AT_PICKUP' => VaayuButton(
          key: const Key('btn_action_verify_otp'),
          label: tr('Enter pickup code'),
          leadingIcon: Icons.lock_open,
          variant: VaayuButtonVariant.primary,
          onPressed: _handlePickupOtpFlow,
        ),
      'PICKUP_CONFIRMED' => VaayuButton(
          key: const Key('btn_action_start_transit'),
          label: tr('Start transit to destination'),
          leadingIcon: Icons.navigation,
          isLoading: _isActionInProgress,
          onPressed: () => _advanceAction('start-transit'),
        ),
      'IN_TRANSIT' || 'PICKED_UP' => VaayuButton(
          key: const Key('btn_action_arrived_dropoff'),
          label: tr('Arrived at destination'),
          leadingIcon: Icons.flag,
          isLoading: _isActionInProgress,
          onPressed: () => _advanceAction('arrived-dropoff'),
        ),
      'DRIVER_AT_DROPOFF' => VaayuButton(
          key: const Key('btn_action_complete_trip'),
          label: tr('Complete trip & settle'),
          leadingIcon: Icons.check_circle,
          variant: VaayuButtonVariant.primary,
          onPressed: _handleCompleteTripFlow,
        ),
      'RETURNING_TO_SENDER' => VaayuButton(
          key: const Key('btn_action_returned'),
          label: "Enter sender's code",
          leadingIcon: Icons.assignment_return,
          variant: VaayuButtonVariant.primary,
          onPressed: _handleReturnedFlow,
        ),
      _ => const SizedBox.shrink(key: Key('btn_action_none')),
    };
  }

  String _formatStatusLabel(String status) {
    return switch (status) {
      'DRIVER_ACCEPTED' => tr('Offer accepted'),
      'DRIVER_ARRIVING' => tr('Arriving to Pickup'),
      'DRIVER_AT_PICKUP' => tr('At pickup location'),
      'PICKUP_CONFIRMED' => tr('Pickup verified'),
      'IN_TRANSIT' || 'PICKED_UP' => tr('Trip in Transit'),
      'DRIVER_AT_DROPOFF' => tr('At destination'),
      'DELIVERED' || 'COMPLETED' => tr('Completed & Settled'),
      'RETURNING_TO_SENDER' => tr('Returning to sender'),
      'FAILED' => tr('Returned'),
      _ => status,
    };
  }

  StatusBadgeType _statusBadgeType(String status) {
    return switch (status) {
      'DRIVER_ACCEPTED' || 'DRIVER_ARRIVING' => StatusBadgeType.connecting,
      'DRIVER_AT_PICKUP' => StatusBadgeType.warning,
      'PICKUP_CONFIRMED' || 'IN_TRANSIT' || 'PICKED_UP' => StatusBadgeType.online,
      'DRIVER_AT_DROPOFF' => StatusBadgeType.warning,
      'DELIVERED' || 'COMPLETED' => StatusBadgeType.online,
      'RETURNING_TO_SENDER' => StatusBadgeType.warning,
      _ => StatusBadgeType.neutral,
    };
  }
}


class _ProofInput {
  final String receiverName;
  final String? photo;
  const _ProofInput(this.receiverName, this.photo);
}

/// Before the delivery code: who received it, and an optional photo of the parcel at the drop.
class _ProofSheet extends StatefulWidget {
  const _ProofSheet();
  @override
  State<_ProofSheet> createState() => _ProofSheetState();
}

class _ProofSheetState extends State<_ProofSheet> {
  final _name = TextEditingController();
  String? _photo;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _take() async {
    final uri = await PhotoCaptureScreen.open(context, title: tr('Photo of the delivered parcel'));
    if (uri != null && mounted) setState(() => _photo = uri);
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 4, 20, MediaQuery.of(context).viewInsets.bottom + 20),
      child: SingleChildScrollView(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(tr('Proof of delivery'), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
          const SizedBox(height: 4),
          Text(tr('Optional, but it protects you if the receiver says it did not arrive.'), style: const TextStyle(fontSize: 12)),
          const SizedBox(height: 12),
          TextField(key: const Key('proof_receiver'), controller: _name, textCapitalization: TextCapitalization.words, decoration: InputDecoration(labelText: tr('Who received it? (optional)'), border: const OutlineInputBorder())),
          const SizedBox(height: 10),
          OutlinedButton.icon(key: const Key('proof_photo'), onPressed: _take, icon: Icon(_photo == null ? Icons.photo_camera_outlined : Icons.check_circle_outline), label: Text(_photo == null ? 'Take a photo of the parcel' : 'Photo added (tap to retake)')),
          const SizedBox(height: 14),
          FilledButton(key: const Key('proof_continue'), onPressed: () => Navigator.of(context).pop(_ProofInput(_name.text.trim(), _photo)), child: Text(tr('Continue to delivery code'))),
          TextButton(key: const Key('proof_skip'), onPressed: () => Navigator.of(context).pop(const _ProofInput('', null)), child: Text(tr('Skip'))),
        ]),
      ),
    );
  }
}
