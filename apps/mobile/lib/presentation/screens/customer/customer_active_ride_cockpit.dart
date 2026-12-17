import 'dart:async';
import '../../../domain/chat/trip_chat_service.dart';
import '../common/trip_chat_screen.dart';
import 'dart:math' as math;
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import '../../common/widgets/sos_confirm.dart';
import '../../common/widgets/live_trip_map.dart';
import '../../../core/projection/driver_location_projection.dart';
import '../../../core/projection/driver_location_store.dart';
import '../../../core/projection/local_trip_projection.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../common/widgets/status_badge.dart';
import '../../common/widgets/cancel_order_sheet.dart';
import '../../common/widgets/waiting_timer.dart';
import '../../common/widgets/vaayu_button.dart';
import '../../common/widgets/vaayu_card.dart';
import '../../common/widgets/metric_chip.dart';
import '../../state/customer_trip_controller.dart';
import '../../state/view_state.dart';
import 'delivered_feedback_card.dart';
import 'share_tracking_button.dart';
import '../../../domain/customer/customer_models.dart';
import '../../../core/i18n/app_language.dart';
import '../../../core/ui/app_design.dart';

/// Customer Active Ride Cockpit.
///
/// Decoupling Invariants strictly enforced:
/// - Trip milestones consume [ProjectionStore] via [CustomerTripController.activeTripStream].
/// - Realtime driver location updates consume [DriverLocationStore.locationsStream].
/// - Driver GPS sequence increments independently without modifying monotonic trip version.
class CustomerActiveRideCockpit extends StatelessWidget {
  final CustomerTripController controller;
  final DriverLocationStore locationStore;
  /// After delivery: rate the driver, and tip them from the wallet. When either is missing the card is not shown.
  final Future<void> Function(String tripId, int rating, List<String> tags, String comment)? onRateDriver;
  final Future<void> Function(String tripId, double amount)? onTipDriver;

  /// Opens the Vaayu assistant about this order.
  final void Function(String tripId)? onHelp;

  const CustomerActiveRideCockpit({
    super.key,
    required this.controller,
    required this.locationStore,
    this.onRateDriver,
    this.onTipDriver,
    this.onHelp,
  });

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);

    final disableAnimations = MediaQuery.disableAnimationsOf(context);

    return StreamBuilder<ViewState<LocalTripProjection>>(
      stream: controller.activeTripStream,
      initialData: controller.activeTripState,
      builder: (context, snapshot) {
        final tripState = snapshot.data ?? controller.activeTripState;
        final projection = tripState.data;

        if (projection == null) {
          return Center(
            child: Text(
              tr('No active ride session.'),
              style: TextStyle(color: colors.textSecondary),
            ),
          );
        }

        final status = projection.status.toUpperCase();
        final isSearching = status == 'CREATED' ||
            status == 'REQUESTED' ||
            status == 'SEARCHING' ||
            status == 'SEARCHING_DRIVER' ||
            // DRIVER_ASSIGNED means an offer is waiting on a driver's answer, not that one has accepted.
            status == 'DRIVER_ASSIGNED';
        final isDriverAssigned = status == 'DRIVER_ACCEPTED' ||
            status == 'DRIVER_ARRIVING' ||
            status == 'DRIVER_AT_PICKUP';
        final isInTransit = status == 'IN_TRANSIT' ||
            status == 'PICKUP_CONFIRMED' ||
            status == 'PICKED_UP' ||
            status == 'DRIVER_AT_DROPOFF';
        final isCompleted = status == 'DELIVERED' || status == 'COMPLETED';
        final isCancelled = status == 'CANCELLED';

        // New look: while the order is live the map runs edge to edge across the top of the screen,
        // and everything else sits on a rounded panel under it.
        final fresh = AppDesign.fresh.value;
        final topMap = fresh && (isSearching || isDriverAssigned || isInTransit);
        final details = SingleChildScrollView(
          padding: EdgeInsets.fromLTRB(VaayuSpacing.md, topMap ? 20 : VaayuSpacing.md, VaayuSpacing.md, VaayuSpacing.md),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // 1. Status Header & Monotonic Version Chip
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
                        value: projection.tripId.length > 12
                            ? '...${projection.tripId.substring(projection.tripId.length - 8)}'
                            : projection.tripId,
                      ),
                    ],
                  ),
                ],
              ),

              const SizedBox(height: VaayuSpacing.md),
              _PhaseHeader(
                key: const ValueKey('trip_phase_header'),
                title: _phaseTitle(status, projection.isReturning),
                subtitle: _phaseSubtitle(status, projection.isReturning),
              ),
              if (isDriverAssigned || isInTransit) ...[
                const SizedBox(height: VaayuSpacing.sm),
                VaayuButton(
                  key: const Key('trip_chat_open'),
                  label: tr('Message the driver'),
                  variant: VaayuButtonVariant.outlined,
                  leadingIcon: Icons.chat_bubble_outline,
                  onPressed: () => Navigator.of(context).push(MaterialPageRoute(
                    builder: (_) => TripChatScreen(
                      service: TripChatService(apiClient: controller.apiClient),
                      tripId: projection.tripId,
                      myRole: 'CUSTOMER',
                      otherPartyLabel: 'the driver',
                    ),
                  )),
                ),
                if (projection.trackingToken != null) ...[
                  const SizedBox(height: VaayuSpacing.sm),
                  ShareTrackingButton(
                    apiClient: controller.apiClient,
                    token: projection.trackingToken!,
                    receiverName: null,
                  ),
                ],
              ],

              if (onHelp != null) ...[
                const SizedBox(height: VaayuSpacing.sm),
                VaayuButton(
                  key: const Key('trip_help_assistant'),
                  label: tr('Help with this order'),
                  variant: VaayuButtonVariant.outlined,
                  leadingIcon: Icons.smart_toy_outlined,
                  onPressed: () => onHelp!(projection.tripId),
                ),
              ],

              const SizedBox(height: VaayuSpacing.md),

              // 2. Searching Radar Card
              if (isSearching && !topMap) ...[
                LiveTripMap(
                  tripId: projection.tripId,
                  vehicleId: projection.vehicleId ?? projection.vehicleName,
                  pickup: (projection.pickupLat, projection.pickupLng),
                  drop: (projection.dropLat, projection.dropLng),
                  stops: [for (final s in projection.stops) ((s.lat, s.lng), s.isPickup)],
                  loadRoute: (a, b, c, d) => controller.routeBetween(a, b, c, d, via: [for (final s in projection.stops) (s.lat, s.lng)]),
                  height: 180,
                ),
                const SizedBox(height: VaayuSpacing.md),
              ],
              if (isSearching)
                VaayuCard(
                  backgroundColor: colors.surfaceElevated,
                  child: Column(
                    children: [
                      const SizedBox(height: VaayuSpacing.sm),
                      _SearchStages(key: const ValueKey('search_stages'), stage: status == 'DRIVER_ASSIGNED' ? 2 : (status == 'CREATED' || status == 'REQUESTED') ? 0 : 1),
                      const SizedBox(height: VaayuSpacing.md),
                      // Live search status: how many drivers could take it, how long we keep looking,
                      // and any other vehicle type with a free driver close by.
                      ValueListenableBuilder<DriverSearchStatus?>(
                        valueListenable: controller.searchStatus,
                        builder: (context, search, _) {
                          if (search == null || search.message.isEmpty) {
                            return Text(tr('Matching with nearest active verified partner'), style: TextStyle(fontSize: 12, color: colors.textSecondary));
                          }
                          return Column(
                            key: const ValueKey('customer_search_status'),
                            children: [
                              Text(search.message, textAlign: TextAlign.center, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: colors.textPrimary)),
                              if (search.timeLeftLabel != null) ...[
                                const SizedBox(height: 2),
                                Text(search.timeLeftLabel!, textAlign: TextAlign.center, style: TextStyle(fontSize: 12, color: colors.textSecondary)),
                              ],
                              if (search.freeDrivers == 0 && search.otherVehicleTypes.isNotEmpty) ...[
                                const SizedBox(height: VaayuSpacing.sm),
                                Container(
                                  key: const ValueKey('customer_other_vehicles'),
                                  width: double.infinity,
                                  padding: const EdgeInsets.all(VaayuSpacing.sm),
                                  decoration: BoxDecoration(color: colors.primary.withValues(alpha: 0.08), borderRadius: VaayuRadius.smBorder, border: Border.all(color: colors.primary.withValues(alpha: 0.4))),
                                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                    Text(tr('Free nearby in another vehicle'), style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: colors.primary)),
                                    const SizedBox(height: 2),
                                    for (final o in search.otherVehicleTypes.take(3)) Text(o.label, style: TextStyle(fontSize: 12, color: colors.textPrimary)),
                                    const SizedBox(height: 2),
                                    Text(tr('If it fits your parcel, you can cancel and book that vehicle to go sooner.'), style: TextStyle(fontSize: 11, color: colors.textSecondary)),
                                  ]),
                                ),
                              ],
                            ],
                          );
                        },
                      ),
                      const SizedBox(height: VaayuSpacing.lg),
                      VaayuButton(
                        label: tr('Cancel request'),
                        variant: VaayuButtonVariant.outlined,
                        onPressed: () => _openCancelSheet(context),
                      ),
                    ],
                  ),
                ),

              // 3. Hand-over codes. The server decides which ones this user may see:
              //    pickup code -> sender; delivery code -> receiver (or sender if same person).
              // 3a. Receiver was not there: the parcel is coming back; the sender's pickup code closes it.
              if (projection.isReturning) ...[
                VaayuCard(
                  key: const ValueKey('customer_returning_card'),
                  borderColor: colors.warning,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(tr('Parcel coming back to you'), style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: colors.textPrimary)),
                      const SizedBox(height: 4),
                      Text('${projection.returnReason ?? 'It could not be delivered'}.', style: TextStyle(fontSize: 13, color: colors.textSecondary)),
                      if (projection.returnMessage != null) ...[
                        const SizedBox(height: VaayuSpacing.sm),
                        Text(projection.returnMessage!, key: const ValueKey('customer_return_message'), style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: colors.textPrimary)),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: VaayuSpacing.md),
                if (projection.pickupOtp != null)
                  _HandoverCodeBanner(
                    key: const ValueKey('return_code_banner'),
                    label: tr('Return code'),
                    hint: tr('Give this to the driver when they hand the parcel back to you'),
                    code: projection.pickupOtp!,
                    emphasised: true,
                  ),
              ],
              if (projection.wasReturned) ...[
                VaayuCard(
                  key: const ValueKey('customer_returned_card'),
                  child: Column(
                    children: [
                      Icon(Icons.assignment_return_outlined, color: colors.warning, size: 44),
                      const SizedBox(height: VaayuSpacing.sm),
                      Text(tr('Parcel returned to you'), style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: colors.textPrimary)),
                      const SizedBox(height: 4),
                      Text(
                        projection.returnCollectFromSender > 0
                            ? 'You paid the driver ₹${projection.returnCollectFromSender.toStringAsFixed(0)} (fare + ₹${projection.returnCharge.toStringAsFixed(0)} return charge).'
                            : 'A return charge of ₹${projection.returnCharge.toStringAsFixed(0)} will be added to your next booking.',
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 13, color: colors.textSecondary),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: VaayuSpacing.md),
              ],

              if (!isCompleted && !isCancelled && !projection.isReturning && !projection.wasReturned) ...[
                if (!isSearching && projection.pickupOtp != null && !projection.isPickupDone)
                  _HandoverCodeBanner(
                    key: const ValueKey('pickup_code_banner'),
                    label: tr('Pickup code'),
                    hint: tr('Give this to the driver when they collect the parcel'),
                    code: projection.pickupOtp!,
                  ),
                for (final st in projection.stops.where((x) => !x.done && x.code != null))
                  if (st.contactPhone != null)
                    Padding(
                      key: ValueKey('stop_code_note_${st.id}'),
                      padding: const EdgeInsets.only(bottom: VaayuSpacing.md),
                      child: Text('The code for ${st.isPickup ? 'pickup' : 'drop'} at ${st.address} was sent to ${_maskPhone(st.contactPhone!)}. They give it to the driver there.', style: TextStyle(fontSize: 13, color: colors.textSecondary)),
                    )
                  else
                    _HandoverCodeBanner(
                      key: ValueKey('stop_code_banner_${st.id}'),
                      label: tr('Stop code'),
                      hint: '${st.isPickup ? 'Pickup' : 'Drop'} at ${st.address}. Give this to the driver there',
                      code: st.code!,
                    ),
                if (projection.deliveryOtp != null)
                  _HandoverCodeBanner(
                    key: const ValueKey('delivery_code_banner'),
                    label: tr('Delivery code'),
                    hint: tr('Give this to the driver only when the parcel reaches you'),
                    code: projection.deliveryOtp!,
                    emphasised: projection.isPickupDone,
                  )
                else if (projection.receiverPhone != null)
                  Padding(
                    key: const ValueKey('receiver_code_note'),
                    padding: const EdgeInsets.only(bottom: VaayuSpacing.md),
                    child: Text(
                      'The delivery code was sent to ${projection.receiverName ?? 'the receiver'} '
                      '(${_maskPhone(projection.receiverPhone!)}). They give it to the driver at drop-off.',
                      style: TextStyle(fontSize: 12, color: colors.textSecondary),
                    ),
                  ),
              ],

              if (isDriverAssigned || isInTransit || projection.isReturning) ...[
                // Driver Profile Card
                VaayuCard(
                  child: Row(
                    children: [
                      Container(
                        width: 48,
                        height: 48,
                        decoration: BoxDecoration(
                          color: colors.surface,
                          shape: BoxShape.circle,
                          border: Border.all(color: colors.border),
                        ),
                        child: Icon(Icons.person, color: colors.textPrimary, size: 28),
                      ),
                      const SizedBox(width: VaayuSpacing.md),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              projection.driverName ?? 'Assigned Partner',
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w700,
                                color: colors.textPrimary,
                              ),
                            ),
                            // How the customer recognises the vehicle at the door.
                            if ((projection.driverVehicleNumber ?? '').isNotEmpty || (projection.vehicleName ?? '').isNotEmpty)
                              Text(
                                [projection.driverVehicleNumber, projection.vehicleName].where((x) => (x ?? '').isNotEmpty).join(' • '),
                                key: const Key('customer_driver_vehicle'),
                                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: colors.textPrimary),
                              ),
                            const SizedBox(height: 2),
                            Row(
                              children: [
                                if (projection.driverRating != null) ...[
                                  MetricChip(
                                    icon: Icons.star,
                                    value: projection.driverRating!.toStringAsFixed(1),
                                    accentColor: colors.warning,
                                  ),
                                  const SizedBox(width: VaayuSpacing.xs),
                                ] else ...[
                                  Text(
                                    tr('New partner'),
                                    style: TextStyle(fontSize: 12, color: colors.textSecondary),
                                  ),
                                  const SizedBox(width: VaayuSpacing.xs),
                                ],
                                if (projection.driverPhone != null)
                                  Flexible(
                                    child: Text(
                                      projection.driverPhone!,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(fontSize: 12, color: colors.textSecondary),
                                    ),
                                  ),
                              ],
                            ),
                          ],
                        ),
                      ),
                      IconButton(
                        icon: Icon(Icons.phone, color: colors.primary),
                        onPressed: () {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(content: Text('Calling ${projection.driverPhone ?? "Driver"}...')),
                          );
                        },
                      ),
                    ],
                  ),
                ),

                const SizedBox(height: VaayuSpacing.md),

                // 4. Live Decoupled GPS Telemetry Feed
                StreamBuilder<DriverLocationProjection>(
                  stream: locationStore.locationsStream,
                  initialData: locationStore.getLocation(projection.tripId),
                  builder: (context, locSnapshot) {
                    final loc = locSnapshot.data ?? locationStore.getLocation(projection.tripId);
                    final lat = loc?.latitude ?? projection.driverLat;
                    final lng = loc?.longitude ?? projection.driverLng;
                    final seq = loc?.sequence;

                    return VaayuCard(
                      backgroundColor: colors.surface,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Row(
                                children: [
                                  AnimatedRotation(
                                    turns: ((seq ?? 0) % 360) / 360.0,
                                    duration: disableAnimations ? Duration.zero : const Duration(milliseconds: 300),
                                    curve: Curves.easeOutCubic,
                                    child: Icon(Icons.navigation, color: colors.secondary, size: 18),
                                  ),
                                  const SizedBox(width: VaayuSpacing.xs),
                                  Text(
                                    tr('Driver location'),
                                    style: TextStyle(
                                      fontSize: 13,
                                      fontWeight: FontWeight.w700,
                                      color: colors.textPrimary,
                                    ),
                                  ),
                                ],
                              ),
                              // Positions reach the app either as live pushes (with a sequence number) or with the
                              // trip refresh; either way a known position means tracking works.
                              if ((seq != null || (lat != null && lng != null)) && !kDebugMode)
                                StatusBadge(key: const Key('driver_location_live'), label: tr('Live'), type: StatusBadgeType.online)
                              else if (seq != null)
                                MetricChip(
                                  label: tr('GPS Seq'),
                                  value: '#$seq',
                                  accentColor: colors.secondary,
                                )
                              else
                                StatusBadge(label: tr('Connecting'), type: StatusBadgeType.connecting),
                            ],
                          ),
                          if (!topMap) ...[
                          const SizedBox(height: VaayuSpacing.sm),
                          LiveTripMap(
                            tripId: projection.tripId,
                            vehicleId: projection.vehicleId ?? projection.vehicleName,
                            pickup: (projection.pickupLat, projection.pickupLng),
                            drop: (projection.dropLat, projection.dropLng),
                            driver: lat != null && lng != null ? (lat, lng) : null,
                            stops: [for (final s in projection.stops) ((s.lat, s.lng), s.isPickup)],
                            loadRoute: (a, b, c, d) => controller.routeBetween(a, b, c, d, via: [for (final s in projection.stops) (s.lat, s.lng)]),
                            loadEta: controller.liveEta,
                            audience: TripMapAudience.customer,
                            height: 240,
                          ),
                          ],
                          const SizedBox(height: VaayuSpacing.sm),
                          Text(
                            _driverDistanceLine(projection, lat, lng),
                            key: const Key('driver_distance_line'),
                            style: TextStyle(fontSize: 13, color: colors.textSecondary),
                          ),
                          if (kDebugMode && lat != null && lng != null) ...[
                            const SizedBox(height: 4),
                            Text(
                              'Coordinates: ${lat.toStringAsFixed(5)}, ${lng.toStringAsFixed(5)}',
                              style: TextStyle(fontSize: 10, color: colors.textTertiary),
                            ),
                          ],
                        ],
                      ),
                    );
                  },
                ),
              ],

              // 5. In-Transit View
              if (isInTransit) ...[
                VaayuCard(
                  backgroundColor: colors.surface,
                  child: Column(
                    children: [
                      Row(
                        children: [
                          Icon(Icons.inventory_2_outlined, color: colors.primary, size: 20),
                          const SizedBox(width: VaayuSpacing.sm),
                          Expanded(
                            child: Text(
                              tr('Your parcel is with the driver'),
                              style: TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w700,
                                color: colors.textPrimary,
                              ),
                            ),
                          ),
                          StatusBadge(label: status == 'DRIVER_AT_DROPOFF' ? 'At drop' : 'On the way', type: StatusBadgeType.online),
                        ],
                      ),
                      const SizedBox(height: VaayuSpacing.sm),
                      const Divider(),
                      const SizedBox(height: VaayuSpacing.sm),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(tr('Fare (fixed at booking)'), style: TextStyle(fontSize: 13, color: colors.textSecondary)),
                          Text(
                            '₹${projection.totalFare.toStringAsFixed(2)}',
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w800,
                              color: colors.primary,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],

              // 6. Completed Receipt Card
              if (isCompleted) ...[
                VaayuCard(
                  borderColor: colors.success,
                  backgroundColor: colors.success.withValues(alpha: 0.08),
                  child: Column(
                    children: [
                      Icon(Icons.check_circle, color: colors.success, size: 48),
                      const SizedBox(height: VaayuSpacing.sm),
                      Text(
                        tr('Trip completed successfully'),
                        style: TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.w800,
                          color: colors.textPrimary,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        tr('Delivered and confirmed with the delivery code'),
                        style: TextStyle(fontSize: 12, color: colors.textSecondary),
                      ),
                      const SizedBox(height: VaayuSpacing.md),
                      const Divider(),
                      for (final st in projection.stops)
                        Padding(
                          key: ValueKey('receipt_stop_${st.id}'),
                          padding: const EdgeInsets.only(top: VaayuSpacing.sm),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Icon(st.isPickup ? Icons.radio_button_checked : Icons.place, size: 18, color: colors.textSecondary),
                              const SizedBox(width: VaayuSpacing.xs),
                              Expanded(child: Text(st.address, style: TextStyle(fontSize: 13, color: colors.textPrimary))),
                            ],
                          ),
                        ),
                      if ((projection.driverName ?? '').isNotEmpty)
                        Padding(
                          key: const ValueKey('receipt_driver'),
                          padding: const EdgeInsets.only(top: VaayuSpacing.sm),
                          child: Row(
                            children: [
                              Icon(Icons.person_outline, size: 18, color: colors.textSecondary),
                              const SizedBox(width: VaayuSpacing.xs),
                              Text('Delivered by ${projection.driverName}', style: TextStyle(fontSize: 13, color: colors.textPrimary)),
                            ],
                          ),
                        ),
                      const SizedBox(height: VaayuSpacing.sm),
                      const Divider(),
                      const SizedBox(height: VaayuSpacing.sm),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(tr('Total paid'), style: TextStyle(fontSize: 14, color: colors.textSecondary)),
                          Text(
                            '₹${projection.totalFare.toStringAsFixed(2)}',
                            style: TextStyle(
                              fontSize: 22,
                              fontWeight: FontWeight.w900,
                              color: colors.success,
                            ),
                          ),
                        ],
                      ),
                      if (onRateDriver != null && onTipDriver != null && (projection.driverName ?? '').isNotEmpty) ...[
                        const SizedBox(height: VaayuSpacing.sm),
                        const Divider(),
                        const SizedBox(height: VaayuSpacing.sm),
                        Align(
                          alignment: Alignment.centerLeft,
                          child: DeliveredFeedbackCard(
                            key: ValueKey('delivered_feedback_${projection.tripId}'),
                            driverName: projection.driverName!,
                            existingRating: projection.customerRating,
                            existingTip: projection.tipRupees,
                            onRate: (rating, tags, comment) => onRateDriver!(projection.tripId, rating, tags, comment),
                            onTip: (amount) => onTipDriver!(projection.tripId, amount),
                          ),
                        ),
                      ],
                      const SizedBox(height: VaayuSpacing.lg),
                      VaayuButton(
                        label: tr('Done / Book Another Ride'),
                        onPressed: () => controller.clearActiveTrip(),
                      ),
                    ],
                  ),
                ),
              ],

              // 7. Cancelled Notice
              if (isCancelled) ...[
                VaayuCard(
                  borderColor: colors.danger,
                  backgroundColor: colors.danger.withValues(alpha: 0.08),
                  child: Column(
                    children: [
                      Icon(Icons.cancel, color: colors.danger, size: 48),
                      const SizedBox(height: VaayuSpacing.sm),
                      Text(
                        tr('Trip cancelled'),
                        style: TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.w800,
                          color: colors.textPrimary,
                        ),
                      ),
                      if ((projection.cancelReason ?? '').isNotEmpty) ...[
                        const SizedBox(height: VaayuSpacing.sm),
                        Text(projection.cancelReason!, key: const Key('trip_cancel_reason'), textAlign: TextAlign.center,
                            style: TextStyle(fontSize: 13, color: colors.textSecondary)),
                      ],
                      if ((projection.cancellationFeeRupees ?? 0) > 0) ...[
                        const SizedBox(height: VaayuSpacing.sm),
                        Text('A ₹${projection.cancellationFeeRupees!.toStringAsFixed(0)} cancellation fee will be added to your next booking.',
                            key: const Key('trip_cancel_fee'), textAlign: TextAlign.center,
                            style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: colors.warning)),
                      ],
                      const SizedBox(height: VaayuSpacing.md),
                      VaayuButton(
                        label: tr('Dismiss & Return to Booking'),
                        variant: VaayuButtonVariant.outlined,
                        onPressed: () => controller.clearActiveTrip(),
                      ),
                    ],
                  ),
                ),
              ],

              const SizedBox(height: VaayuSpacing.lg),

              // Free loading / unloading time, then a waiting charge.
              if (status == 'DRIVER_AT_PICKUP' && projection.arrivedPickupAt != null) ...[
                WaitingTimer(arrivedAt: projection.arrivedPickupAt!, vehicleId: projection.vehicleId),
                const SizedBox(height: VaayuSpacing.md),
              ],
              if (status == 'DRIVER_AT_DROPOFF' && projection.arrivedDropAt != null) ...[
                WaitingTimer(arrivedAt: projection.arrivedDropAt!, vehicleId: projection.vehicleId, activity: 'unloading'),
                const SizedBox(height: VaayuSpacing.md),
              ],

              // 8. Emergency Controls & Cancellation
              if (isDriverAssigned || isInTransit || projection.isReturning)
                Row(
                  children: [
                    Expanded(
                      child: VaayuButton(
                        key: const Key('btn_customer_sos'),
                        label: tr('SOS Alert'),
                        variant: VaayuButtonVariant.danger,
                        leadingIcon: Icons.emergency,
                        onPressed: () => confirmAndSendSos(context, controller.sendSos),
                      ),
                    ),
                    // Cancelling is possible until pickup; after that the goods are on board.
                    if (isDriverAssigned) ...[
                      const SizedBox(width: VaayuSpacing.md),
                      Expanded(
                        child: VaayuButton(
                          key: const Key('btn_cancel_order'),
                          label: tr('Cancel order'),
                          variant: VaayuButtonVariant.outlined,
                          onPressed: () => _openCancelSheet(context),
                        ),
                      ),
                    ],
                  ],
                ),
            ],
          ),
        );
        if (!topMap) return details;
        return Column(children: [
          SizedBox(
            height: MediaQuery.of(context).size.height * 0.42,
            child: StreamBuilder<DriverLocationProjection>(
              stream: locationStore.locationsStream,
              initialData: locationStore.getLocation(projection.tripId),
              builder: (context, locSnapshot) {
                final loc = locSnapshot.data ?? locationStore.getLocation(projection.tripId);
                final lat = loc?.latitude ?? projection.driverLat;
                final lng = loc?.longitude ?? projection.driverLng;
                return LiveTripMap(
                  tripId: projection.tripId,
                  vehicleId: projection.vehicleId ?? projection.vehicleName,
                  pickup: (projection.pickupLat, projection.pickupLng),
                  drop: (projection.dropLat, projection.dropLng),
                  driver: !isSearching && lat != null && lng != null ? (lat, lng) : null,
                  stops: [for (final s in projection.stops) ((s.lat, s.lng), s.isPickup)],
                  loadRoute: (a, b, c, d) => controller.routeBetween(a, b, c, d, via: [for (final s in projection.stops) (s.lat, s.lng)]),
                  loadEta: isSearching ? null : controller.liveEta,
                  audience: TripMapAudience.customer,
                  height: double.infinity,
                  radius: 0,
                );
              },
            ),
          ),
          Expanded(
            child: Container(
              transform: Matrix4.translationValues(0, -20, 0),
              decoration: BoxDecoration(
                color: colors.background,
                borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
                boxShadow: const [BoxShadow(color: Color(0x22082346), blurRadius: 16, offset: Offset(0, -4))],
              ),
              child: details,
            ),
          ),
        ]);
      },
    );
  }

  static String _phaseTitle(String status, bool returning) {
    if (returning) return tr('Parcel coming back');
    return switch (status) {
      'CREATED' || 'REQUESTED' || 'SEARCHING' || 'SEARCHING_DRIVER' || 'DRIVER_ASSIGNED' => tr('Finding a driver'),
      'DRIVER_ACCEPTED' || 'DRIVER_ARRIVING' => tr('Driver on the way'),
      'DRIVER_AT_PICKUP' => tr('Driver is at pickup'),
      'IN_TRANSIT' || 'PICKUP_CONFIRMED' || 'PICKED_UP' => tr('Trip in progress'),
      'DRIVER_AT_DROPOFF' => tr('Driver is at the drop'),
      'DELIVERED' || 'COMPLETED' => tr('Delivered'),
      'CANCELLED' => tr('Order cancelled'),
      _ => tr('Your order'),
    };
  }

  static String? _phaseSubtitle(String status, bool returning) {
    if (returning) return null;
    return switch (status) {
      'DRIVER_ACCEPTED' || 'DRIVER_ARRIVING' => tr('Share the pickup code when they arrive.'),
      'DRIVER_AT_PICKUP' => tr('Hand over the parcel and give the pickup code.'),
      'IN_TRANSIT' || 'PICKUP_CONFIRMED' || 'PICKED_UP' => tr('Your parcel is with the driver.'),
      'DRIVER_AT_DROPOFF' => tr('The receiver gives the delivery code to the driver.'),
      _ => null,
    };
  }

  Future<void> _openCancelSheet(BuildContext context) async {
    final messenger = ScaffoldMessenger.of(context);
    final cancelled = await CancelOrderSheet.show(
      context,
      title: tr('Cancel this order?'),
      reasons: customerCancelReasons,
      loadQuote: controller.cancelQuote,
      onConfirm: (reason) async {
        final ok = await controller.cancelActiveTrip(reason.label, reasonCode: reason.code);
        return ok ? null : (controller.lastCancelError ?? 'Could not cancel. Please try again.');
      },
    );
    if (cancelled == true) {
      messenger.showSnackBar(SnackBar(content: Text(tr('Order cancelled'))));
    }
  }

  /// "Driver is 1.2 km from pickup" before pickup, "... from drop" after.
  String _driverDistanceLine(LocalTripProjection p, double? lat, double? lng) {
    if (lat == null || lng == null || lat == 0.0) return tr('Waiting for the driver\'s location...');
    final s = p.status.toUpperCase();
    final toDrop = const {'PICKUP_CONFIRMED', 'IN_TRANSIT', 'PICKED_UP', 'DRIVER_AT_DROPOFF'}.contains(s);
    final tLat = toDrop ? p.dropLat : p.pickupLat;
    final tLng = toDrop ? p.dropLng : p.pickupLng;
    if (tLat == 0.0) return tr('Driver is on the way');
    const r = 6371.0;
    double rad(double d) => d * math.pi / 180;
    final dLat = rad(tLat - lat), dLng = rad(tLng - lng);
    final a = math.pow(math.sin(dLat / 2), 2) + math.cos(rad(lat)) * math.cos(rad(tLat)) * math.pow(math.sin(dLng / 2), 2);
    final km = 2 * r * math.asin(math.sqrt(a));
    final where = toDrop ? 'the drop point' : 'pickup';
    if (km < 0.15) return 'Driver is at $where';
    return km < 1 ? 'Driver is ${(km * 1000).round()} m from $where' : 'Driver is ${km.toStringAsFixed(1)} km from $where';
  }

  String _formatStatusLabel(String status) {
    return switch (status) {
      'CREATED' || 'REQUESTED' || 'SEARCHING' || 'SEARCHING_DRIVER' || 'DRIVER_ASSIGNED' => tr('Finding driver'),
      'DRIVER_ACCEPTED' => tr('Driver assigned'),
      'DRIVER_ARRIVING' => tr('Driver arriving'),
      'DRIVER_AT_PICKUP' => tr('At pickup point'),
      'PICKUP_CONFIRMED' => tr('Parcel picked up'),
      'IN_TRANSIT' || 'PICKED_UP' => tr('On the Way'),
      'DRIVER_AT_DROPOFF' => tr('Arrived at Destination'),
      'DELIVERED' || 'COMPLETED' => tr('Completed'),
      'CANCELLED' => tr('Cancelled'),
      'RETURNING_TO_SENDER' => tr('Returning to You'),
      'FAILED' => tr('Returned'),
      _ => status,
    };
  }

  StatusBadgeType _statusBadgeType(String status) {
    return switch (status) {
      'CREATED' || 'REQUESTED' || 'SEARCHING' || 'SEARCHING_DRIVER' || 'DRIVER_ASSIGNED' => StatusBadgeType.connecting,
      'DRIVER_ACCEPTED' || 'DRIVER_ARRIVING' => StatusBadgeType.online,
      'DRIVER_AT_PICKUP' => StatusBadgeType.warning,
      'PICKUP_CONFIRMED' || 'IN_TRANSIT' || 'PICKED_UP' || 'DRIVER_AT_DROPOFF' => StatusBadgeType.online,
      'DELIVERED' || 'COMPLETED' => StatusBadgeType.online,
      'CANCELLED' => StatusBadgeType.danger,
      'RETURNING_TO_SENDER' => StatusBadgeType.warning,
      _ => StatusBadgeType.neutral,
    };
  }
}

/// Shows only the last 4 digits of a phone number, e.g. "••••••3210".
String _maskPhone(String phone) {
  final digits = phone.replaceAll(RegExp(r'\D'), '');
  if (digits.length < 4) return phone;
  return '••••••${digits.substring(digits.length - 4)}';
}

/// A 4-digit hand-over code the user reads out to the driver.
class _HandoverCodeBanner extends StatelessWidget {
  final String label;
  final String hint;
  final String code;
  final bool emphasised;

  const _HandoverCodeBanner({
    super.key,
    required this.label,
    required this.hint,
    required this.code,
    this.emphasised = true,
  });

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final accent = emphasised ? colors.primary : colors.secondary;
    return Semantics(
      label: '$label $code. $hint',
      child: Container(
        margin: const EdgeInsets.only(bottom: VaayuSpacing.md),
        padding: const EdgeInsets.symmetric(horizontal: VaayuSpacing.md, vertical: VaayuSpacing.sm * 1.5),
        decoration: BoxDecoration(
          color: accent.withValues(alpha: 0.12),
          borderRadius: VaayuRadius.lgBorder,
          border: Border.all(color: accent, width: 1.5),
        ),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    label,
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 0.8,
                      color: accent,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(hint, style: TextStyle(fontSize: 12, color: colors.textPrimary)),
                ],
              ),
            ),
            const SizedBox(width: VaayuSpacing.sm),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
              decoration: BoxDecoration(
                color: accent,
                borderRadius: VaayuRadius.mdBorder,
              ),
              child: Text(
                code,
                style: TextStyle(
                  fontSize: 22,
                  fontWeight: FontWeight.w900,
                  letterSpacing: 4,
                  color: colors.onPrimary,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Big title for the current stage of the trip, so each stage reads as its own screen.
class _PhaseHeader extends StatelessWidget {
  final String title;
  final String? subtitle;
  const _PhaseHeader({super.key, required this.title, this.subtitle});

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(title, style: Theme.of(context).textTheme.headlineMedium),
        if (subtitle != null) ...[
          const SizedBox(height: 4),
          Text(subtitle!, style: TextStyle(fontSize: 14, color: colors.textSecondary)),
        ],
        const SizedBox(height: VaayuSpacing.md),
      ],
    );
  }
}

/// The three named steps of finding a driver, with how long the search has been running.
class _SearchStages extends StatefulWidget {
  final int stage;
  const _SearchStages({super.key, required this.stage});

  @override
  State<_SearchStages> createState() => _SearchStagesState();
}

class _SearchStagesState extends State<_SearchStages> {
  final Stopwatch _watch = Stopwatch()..start();
  Timer? _tick;
  static const List<String> _names = ['Order placed', 'Looking for drivers near the pickup', 'Waiting for a driver to accept'];

  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final secs = _watch.elapsed.inSeconds;
    final clock = '${secs ~/ 60}:${(secs % 60).toString().padLeft(2, '0')}';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (var i = 0; i < _names.length; i++)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 5),
            child: Row(children: [
              if (i < widget.stage)
                Icon(Icons.check_circle, size: 22, color: colors.success)
              else if (i == widget.stage)
                SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 3, color: colors.cta))
              else
                Icon(Icons.radio_button_unchecked, size: 22, color: colors.textTertiary),
              const SizedBox(width: VaayuSpacing.sm),
              Expanded(
                child: Text(
                  _names[i],
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: i == widget.stage ? FontWeight.w700 : FontWeight.w400,
                    color: i > widget.stage ? colors.textTertiary : colors.textPrimary,
                  ),
                ),
              ),
            ]),
          ),
        const SizedBox(height: 4),
        Text('Searching for $clock', key: const ValueKey('search_clock'), style: TextStyle(fontSize: 12, color: colors.textSecondary)),
      ],
    );
  }
}
