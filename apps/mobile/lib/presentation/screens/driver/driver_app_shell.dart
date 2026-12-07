import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../core/models/auth_session.dart';
import '../../../core/websocket/websocket_client.dart';
import '../../../domain/driver/driver_models.dart';
import '../../../domain/support/support_service.dart';
import '../../../domain/wallet/wallet_service.dart';
import '../../state/driver_partner_controller.dart';
import '../../state/view_state.dart';
import '../../common/vehicle_icons.dart';
import '../common/account_screen.dart';
import 'driver_dashboard_screen.dart';
import 'driver_earnings_screen.dart';
import 'driver_fleet_screen.dart';
import 'driver_trips_screen.dart';
import 'driver_referral_screen.dart';
import 'driver_vehicle_change_screen.dart';
import '../../../domain/driver/referral_service.dart';
import '../../../domain/fleet/fleet_service.dart';
import '../../../core/i18n/app_language.dart';

/// The driver app after sign-in: Duty (offers and the active trip), Trips, Earnings, Account.
class DriverAppShell extends StatefulWidget {
  final AuthSession? session;
  final DriverPartnerController controller;
  final WebSocketClient webSocketClient;
  final WalletService walletService;
  final Future<void> Function() onSignOut;
  final VoidCallback? onOpenDeveloperTools;
  final SupportService? supportService;

  const DriverAppShell({
    super.key,
    required this.session,
    required this.controller,
    required this.webSocketClient,
    required this.walletService,
    required this.onSignOut,
    this.onOpenDeveloperTools,
    this.supportService,
  });

  @override
  State<DriverAppShell> createState() => _DriverAppShellState();
}

class _DriverAppShellState extends State<DriverAppShell> {
  int _index = 0;
  int _earningsVisits = 0;
  int _tripsVisits = 0;

  void _select(int i) => setState(() {
        _index = i;
        if (i == 1) _tripsVisits++;
        if (i == 2) _earningsVisits++;
      });

  List<Widget> _profileTiles(DriverProfile? p) {
    if (p == null) return const [];
    return [
      ListTile(
        leading: Icon(vehicleIconFor(p.vehicleId)),
        title: const Text('Vehicle'),
        subtitle: Text(p.vehiclePlate ?? 'Vehicle not added'),
      ),
      ListTile(
        key: const ValueKey('open_my_fleet'),
        leading: const Icon(Icons.local_shipping_outlined),
        title: const Text('My Fleet'),
        subtitle: const Text('Drivers, vehicles and today\'s totals if you own a fleet'),
        trailing: const Icon(Icons.chevron_right),
        onTap: () => Navigator.of(context).push(MaterialPageRoute(
          builder: (_) => DriverFleetScreen(service: FleetService(driverClient: widget.controller.apiClient)),
        )),
      ),
      if (widget.supportService != null)
        ListTile(
          key: const ValueKey('open_vehicle_change'),
          leading: const Icon(Icons.swap_horiz),
          title: const Text('Change vehicle or area'),
          subtitle: const Text('Ask the Vaayu team to update your vehicle or where you work'),
          trailing: const Icon(Icons.chevron_right),
          onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => DriverVehicleChangeScreen(service: widget.supportService!))),
        ),
      ListTile(
        key: const ValueKey('open_referral'),
        leading: const Icon(Icons.card_giftcard),
        title: const Text('Refer and earn'),
        subtitle: const Text('Your code for friends who want to drive with Vaayu'),
        trailing: const Icon(Icons.chevron_right),
        onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => DriverReferralScreen(load: ReferralService(apiClient: widget.controller.apiClient).load))),
      ),
      ListTile(
        leading: const Icon(Icons.star_outline),
        title: const Text('Rating'),
        subtitle: Text(p.rating == null ? 'New partner, no ratings yet' : p.rating!.toStringAsFixed(1)),
      ),
    ];
  }

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<ViewState<DriverProfile>>(
      stream: widget.controller.profileStream,
      initialData: widget.controller.profileState,
      builder: (context, snapshot) {
        final profile = (snapshot.data ?? widget.controller.profileState).data;
        final pages = <Widget>[
          DriverDashboardScreen(controller: widget.controller, webSocketClient: widget.webSocketClient),
          DriverTripsScreen(key: ValueKey('trips_$_tripsVisits'), walletService: widget.walletService, apiClient: widget.controller.apiClient, driverId: profile?.id),
          DriverEarningsScreen(
            key: ValueKey('earnings_$_earningsVisits'),
            walletService: widget.walletService,
            savedUpiId: profile?.payoutUpiId,
          ),
          AccountScreen(
            session: widget.session,
            onSignOut: widget.onSignOut,
            onOpenDeveloperTools: widget.onOpenDeveloperTools,
            supportService: widget.supportService,
            extraTiles: _profileTiles(profile),
          ),
        ];
        return Scaffold(
          body: IndexedStack(index: _index, children: pages),
          bottomNavigationBar: NavigationBar(
            selectedIndex: _index,
            onDestinationSelected: _select,
            destinations: [
              NavigationDestination(icon: const Icon(Icons.power_settings_new), label: tr('Duty')),
              NavigationDestination(icon: const Icon(Icons.local_shipping_outlined), selectedIcon: const Icon(Icons.local_shipping), label: tr('Trips')),
              NavigationDestination(icon: const Icon(Icons.account_balance_wallet_outlined), selectedIcon: const Icon(Icons.account_balance_wallet), label: tr('Earnings')),
              NavigationDestination(icon: const Icon(Icons.person_outline), selectedIcon: const Icon(Icons.person), label: tr('Account')),
            ],
          ),
        );
      },
    );
  }
}
