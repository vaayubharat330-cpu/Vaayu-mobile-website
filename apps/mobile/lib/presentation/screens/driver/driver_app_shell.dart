import 'package:flutter/material.dart' hide Text;

import '../../../core/models/auth_session.dart';
import '../../common/widgets/vaayu_nav_bar.dart';
import '../../../core/websocket/websocket_client.dart';
import '../../../domain/driver/driver_models.dart';
import '../../../domain/support/support_service.dart';
import '../../../domain/wallet/wallet_service.dart';
import '../../state/driver_partner_controller.dart';
import '../../state/view_state.dart';
import 'driver_dashboard_screen.dart';
import 'driver_earnings_screen.dart';
import 'driver_account_screen.dart';
import '../../../domain/driver/driver_support_service.dart';
import '../../../core/i18n/app_language.dart';

/// The driver app after sign-in: Duty (offers and the active trip), Earnings, Account.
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

  void _select(int i) => setState(() {
        _index = i;
        if (i == 1) _earningsVisits++;
      });

  /// Driver support adds the chosen support language to every request.
  late final SupportService? _support = widget.supportService == null ? null : DriverSupportService(apiClient: widget.controller.apiClient);

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<ViewState<DriverProfile>>(
      stream: widget.controller.profileStream,
      initialData: widget.controller.profileState,
      builder: (context, snapshot) {
        final profile = (snapshot.data ?? widget.controller.profileState).data;
        final pages = <Widget>[
          DriverDashboardScreen(controller: widget.controller, webSocketClient: widget.webSocketClient, supportService: _support),
          DriverEarningsScreen(
            key: ValueKey('earnings_$_earningsVisits'),
            walletService: widget.walletService,
            savedUpiId: profile?.payoutUpiId,
            cashLimit: profile?.availableCashLimit,
            cashInHand: profile?.cashInHand,
            serviceFeeParts: profile?.serviceFeeParts,
          ),
          DriverAccountScreen(
            session: widget.session,
            profile: profile,
            controller: widget.controller,
            onSignOut: widget.onSignOut,
            onOpenDeveloperTools: widget.onOpenDeveloperTools,
            supportService: _support,
          ),
        ];
        return Scaffold(
          body: IndexedStack(index: _index, children: pages),
          bottomNavigationBar: VaayuNavBar(
            barKey: const ValueKey('driver_nav'),
            items: [
              VaayuNavItem(keyName: 'dnav_duty', icon: Icons.power_settings_new, activeIcon: Icons.power_settings_new, label: tr('Duty'), active: _index == 0, onTap: () => _select(0)),
              VaayuNavItem(keyName: 'dnav_earnings', icon: Icons.account_balance_wallet_outlined, activeIcon: Icons.account_balance_wallet, label: tr('Earnings'), active: _index == 1, onTap: () => _select(1)),
              VaayuNavItem(keyName: 'dnav_account', icon: Icons.person_outline, activeIcon: Icons.person, label: tr('Account'), active: _index == 2, onTap: () => _select(2)),
            ],
          ),
        );
      },
    );
  }
}
