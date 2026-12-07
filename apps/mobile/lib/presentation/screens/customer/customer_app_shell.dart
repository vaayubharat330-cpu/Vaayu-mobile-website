import '../../../domain/profile/profile_service.dart';
import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../core/models/auth_session.dart';
import '../../../core/projection/driver_location_store.dart';
import '../../../core/websocket/websocket_client.dart';
import '../../../domain/business/business_service.dart';
import '../../../domain/support/support_service.dart';
import '../../../domain/wallet/wallet_service.dart';
import '../../state/customer_trip_controller.dart';
import '../business/business_mode_screen.dart';
import '../common/account_screen.dart';
import 'customer_home_screen.dart';
import 'customer_orders_screen.dart';
import 'customer_wallet_screen.dart';
import 'incoming_deliveries_screen.dart';
import '../../../core/i18n/app_language.dart';

/// The customer app after sign-in: Book, Orders, Parcels for me, Wallet, Account.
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
  int _index = 0;
  bool _business = false;
  // Bumped each time a tab is opened so lists and balances reload with fresh data.
  final List<int> _visits = [0, 0, 0, 0, 0];

  void _select(int i) => setState(() {
        _index = i;
        _visits[i]++;
      });

  Future<void> _openActiveTrip(String tripId) async {
    _select(0);
    await widget.controller.resumeTrip(tripId);
  }

  @override
  Widget build(BuildContext context) {
    final pages = <Widget>[
      CustomerHomeScreen(
        controller: widget.controller,
        locationStore: widget.locationStore,
        webSocketClient: widget.webSocketClient,
        onRateDriver: (tripId, rating, tags, comment) => widget.walletService.rateDriver(tripId: tripId, rating: rating, tags: tags, comment: comment),
        onTipDriver: (tripId, amount) async { await widget.walletService.tipDriver(tripId: tripId, amount: amount); },
      ),
      CustomerOrdersScreen(
        key: ValueKey('orders_${_visits[1]}'),
        controller: widget.controller,
        onOpenActiveTrip: _openActiveTrip,
        onTip: (tripId, amount) async { await widget.walletService.tipDriver(tripId: tripId, amount: amount); },
      ),
      IncomingDeliveriesScreen(key: ValueKey('incoming_${_visits[2]}'), controller: widget.controller),
      CustomerWalletScreen(key: ValueKey('wallet_${_visits[3]}'), walletService: widget.walletService),
      AccountScreen(
        session: widget.session,
        onSignOut: widget.onSignOut,
        onOpenDeveloperTools: widget.onOpenDeveloperTools,
        supportService: widget.supportService,
        profileService: widget.profileService,
        loadSavedPlaces: widget.controller.savedPlaces,
        deleteSavedPlace: widget.controller.deletePlace,
      ),
    ];

    final biz = widget.businessService;
    final switcher = biz == null
        ? null
        : SegmentedButton<bool>(
            key: const ValueKey('mode_switch'),
            showSelectedIcon: false,
            segments: const [
              ButtonSegment(value: false, label: FittedBox(fit: BoxFit.scaleDown, child: Text('Personal', maxLines: 1, softWrap: false)), icon: Icon(Icons.person_outline)),
              ButtonSegment(value: true, label: FittedBox(fit: BoxFit.scaleDown, child: Text('Business', maxLines: 1, softWrap: false)), icon: Icon(Icons.business_center_outlined)),
            ],
            selected: {_business},
            onSelectionChanged: (s) => setState(() => _business = s.first),
          );
    if (biz != null && _business) {
      return Scaffold(
        body: BusinessModeScreen(
          service: biz,
          phone: widget.session?.phone ?? '',
          contactName: widget.session?.name,
          search: (q) => widget.controller.searchPlaces(q),
          addressAt: widget.controller.addressAt,
          modeSwitch: switcher!,
        ),
      );
    }

    return Scaffold(
      body: switcher == null
          ? IndexedStack(index: _index, children: pages)
          : Column(children: [
              SafeArea(bottom: false, child: Padding(padding: const EdgeInsets.fromLTRB(16, 8, 16, 4), child: switcher)),
              Expanded(child: IndexedStack(index: _index, children: pages)),
            ]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: _select,
        destinations: [
          NavigationDestination(icon: const Icon(Icons.local_shipping_outlined), selectedIcon: const Icon(Icons.local_shipping), label: tr('Send')),
          NavigationDestination(icon: const Icon(Icons.receipt_long_outlined), selectedIcon: const Icon(Icons.receipt_long), label: tr('Orders')),
          NavigationDestination(icon: const Icon(Icons.move_to_inbox_outlined), selectedIcon: const Icon(Icons.move_to_inbox), label: tr('For me')),
          NavigationDestination(icon: const Icon(Icons.account_balance_wallet_outlined), selectedIcon: const Icon(Icons.account_balance_wallet), label: tr('Wallet')),
          NavigationDestination(icon: const Icon(Icons.person_outline), selectedIcon: const Icon(Icons.person), label: tr('Account')),
        ],
      ),
    );
  }
}
