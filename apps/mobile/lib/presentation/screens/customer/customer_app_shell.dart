import 'address_search_sheet.dart';
import '../../../domain/profile/profile_service.dart';
import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../core/models/auth_session.dart';
import '../../../core/projection/driver_location_store.dart';
import '../../../core/websocket/websocket_client.dart';
import '../../../domain/business/business_service.dart';
import '../../../domain/support/support_service.dart';
import '../../../domain/wallet/wallet_service.dart';
import '../../common/widgets/status_badge.dart';
import '../../common/widgets/vaayu_brand.dart';
import '../../common/widgets/vaayu_nav_bar.dart';
import '../../state/customer_trip_controller.dart';
import '../business/business_mode_screen.dart';
import '../common/account_screen.dart';
import 'customer_booking_sheet.dart';
import 'customer_home_screen.dart';
import 'customer_landing_screen.dart';
import 'customer_home_fresh.dart';
import 'assistant_screen.dart';
import '../common/support_screen.dart';
import '../common/trip_chat_screen.dart';
import '../../../domain/chat/trip_chat_service.dart';
import '../../../core/ui/app_design.dart';
import 'customer_orders_screen.dart';
import 'customer_wallet_screen.dart';
import 'incoming_deliveries_screen.dart';
import '../../../core/i18n/app_language.dart';

/// The customer app after sign-in: Home, Send, Wallet, Account.
/// The app opens on Home; starting an order moves to Send, and going back Home pauses it there.
class CustomerAppShell extends StatefulWidget {
  final AuthSession? session;
  final CustomerTripController controller;
  final DriverLocationStore locationStore;
  final WebSocketClient webSocketClient;
  final WalletService walletService;
  final Future<void> Function() onSignOut;
  final VoidCallback? onOpenDeveloperTools;
  final SupportService? supportService;
  final BusinessService? businessService;
  final ProfileService? profileService;

  const CustomerAppShell({
    super.key,
    required this.session,
    required this.controller,
    required this.locationStore,
    required this.webSocketClient,
    required this.walletService,
    required this.onSignOut,
    this.onOpenDeveloperTools,
    this.supportService,
    this.businessService,
    this.profileService,
  });

  @override
  State<CustomerAppShell> createState() => _CustomerAppShellState();
}

class _CustomerAppShellState extends State<CustomerAppShell> {
  static const int _home = 0, _send = 1, _wallet = 2;
  int _index = _home;
  bool _business = false;
  // Bumped each time a tab is opened so lists and balances reload with fresh data.
  final List<int> _visits = [0, 0, 0, 0];
  final BookingLink _bookingLink = BookingLink();
  // Changed to throw away a paused order.
  int _bookingGeneration = 0;

  @override
  void dispose() {
    _bookingLink.dispose();
    super.dispose();
  }

  void _select(int i) => setState(() {
        _index = i;
        _visits[i]++;
      });

  Future<void> _openActiveTrip(String tripId) async {
    _select(_send);
    await widget.controller.resumeTrip(tripId);
  }

  /// Opening Send with no order under way starts at the vehicle list; a paused order is shown as it was.
  void _onTab(int i) {
    final fresh = i == _send && _index != _send && _bookingLink.draft.value == null;
    _select(i);
    if (fresh) WidgetsBinding.instance.addPostFrameCallback((_) => _bookingLink.start(BookingStart.otherVehicles));
  }

  void _startOrder(BookingStart start) {
    if (start == BookingStart.otherVehicles) {
      // A fresh order from the vehicle list: anything paused is discarded.
      _bookingLink.draft.value = null;
      setState(() => _bookingGeneration++);
    }
    _select(_send);
    // The booking in Send is already built (the tabs stay alive), so it can open the search straight away.
    WidgetsBinding.instance.addPostFrameCallback((_) => _bookingLink.start(start));
  }

  void _openForMe() => Navigator.of(context).push(
        MaterialPageRoute<void>(builder: (_) => IncomingDeliveriesScreen(controller: widget.controller)),
      );

  /// The Vaayu assistant. Its buttons lead back into the app: tracking, wallet, orders, booking, help.
  void _openAssistant({String? tripId}) {
    final nav = Navigator.of(context);
    final support = widget.supportService;
    nav.push(MaterialPageRoute<void>(
      builder: (ctx) => AssistantScreen(
        service: AssistantService(apiClient: widget.controller.apiClient),
        supportService: support,
        tripId: tripId,
        onOpenTrip: (id) {
          Navigator.of(ctx).pop();
          _openActiveTrip(id);
        },
        onMessageDriver: (id) => Navigator.of(ctx).push(MaterialPageRoute<void>(
          builder: (_) => TripChatScreen(
            service: TripChatService(apiClient: widget.controller.apiClient),
            tripId: id,
            myRole: 'CUSTOMER',
            otherPartyLabel: 'the driver',
          ),
        )),
        onOpenWallet: () {
          Navigator.of(ctx).pop();
          _select(_wallet);
        },
        onOpenOrders: _openOrders,
        onOpenSupport: support == null
            ? null
            : () => Navigator.of(ctx).push(MaterialPageRoute<void>(builder: (_) => SupportScreen(service: support, isDriver: false))),
        onBook: (start) {
          Navigator.of(ctx).pop();
          final how = BookingStart.values.where((b) => b.name == start).firstOrNull ?? BookingStart.drop;
          _startOrder(how);
        },
      ),
    ));
  }

  void _openOrders() => Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (ctx) => CustomerOrdersScreen(
            controller: widget.controller,
            onOpenActiveTrip: (tripId) async {
              Navigator.of(ctx).pop();
              await _openActiveTrip(tripId);
            },
            onRate: (tripId, rating, tags, comment) => widget.walletService.rateDriver(tripId: tripId, rating: rating, tags: tags, comment: comment),
          ),
        ),
      );

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<bool>(
      valueListenable: AppDesign.fresh,
      builder: (context, fresh, _) => _buildShell(context, fresh),
    );
  }

  Widget _buildShell(BuildContext context, bool fresh) {
    // Personal and Business fade into each other instead of cutting.
    return AnimatedSwitcher(
      duration: const Duration(milliseconds: 240),
      switchInCurve: Curves.easeOut,
      switchOutCurve: Curves.easeIn,
      transitionBuilder: (child, anim) => FadeTransition(
        opacity: anim,
        child: SlideTransition(position: Tween<Offset>(begin: const Offset(0, 0.015), end: Offset.zero).animate(anim), child: child),
      ),
      child: KeyedSubtree(key: ValueKey<bool>(_business), child: _buildMode(context, fresh)),
    );
  }

  Widget _buildMode(BuildContext context, bool fresh) {
    final biz = widget.businessService;
    final pages = <Widget>[
      if (fresh)
        CustomerHomeFresh(
          controller: widget.controller,
          link: _bookingLink,
          name: widget.session?.name,
          onStart: _startOrder,
          onResume: () => _select(_send),
          onDiscard: () => setState(() => _bookingGeneration++),
          onOpenForMe: _openForMe,
          onOpenBusiness: biz == null ? null : () => setState(() => _business = true),
          onOpenAssistant: () => _openAssistant(),
        )
      else
      CustomerLandingScreen(
        controller: widget.controller,
        link: _bookingLink,
        onStart: _startOrder,
        onResume: () => _select(_send),
        onDiscard: () => setState(() => _bookingGeneration++),
        onOpenForMe: _openForMe,
      ),
      CustomerHomeScreen(
        // With the Personal/Business switch the shell's top row stands in for the home app bar.
        showAppBar: biz == null,
        myName: widget.session?.name,
        myPhone: widget.session?.phone,
        bookingLink: _bookingLink,
        bookingGeneration: _bookingGeneration,
        controller: widget.controller,
        locationStore: widget.locationStore,
        webSocketClient: widget.webSocketClient,
        onRateDriver: (tripId, rating, tags, comment) => widget.walletService.rateDriver(tripId: tripId, rating: rating, tags: tags, comment: comment),
        onTipDriver: (tripId, amount) async { await widget.walletService.tipDriver(tripId: tripId, amount: amount); },
        onHelp: (tripId) => _openAssistant(tripId: tripId),
      ),
      CustomerWalletScreen(key: ValueKey('wallet_${_visits[_wallet]}'), walletService: widget.walletService),
      AccountScreen(
        session: widget.session,
        extraTiles: [
          ListTile(
            key: const Key('account_orders'),
            leading: const Icon(Icons.receipt_long_outlined),
            title: Text(tr('My orders')),
            subtitle: Text(tr('Current and past deliveries, receipts and tips')),
            trailing: const Icon(Icons.chevron_right),
            onTap: _openOrders,
          ),
          ListTile(
            key: const Key('account_assistant'),
            leading: const Icon(Icons.smart_toy_outlined),
            title: Text(tr('Vaayu assistant')),
            subtitle: Text(tr('Ask about orders, prices, codes, refunds')),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => _openAssistant(),
          ),
          SwitchListTile(
            key: const Key('account_new_design'),
            secondary: const Icon(Icons.auto_awesome_outlined),
            title: Text(tr('New look')),
            subtitle: Text(tr('Turn off to go back to the classic screens')),
            value: fresh,
            onChanged: (v) => AppDesign.setFresh(v),
          ),
        ],
        onSignOut: widget.onSignOut,
        onOpenDeveloperTools: widget.onOpenDeveloperTools,
        supportService: widget.supportService,
        profileService: widget.profileService,
        loadSavedPlaces: widget.controller.savedPlaces,
        deleteSavedPlace: widget.controller.deletePlace,
      ),
    ];

    final switcher = biz == null
        ? null
        : SegmentedButton<bool>(
            key: const ValueKey('mode_switch'),
            showSelectedIcon: false,
            style: const ButtonStyle(visualDensity: VisualDensity.compact),
            segments: const [
              ButtonSegment(value: false, label: FittedBox(fit: BoxFit.scaleDown, child: Text('Personal', maxLines: 1, softWrap: false)), icon: Icon(Icons.person_outline)),
              ButtonSegment(value: true, label: FittedBox(fit: BoxFit.scaleDown, child: Text('Business', maxLines: 1, softWrap: false)), icon: Icon(Icons.business_center_outlined)),
            ],
            selected: {_business},
            onSelectionChanged: (s) => setState(() => _business = s.first),
          );
    // One compact top row: the Vaayu symbol on the left, the Personal/Business switch on the right.
    final topRow = switcher == null
        ? null
        : Row(
            key: const ValueKey('customer_top_row'),
            children: [
              const VaayuMonogram(size: 32),
              const SizedBox(width: 12),
              Expanded(
                child: Align(
                  alignment: Alignment.centerRight,
                  child: Row(mainAxisSize: MainAxisSize.min, children: [
                    _LiveUpdatesBadge(client: widget.webSocketClient),
                    Flexible(child: switcher),
                  ]),
                ),
              ),
            ],
          );
    if (biz != null && _business) {
      return Scaffold(
        body: BusinessModeScreen(
          service: biz,
          phone: widget.session?.phone ?? '',
          contactName: widget.session?.name,
          search: (q) => widget.controller.searchPlaces(q),
          addressAt: widget.controller.addressAt,
          places: PlacesSource(
            saved: widget.controller.savedPlaces,
            recent: widget.controller.recentPlaces,
            save: (label, p) => widget.controller.savePlace(label, p.address, p.at.$1, p.at.$2),
            delete: widget.controller.deletePlace,
          ),
          modeSwitch: topRow!,
        ),
      );
    }

    // In the new look Home has its own navy header (with a Business chip), so the top row is left out there.
    final showTop = switcher != null && !(fresh && _index == _home);
    return Scaffold(
      body: !showTop
          ? IndexedStack(index: _index, children: pages)
          : Column(children: [
              SafeArea(bottom: false, child: Padding(padding: const EdgeInsets.fromLTRB(16, 8, 16, 4), child: topRow)),
              Expanded(child: IndexedStack(index: _index, children: pages)),
            ]),
      bottomNavigationBar: fresh
          ? _FreshNavBar(index: _index, onTab: _onTab, onOrders: _openOrders)
          : NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: _onTab,
        destinations: [
          NavigationDestination(icon: const Icon(Icons.home_outlined), selectedIcon: const Icon(Icons.home), label: tr('Home')),
          NavigationDestination(icon: const Icon(Icons.local_shipping_outlined), selectedIcon: const Icon(Icons.local_shipping), label: tr('Send')),
          NavigationDestination(icon: const Icon(Icons.account_balance_wallet_outlined), selectedIcon: const Icon(Icons.account_balance_wallet), label: tr('Wallet')),
          NavigationDestination(icon: const Icon(Icons.person_outline), selectedIcon: const Icon(Icons.person), label: tr('Account')),
        ],
      ),
    );
  }
}

/// The new-look bottom bar: Home, Orders, a raised orange Send button in the middle, Wallet, Account.
class _FreshNavBar extends StatelessWidget {
  final int index;
  final ValueChanged<int> onTab;
  final VoidCallback onOrders;
  const _FreshNavBar({required this.index, required this.onTab, required this.onOrders});

  @override
  Widget build(BuildContext context) {
    return VaayuNavBar(
      barKey: const ValueKey('fresh_nav'),
      items: [
        VaayuNavItem(keyName: 'nav_home', icon: Icons.home_outlined, activeIcon: Icons.home_rounded, label: tr('Home'), active: index == 0, onTap: () => onTab(0)),
        VaayuNavItem(keyName: 'nav_orders', icon: Icons.receipt_long_outlined, activeIcon: Icons.receipt_long, label: tr('Orders'), active: false, onTap: onOrders),
        VaayuNavItem(keyName: 'nav_send', icon: Icons.local_shipping_outlined, activeIcon: Icons.local_shipping_rounded, label: tr('Send'), active: index == 1, raised: true, onTap: () => onTab(1)),
        VaayuNavItem(keyName: 'nav_wallet', icon: Icons.account_balance_wallet_outlined, activeIcon: Icons.account_balance_wallet, label: tr('Wallet'), active: index == 2, onTap: () => onTab(2)),
        VaayuNavItem(keyName: 'nav_account', icon: Icons.person_outline, activeIcon: Icons.person, label: tr('Account'), active: index == 3, onTap: () => onTab(3)),
      ],
    );
  }
}

/// Shows a small badge only while live updates are down; customers do not need to know when they are up.
class _LiveUpdatesBadge extends StatelessWidget {
  final WebSocketClient client;
  const _LiveUpdatesBadge({required this.client});

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<WebSocketStatus>(
      stream: client.statusStream,
      initialData: client.status,
      builder: (context, snapshot) {
        final status = snapshot.data ?? client.status;
        if (status == WebSocketStatus.connected) return const SizedBox.shrink();
        final reconnecting = status == WebSocketStatus.reconnecting || status == WebSocketStatus.connecting;
        return Padding(
          padding: const EdgeInsets.only(right: 8),
          child: StatusBadge.connection(isConnected: false, isReconnecting: reconnecting),
        );
      },
    );
  }
}
