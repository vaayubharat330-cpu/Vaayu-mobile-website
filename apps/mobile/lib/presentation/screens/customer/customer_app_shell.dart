import 'package:flutter/material.dart';

import '../../../core/models/auth_session.dart';
import '../../../core/projection/driver_location_store.dart';
import '../../../core/websocket/websocket_client.dart';
import '../../../domain/support/support_service.dart';
import '../../../domain/wallet/wallet_service.dart';
import '../../state/customer_trip_controller.dart';
import '../common/account_screen.dart';
import 'customer_home_screen.dart';
import 'customer_orders_screen.dart';
import 'customer_wallet_screen.dart';
import 'incoming_deliveries_screen.dart';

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
  });

  @override
  State<CustomerAppShell> createState() => _CustomerAppShellState();
}

class _CustomerAppShellState extends State<CustomerAppShell> {
  int _index = 0;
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
      ),
      CustomerOrdersScreen(
        key: ValueKey('orders_${_visits[1]}'),
        controller: widget.controller,
        onOpenActiveTrip: _openActiveTrip,
      ),
      IncomingDeliveriesScreen(key: ValueKey('incoming_${_visits[2]}'), controller: widget.controller),
      CustomerWalletScreen(key: ValueKey('wallet_${_visits[3]}'), walletService: widget.walletService),
      AccountScreen(
        session: widget.session,
        onSignOut: widget.onSignOut,
        onOpenDeveloperTools: widget.onOpenDeveloperTools,
        supportService: widget.supportService,
      ),
    ];

    return Scaffold(
      body: IndexedStack(index: _index, children: pages),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: _select,
        destinations: const [
          NavigationDestination(icon: Icon(Icons.local_shipping_outlined), selectedIcon: Icon(Icons.local_shipping), label: 'Send'),
          NavigationDestination(icon: Icon(Icons.receipt_long_outlined), selectedIcon: Icon(Icons.receipt_long), label: 'Orders'),
          NavigationDestination(icon: Icon(Icons.move_to_inbox_outlined), selectedIcon: Icon(Icons.move_to_inbox), label: 'For me'),
          NavigationDestination(icon: Icon(Icons.account_balance_wallet_outlined), selectedIcon: Icon(Icons.account_balance_wallet), label: 'Wallet'),
          NavigationDestination(icon: Icon(Icons.person_outline), selectedIcon: Icon(Icons.person), label: 'Account'),
        ],
      ),
    );
  }
}
