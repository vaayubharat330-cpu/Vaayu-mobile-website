import 'dart:async';
import 'dart:io' show Platform;
import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import '../../../core/projection/local_trip_projection.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../core/websocket/websocket_client.dart';
import '../../../domain/driver/driver_models.dart';
import '../../common/widgets/status_badge.dart';
import '../../common/widgets/vaayu_brand.dart';
import '../../common/widgets/vaayu_card.dart';
import '../../state/driver_partner_controller.dart';
import '../../state/view_state.dart';
import 'driver_active_trip_cockpit.dart';
import 'driver_duty_toggle_card.dart';
import 'driver_incoming_offer_sheet.dart';
import 'driver_kyc_status_screen.dart';
import 'live_camera_share_screen.dart';
import '../../../core/i18n/app_language.dart';
import 'driver_help_sheets.dart';
import 'driver_incentives_screen.dart';
import 'driver_referral_screen.dart';
import '../../../domain/driver/referral_service.dart';
import '../../../domain/support/support_service.dart';
import '../../../domain/maps/geo.dart';
import '../../../domain/maps/map_service.dart';
import '../../../domain/telemetry/driver_location_sender.dart';
import '../../common/widgets/vaayu_map.dart';
import '../../../domain/driver/duty_stats.dart';

class DriverDashboardScreen extends StatefulWidget {
  final DriverPartnerController controller;
  final WebSocketClient webSocketClient;
  final VoidCallback? onLogout;
  final bool enableOfferTimer;

  /// For the Help button: raise a request or ask for a call back.
  final SupportService? supportService;
  const DriverDashboardScreen({super.key, required this.controller, required this.webSocketClient, this.onLogout, this.enableOfferTimer = true, this.supportService});
  @override
  State<DriverDashboardScreen> createState() => _DriverDashboardScreenState();
}

class _DriverDashboardScreenState extends State<DriverDashboardScreen> with WidgetsBindingObserver {
  bool _isTogglingDuty = false;
  bool _isAcceptingOffer = false;

  // Pull down at the top of the Duty screen: a map opens with where you are right now, and the
  // screen refreshes. Scroll back up (or tap close) to put the map away.
  static final bool _inWidgetTest = Platform.environment.containsKey('FLUTTER_TEST');
  static final ValueNotifier<GpsFix?> _noFixes = ValueNotifier<GpsFix?>(null);
  static const double _mapOpen = 0.45, _mapMax = 0.8;
  double _mapShare = 0;
  bool _pulling = false;
  GeoPoint? _ownFix;
  Timer? _ownGps;

  // Today's login hours, working hours and distance, measured on the phone (see DutyStats).
  final DutyStats _stats = DutyStats(persist: !_inWidgetTest);
  final List<StreamSubscription<dynamic>> _subs = [];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _loadInitialData();
    _startStats();
  }

  Future<void> _startStats() async {
    await _stats.load();
    if (!mounted) return;
    final c = widget.controller;
    void onProfile(ViewState<DriverProfile> s) { if (s.data != null) _stats.setOnline(s.data!.status == 'ONLINE'); }
    void onTrip(ViewState<LocalTripProjection> s) {
      final st = s.data?.status.toUpperCase();
      _stats.setWorking(st != null && !const {'DELIVERED', 'COMPLETED', 'CANCELLED', 'FAILED'}.contains(st));
    }
    onProfile(c.profileState);
    onTrip(c.activeDeliveryState);
    _subs.add(c.profileStream.listen(onProfile));
    _subs.add(c.activeDeliveryStream.listen(onTrip));
    c.locationSender?.fixes.addListener(_onFix);
  }

  void _onFix() {
    final f = widget.controller.locationSender?.fixes.value;
    if (f != null) _stats.addFix(f.lat, f.lng, accuracy: f.accuracy);
  }

  @override
  void dispose() {
    _ownGps?.cancel();
    for (final s in _subs) { s.cancel(); }
    widget.controller.locationSender?.fixes.removeListener(_onFix);
    _stats.dispose();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  Widget _todayCard(bool isOnline) {
    final colors = VaayuTheme.colorsOf(context);
    Widget tile(String keyName, IconData icon, String label, String value) => Expanded(
          child: Container(
            key: ValueKey(keyName),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
            decoration: BoxDecoration(color: colors.background, borderRadius: BorderRadius.circular(16)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Icon(icon, size: 18, color: colors.secondary),
              const SizedBox(height: 6),
              Text(value, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: colors.textPrimary)),
              const SizedBox(height: 2),
              Text(label, style: TextStyle(fontSize: 11, color: colors.textSecondary)),
            ]),
          ),
        );
    return VaayuCard(
      key: const Key('driver_today_card'),
      backgroundColor: colors.surface,
      child: ValueListenableBuilder<DutyStatsSnapshot>(
        valueListenable: _stats.today,
        builder: (context, t, _) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Expanded(child: Text(tr('Today on duty'), style: TextStyle(fontFamily: 'Montserrat', fontVariations: const [FontVariation('wght', 800.0)],  fontSize: 18, fontWeight: FontWeight.w800, color: colors.textPrimary))),
            if (isOnline)
              Row(mainAxisSize: MainAxisSize.min, children: [
                Container(width: 8, height: 8, decoration: BoxDecoration(color: colors.success, shape: BoxShape.circle)),
                const SizedBox(width: 6),
                Text(tr('Counting'), style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: colors.success)),
              ]),
          ]),
          const SizedBox(height: 10),
          Row(children: [
            tile('driver_today_login', Icons.schedule, tr('Login hours'), DutyStats.hours(t.online)),
            const SizedBox(width: 8),
            tile('driver_today_distance', Icons.route_outlined, tr('Distance'), '${t.km.toStringAsFixed(1)} km'),
          ]),
        ]),
      ),
    );
  }

  /// Incentives and Refer & earn, side by side under Today on duty.
  Widget _rewardsRow(DriverProfile? profile) {
    final colors = VaayuTheme.colorsOf(context);
    Widget tile(String keyName, IconData icon, String title, String sub, VoidCallback onTap) => Expanded(
          child: Material(
            key: ValueKey(keyName),
            color: colors.surface,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22)),
            clipBehavior: Clip.antiAlias,
            child: InkWell(
              onTap: onTap,
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Icon(icon, size: 28, color: const Color(0xFFB05804)),
                    const Spacer(),
                    Icon(Icons.chevron_right, color: colors.textSecondary),
                  ]),
                  const SizedBox(height: 8),
                  Text(title, style: TextStyle(fontFamily: 'Montserrat', fontVariations: const [FontVariation('wght', 800.0)],  fontSize: 15, fontWeight: FontWeight.w800, color: colors.textPrimary)),
                  const SizedBox(height: 2),
                  Text(sub, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: colors.textSecondary)),
                ]),
              ),
            ),
          ),
        );
    return IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      tile('driver_open_incentives', Icons.emoji_events_outlined, tr('Incentives'), tr('Targets and bonus offers'), () {
        Navigator.of(context).push(MaterialPageRoute(builder: (_) => DriverIncentivesScreen(load: () => loadIncentives(widget.controller.apiClient), profile: profile)));
      }),
      const SizedBox(width: 10),
      tile('driver_open_refer', Icons.card_giftcard_outlined, tr('Refer and earn'), tr('Invite friends to drive with Vaayu'), () {
        Navigator.of(context).push(MaterialPageRoute(builder: (_) => DriverReferralScreen(load: ReferralService(apiClient: widget.controller.apiClient).load)));
      }),
    ]));
  }

  void _openMap() {
    setState(() => _mapShare = _mapShare < _mapOpen ? _mapOpen : _mapShare);
    _loadInitialData();
    if (!_inWidgetTest && _ownGps == null) {
      _readOwnGps();
      _ownGps = Timer.periodic(const Duration(seconds: 5), (_) => _readOwnGps());
    }
  }

  void _closeMap() {
    _ownGps?.cancel();
    _ownGps = null;
    setState(() => _mapShare = 0);
  }

  Future<void> _readOwnGps() async {
    if (widget.controller.locationSender?.latest != null) return; // the duty GPS is already live
    try {
      final p = await MapService.myPosition();
      if (mounted) setState(() => _ownFix = p);
    } catch (_) {
      // Location off or not allowed: the label on the map says so.
    }
  }

  /// Follows the finger while the screen is pulled down at its top, and shrinks the map when the
  /// screen is scrolled back up.
  bool _onScroll(ScrollNotification n, double height) {
    if (n is OverscrollNotification && n.overscroll < 0 && n.dragDetails != null) {
      setState(() {
        _pulling = true;
        _mapShare = (_mapShare + (-n.overscroll) / height).clamp(0.0, _mapMax).toDouble();
      });
    } else if (!_pulling && _mapShare > 0 &&
        ((n is ScrollUpdateNotification && n.dragDetails != null && (n.scrollDelta ?? 0) > 0) ||
            (n is OverscrollNotification && n.dragDetails != null && n.overscroll > 0))) {
      // Scrolling up hides the map straight away; it comes back only by pulling down again.
      _closeMap();
    } else if (n is ScrollEndNotification && _pulling) {
      _pulling = false;
      // A short pull opens the map at its normal size; a tiny one is ignored.
      if (_mapShare >= 0.08) {
        _openMap();
      } else {
        _closeMap();
      }
    }
    return false;
  }

  Widget _locationMap() {
    final colors = VaayuTheme.colorsOf(context);
    return ValueListenableBuilder<GpsFix?>(
      valueListenable: widget.controller.locationSender?.fixes ?? _noFixes,
      builder: (context, liveFix, _) {
        final fix = liveFix ?? widget.controller.locationSender?.latest;
        final GeoPoint? me = fix != null ? (fix.lat, fix.lng) : _ownFix;
        return Stack(children: [
          Positioned.fill(
            // The map is made only once the panel is tall enough: made while the panel is a few pixels
            // high (at the start of a pull) it would zoom out to the whole world.
            child: LayoutBuilder(
              builder: (context, box) => _inWidgetTest || box.maxHeight < 180
                  ? const ColoredBox(color: Color(0xFFE6ECF3))
                  : VaayuTripMap(key: const ValueKey('driver_home_map'), me: me, height: double.infinity, radius: 0),
            ),
          ),
          Positioned(
            left: 10,
            bottom: 12,
            child: Container(
              key: const Key('driver_home_location_pill'),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(color: me == null ? colors.warning : const Color(0xE6082346), borderRadius: BorderRadius.circular(999)),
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
          Positioned(
            right: 10,
            top: 10,
            child: Material(
              color: colors.surface,
              shape: const CircleBorder(),
              elevation: 3,
              child: IconButton(
                key: const Key('driver_home_map_close'),
                tooltip: tr('Close map'),
                icon: Icon(Icons.keyboard_arrow_up, color: colors.textPrimary),
                onPressed: _closeMap,
              ),
            ),
          ),
        ]);
      },
    );
  }

  /// Back on screen (after another app, a call, a locked phone): check at once for an offer
  /// that arrived meanwhile, instead of waiting for the next periodic check.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && widget.controller.isOnline) widget.controller.loadOffers(quiet: true);
  }
  void _loadInitialData() { widget.controller.loadProfile(); widget.controller.loadOffers(); widget.controller.refreshActiveDelivery(); }

  Future<void> _handleDutyToggle(bool targetOnline) async {
    setState(() => _isTogglingDuty = true);
    final success = await widget.controller.setDutyStatus(targetOnline ? 'ONLINE' : 'OFFLINE');
    if (!mounted) return;
    setState(() => _isTogglingDuty = false);
    if (!success) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(widget.controller.lastDutyError ?? 'Failed to update duty status. Please try again.')));
  }

  Future<void> _handleAcceptOffer(String orderId) async {
    setState(() => _isAcceptingOffer = true);
    try {
      final success = await widget.controller.acceptOffer(orderId);
      if (mounted && !success) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(widget.controller.lastAcceptError ?? 'Unable to accept offer. It may have expired or been assigned.')));
    } finally { if (mounted) setState(() => _isAcceptingOffer = false); }
  }

  void _openKyc() {
    final driverId = widget.controller.profileState.data?.id;
    if (driverId == null || driverId.isEmpty) { ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Driver profile is still loading.'))); return; }
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => DriverKycStatusScreen(apiClient: widget.controller.apiClient, driverId: driverId)));
  }

  void _openLiveCamera(String tripId) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => LiveCameraShareScreen(apiClient: widget.controller.apiClient, tripId: tripId)));

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    return Scaffold(
      appBar: AppBar(
        title: Row(children: [const VaayuMonogram(size: 24, reversed: true), const SizedBox(width: VaayuSpacing.sm), Text('Vaayu Partner', style: Theme.of(context).textTheme.titleMedium?.copyWith(color: colors.onHeader))]),
        actions: [
          StreamBuilder<WebSocketStatus>(stream: widget.webSocketClient.statusStream, initialData: widget.webSocketClient.status, builder: (context, snapshot) { final status = snapshot.data ?? widget.webSocketClient.status; return Padding(padding: const EdgeInsets.only(right: VaayuSpacing.xs), child: Center(child: DecoratedBox(decoration: const BoxDecoration(color: Colors.white, borderRadius: VaayuRadius.pillBorder), child: StatusBadge.connection(isConnected: status == WebSocketStatus.connected, isReconnecting: status == WebSocketStatus.reconnecting || status == WebSocketStatus.connecting)))); }),
          // SOS: asks to confirm, then alerts the Vaayu safety team with the driver's location.
          _RoundAction(
            key: const Key('driver_top_sos'),
            tooltip: tr('SOS Emergency Alert'),
            onTap: () => showEmergencyHelp(context, controller: widget.controller),
            child: const CustomPaint(size: Size(24, 24), painter: _SirenPainter(Color(0xFFB05804))),
          ),
          // Help: partner FAQ, and a request or call back to the Vaayu team.
          _RoundAction(
            key: const Key('driver_top_help'),
            tooltip: tr('Help'),
            onTap: () => showHowCanWeHelp(context, controller: widget.controller, support: widget.supportService, isOnline: widget.controller.profileState.data?.status == 'ONLINE'),
            child: const Icon(Icons.help_outline, color: Colors.black87, size: 26),
          ),
          // Everything else in one menu, so the bar stays clear.
          StreamBuilder<ViewState<LocalTripProjection>>(stream: widget.controller.activeDeliveryStream, initialData: widget.controller.activeDeliveryState, builder: (context, snapshot) {
            final trip = (snapshot.data ?? widget.controller.activeDeliveryState).data;
            return PopupMenuButton<String>(
              key: const Key('driver_top_more'),
              tooltip: tr('More'),
              icon: Icon(Icons.more_vert, color: colors.onHeader),
              onSelected: (v) {
                switch (v) {
                  case 'kyc': _openKyc();
                  case 'camera': if (trip != null) _openLiveCamera(trip.tripId);
                  case 'refresh': _loadInitialData();
                  case 'logout': widget.onLogout?.call();
                }
              },
              itemBuilder: (_) => [
                PopupMenuItem(value: 'kyc', child: ListTile(leading: const Icon(Icons.verified_user_outlined), title: Text(tr('KYC & documents')))),
                PopupMenuItem(value: 'camera', enabled: trip != null, child: ListTile(leading: const Icon(Icons.videocam_outlined), title: Text(tr('Live camera')))),
                PopupMenuItem(value: 'refresh', child: ListTile(leading: const Icon(Icons.refresh), title: Text(tr('Refresh')))),
                if (widget.onLogout != null) PopupMenuItem(value: 'logout', child: ListTile(leading: const Icon(Icons.logout), title: Text(tr('Sign out')))),
              ],
            );
          }),
        ],
      ),
      body: StreamBuilder<ViewState<LocalTripProjection>>(
        stream: widget.controller.activeDeliveryStream,
        initialData: widget.controller.activeDeliveryState,
        builder: (context, activeSnapshot) {
          final active = activeSnapshot.data ?? widget.controller.activeDeliveryState;
          if (active.data != null) return DriverActiveTripCockpit(key: const ValueKey('driver_active_cockpit'), controller: widget.controller);
          return LayoutBuilder(builder: (context, box) => Column(children: [
            AnimatedContainer(
              key: const Key('driver_home_map_panel'),
              duration: _pulling || MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 220),
              curve: Curves.easeOutCubic,
              height: box.maxHeight * _mapShare,
              child: _mapShare > 0 ? ClipRect(child: _locationMap()) : const SizedBox.shrink(),
            ),
            Expanded(child: NotificationListener<ScrollNotification>(
              onNotification: (n) => _onScroll(n, box.maxHeight),
              child: SingleChildScrollView(
                key: const Key('driver_home_scroll'),
                physics: const AlwaysScrollableScrollPhysics(parent: ClampingScrollPhysics()),
                padding: const EdgeInsets.all(VaayuSpacing.md),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                if (_mapShare == 0)
                  Padding(
                    padding: const EdgeInsets.only(bottom: VaayuSpacing.sm),
                    child: InkWell(
                      key: const Key('driver_home_pull_hint'),
                      onTap: _openMap,
                      borderRadius: BorderRadius.circular(999),
                      child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                        Icon(Icons.keyboard_arrow_down, size: 18, color: colors.textSecondary),
                        const SizedBox(width: 4),
                        Text(tr('Pull down to see your location on the map'), style: TextStyle(fontSize: 12, color: colors.textSecondary)),
                      ]),
                    ),
                  ),
                StreamBuilder<ViewState<DriverProfile>>(
            stream: widget.controller.profileStream,
            initialData: widget.controller.profileState,
            builder: (context, profileSnapshot) {
              final profile = (profileSnapshot.data ?? widget.controller.profileState).data;
              final isOnline = profile?.status == 'ONLINE';
              return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                widget.controller.locationSender == null
                    ? DriverDutyToggleCard(profile: profile, isOnline: isOnline, isLoading: _isTogglingDuty, onToggleDuty: _handleDutyToggle)
                    : ValueListenableBuilder<String>(
                        valueListenable: widget.controller.locationSender!.status,
                        builder: (context, locationStatus, _) => DriverDutyToggleCard(profile: profile, isOnline: isOnline, isLoading: _isTogglingDuty, locationStatus: locationStatus, onToggleDuty: _handleDutyToggle),
                      ),
                // A new request goes right under the duty card, so the driver sees it without scrolling.
                if (isOnline) StreamBuilder<ViewState<List<DriverOffer>>>(stream: widget.controller.offersStream, initialData: widget.controller.offersState, builder: (context, offersSnapshot) {
                  final offers = (offersSnapshot.data ?? widget.controller.offersState).data ?? <DriverOffer>[];
                  return offers.isEmpty ? const SizedBox.shrink() : Padding(padding: const EdgeInsets.only(top: VaayuSpacing.md), child: DriverIncomingOfferSheet(key: ValueKey(offers.first.orderId), offer: offers.first, isAccepting: _isAcceptingOffer, enableTimer: widget.enableOfferTimer, onAccept: () => _handleAcceptOffer(offers.first.orderId), onDecline: () => widget.controller.declineOffer(offers.first.orderId), loadRoute: widget.controller.routeBetween, driverAt: widget.controller.locationSender?.latest == null ? null : (widget.controller.locationSender!.latest!.lat, widget.controller.locationSender!.latest!.lng)));
                }),
                if (profile?.accessPending == true) ...[
                  const SizedBox(height: VaayuSpacing.md),
                  Material(
                    color: colors.warning.withValues(alpha: 0.12),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22), side: BorderSide(color: colors.warning)),
                    child: ListTile(
                      key: const Key('access_pending_card'),
                      leading: Icon(Icons.hourglass_top, color: colors.warning),
                      title: Text(tr('Your application is being checked'), style: const TextStyle(fontWeight: FontWeight.w800)),
                      subtitle: Text(tr('You can go online as soon as Vaayu gives you access. Tap to see where it stands.')),
                      onTap: _openKyc,
                    ),
                  ),
                ],
                if (profile?.ownedByBusiness == true) ...[
                  const SizedBox(height: VaayuSpacing.md),
                  Material(
                    color: colors.surface,
                    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.all(Radius.circular(22))),
                    child: ListTile(
                      key: const Key('business_vehicle_card'),
                      leading: Icon(Icons.business_center_outlined, color: colors.textPrimary),
                      title: Text(tr('This vehicle belongs to a business'), style: const TextStyle(fontWeight: FontWeight.w800)),
                      subtitle: Text(tr('Your trips are for the vehicle owner. Earnings go to the owner\'s Business wallet, not to you.')),
                    ),
                  ),
                ],
                if (profile?.goToBaseKm != null) ...[
                  const SizedBox(height: VaayuSpacing.md),
                  Material(
                    color: colors.warning.withValues(alpha: 0.12),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22), side: BorderSide(color: colors.warning)),
                    child: ListTile(
                      key: const Key('go_to_base_card'),
                      leading: Icon(Icons.home_work_outlined, color: colors.warning),
                      title: Text(tr('Head back to your work place first'), style: const TextStyle(fontWeight: FontWeight.w800)),
                      subtitle: Text('${tr('The owner has planned work for this vehicle')}${profile!.goToBaseBy != null ? ' ${tr('at')} ${profile.goToBaseBy!.hour.toString().padLeft(2, '0')}:${profile.goToBaseBy!.minute.toString().padLeft(2, '0')}' : ''}. ${tr('You are about')} ${profile.goToBaseKm!.toStringAsFixed(1)} km ${tr('away')}.'),
                    ),
                  ),
                ],
                const SizedBox(height: VaayuSpacing.md),
                _todayCard(isOnline),
                const SizedBox(height: VaayuSpacing.md),
                _rewardsRow(profile),
                const SizedBox(height: VaayuSpacing.md),
                Material(
                  color: colors.surface,
                  shape: const RoundedRectangleBorder(borderRadius: BorderRadius.all(Radius.circular(22))),
                  clipBehavior: Clip.antiAlias,
                  child: ListTile(
                    leading: Icon(Icons.verified_user_outlined, color: colors.primary),
                    title: const Text('Identity and KYC', style: TextStyle(fontWeight: FontWeight.w800)),
                    subtitle: const Text('Capture and securely submit identity and vehicle documents for verification.', style: TextStyle(fontSize: 12)),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: _openKyc,
                  ),
                ),
                const SizedBox(height: VaayuSpacing.md),
                if (isOnline) StreamBuilder<ViewState<List<DriverOffer>>>(stream: widget.controller.offersStream, initialData: widget.controller.offersState, builder: (context, offersSnapshot) {
                  final offers = (offersSnapshot.data ?? widget.controller.offersState).data ?? <DriverOffer>[];
                  return offers.isNotEmpty ? const SizedBox.shrink() : VaayuCard(backgroundColor: colors.surface, child: Padding(padding: const EdgeInsets.symmetric(vertical: VaayuSpacing.lg), child: Column(children: [Icon(Icons.radar, color: colors.primary, size: 40), const SizedBox(height: VaayuSpacing.md), Text('Waiting for delivery requests', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: colors.textPrimary)), const SizedBox(height: 4), Text('New delivery requests near you will pop up here.', style: TextStyle(fontSize: 12, color: colors.textSecondary)), if (widget.controller.lastOffersCheck != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text('Last checked ${widget.controller.lastOffersCheck!.toLocal().toIso8601String().substring(11, 19)} · ${widget.controller.lastOffersResult}', key: const ValueKey('driver_offers_last_check'), style: TextStyle(fontSize: 11, color: colors.textTertiary)))])));
                }) else VaayuCard(backgroundColor: colors.surface, child: Padding(padding: const EdgeInsets.symmetric(vertical: VaayuSpacing.md), child: Row(children: [Icon(Icons.info_outline, color: colors.textTertiary, size: 20), const SizedBox(width: VaayuSpacing.md), Expanded(child: Text('You are currently OFFLINE. Switch duty mode online to start receiving commercial delivery offers.', style: TextStyle(fontSize: 12, color: colors.textSecondary)))]))),
              ]);
            },
          ),
                ]),
              ),
            )),
          ]));
        },
      ),
    );
  }
}

/// A round light-grey button in the top bar (SOS, Help).
class _RoundAction extends StatelessWidget {
  final Widget child;
  final String tooltip;
  final VoidCallback onTap;
  const _RoundAction({super.key, required this.child, required this.tooltip, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 3),
      child: Tooltip(
        message: tooltip,
        child: Material(
          color: const Color(0xFFEDEDED),
          shape: const CircleBorder(),
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: onTap,
            child: SizedBox(width: 40, height: 40, child: Center(child: child)),
          ),
        ),
      ),
    );
  }
}

/// The emergency siren: a dome on a base with light rays above.
class _SirenPainter extends CustomPainter {
  final Color color;
  const _SirenPainter(this.color);

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width, h = size.height;
    final fill = Paint()..color = color;
    final stroke = Paint()
      ..color = color
      ..strokeWidth = w * 0.09
      ..strokeCap = StrokeCap.round;
    // Base.
    canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(w * 0.14, h * 0.80, w * 0.72, h * 0.14), Radius.circular(w * 0.03)), fill);
    // Dome with a light window.
    final dome = Path()
      ..moveTo(w * 0.26, h * 0.80)
      ..lineTo(w * 0.26, h * 0.60)
      ..arcToPoint(Offset(w * 0.74, h * 0.60), radius: Radius.circular(w * 0.24))
      ..lineTo(w * 0.74, h * 0.80)
      ..close();
    canvas.drawPath(dome, fill);
    final window = Paint()..color = Colors.white;
    canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(w * 0.44, h * 0.55, w * 0.12, h * 0.25), Radius.circular(w * 0.06)), window);
    // Rays.
    canvas.drawLine(Offset(w * 0.5, h * 0.06), Offset(w * 0.5, h * 0.20), stroke);
    canvas.drawLine(Offset(w * 0.20, h * 0.16), Offset(w * 0.28, h * 0.27), stroke);
    canvas.drawLine(Offset(w * 0.80, h * 0.16), Offset(w * 0.72, h * 0.27), stroke);
    canvas.drawLine(Offset(w * 0.03, h * 0.44), Offset(w * 0.15, h * 0.47), stroke);
    canvas.drawLine(Offset(w * 0.97, h * 0.44), Offset(w * 0.85, h * 0.47), stroke);
  }

  @override
  bool shouldRepaint(covariant _SirenPainter old) => old.color != color;
}
