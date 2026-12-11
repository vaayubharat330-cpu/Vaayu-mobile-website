import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import '../../../core/projection/driver_location_store.dart';
import '../../../core/projection/local_trip_projection.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../core/websocket/websocket_client.dart';
import '../../common/widgets/status_badge.dart';
import '../../common/widgets/vaayu_brand.dart';
import '../../state/customer_trip_controller.dart';
import '../../state/view_state.dart';
import 'customer_booking_sheet.dart';
import 'customer_active_ride_cockpit.dart';
import 'incoming_deliveries_screen.dart';

/// Full Customer Experience Home Screen.
/// Seamlessly transitions between Ride Booking and Live Active Ride Cockpit.
class CustomerHomeScreen extends StatelessWidget {
  final CustomerTripController controller;
  final DriverLocationStore locationStore;
  final WebSocketClient webSocketClient;
  final VoidCallback? onLogout;
  final Future<void> Function(String tripId, int rating, List<String> tags, String comment)? onRateDriver;
  final Future<void> Function(String tripId, double amount)? onTipDriver;

  /// Opens the Vaayu assistant about the order on screen.
  final void Function(String tripId)? onHelp;

  /// False when the app shell already shows the top row (Vaayu symbol and Personal/Business switch).
  final bool showAppBar;

  /// The signed-in customer, for the one-tap "I am the sender/receiver" in booking.
  final String? myName;
  final String? myPhone;

  /// Lets the Home tab start, pause and resume this booking (see [BookingLink]).
  final BookingLink? bookingLink;

  /// Changed by the shell to throw away a paused order and start a fresh booking.
  final int bookingGeneration;

  const CustomerHomeScreen({
    super.key,
    required this.controller,
    required this.locationStore,
    required this.webSocketClient,
    this.onLogout,
    this.onRateDriver,
    this.onTipDriver,
    this.onHelp,
    this.showAppBar = true,
    this.myName,
    this.myPhone,
    this.bookingLink,
    this.bookingGeneration = 0,
  });

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);

    return Scaffold(
      appBar: !showAppBar ? null : AppBar(
        title: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const VaayuWordmark(height: 26),
            const SizedBox(width: VaayuSpacing.sm),
            Text(
              'Send a parcel',
              style: Theme.of(context).textTheme.titleMedium,
            ),
          ],
        ),
        actions: [
          StreamBuilder<WebSocketStatus>(
            stream: webSocketClient.statusStream,
            initialData: webSocketClient.status,
            builder: (context, snapshot) {
              final status = snapshot.data ?? webSocketClient.status;
              final isConnected = status == WebSocketStatus.connected;
              final isReconnecting = status == WebSocketStatus.reconnecting || status == WebSocketStatus.connecting;
              // Customers only need to know when live updates are down, not that they are up.
              if (isConnected) return const SizedBox.shrink();

              return Padding(
                padding: const EdgeInsets.only(right: VaayuSpacing.sm),
                child: Center(
                  child: StatusBadge.connection(
                    isConnected: isConnected,
                    isReconnecting: isReconnecting,
                  ),
                ),
              );
            },
          ),
          IconButton(
            key: const ValueKey('incoming_deliveries_button'),
            icon: Icon(Icons.move_to_inbox_outlined, size: 20, color: colors.textSecondary),
            tooltip: 'Incoming deliveries',
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) => IncomingDeliveriesScreen(controller: controller),
              ),
            ),
          ),
          if (onLogout != null)
            IconButton(
              icon: Icon(Icons.logout, size: 20, color: colors.textSecondary),
              tooltip: 'Sign Out',
              onPressed: onLogout,
            ),
        ],
      ),
      body: StreamBuilder<ViewState<LocalTripProjection>>(
        stream: controller.activeTripStream,
        initialData: controller.activeTripState,
        builder: (context, snapshot) {
          final tripState = snapshot.data ?? controller.activeTripState;
          final hasActiveTrip = tripState.data != null;
          final activeTrip = tripState.data;
          if (activeTrip != null && activeTrip.tripId.isNotEmpty) {
            // Subscribe to this trip's live channel once (the client re-joins after
            // reconnects) and pull the full trip so the codes and driver show at once.
            final room = 'trip:${activeTrip.tripId}';
            if (!webSocketClient.subscribedRooms.contains(room)) {
              webSocketClient.joinRoom(room);
              WidgetsBinding.instance.addPostFrameCallback((_) => controller.refreshActiveTrip());
            }
          }
          final disableAnimations = MediaQuery.disableAnimationsOf(context);

          final Widget content = hasActiveTrip
              ? CustomerActiveRideCockpit(
                  key: const ValueKey('customer_active_cockpit'),
                  controller: controller,
                  locationStore: locationStore,
                  onRateDriver: onRateDriver,
                  onTipDriver: onTipDriver,
                  onHelp: onHelp,
                )
              : KeyedSubtree(
                  key: ValueKey('booking_generation_$bookingGeneration'),
                  child: CustomerBookingSheet(
                    key: const ValueKey('customer_booking_sheet'),
                    controller: controller,
                    myName: myName,
                    myPhone: myPhone,
                    link: bookingLink,
                  ),
                );

          if (disableAnimations) {
            return content;
          }

          return AnimatedSwitcher(
            duration: const Duration(milliseconds: 250),
            switchInCurve: Curves.easeOutCubic,
            switchOutCurve: Curves.easeInCubic,
            child: content,
          );
        },
      ),
    );
  }
}
