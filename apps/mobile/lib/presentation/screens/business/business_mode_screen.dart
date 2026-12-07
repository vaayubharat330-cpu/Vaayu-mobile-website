import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../domain/business/business_service.dart';
import '../../../domain/customer/customer_models.dart';
import 'business_book_screen.dart';
import 'business_more_screens.dart';
import 'business_orders_screen.dart';
import 'business_overview_screen.dart';
import 'business_register_screen.dart';

typedef BusinessPlaceSearch = Future<List<PlaceResult>> Function(String query);

/// The customer app in Business mode: overview, orders, bulk booking, and schedules / team / savings.
class BusinessModeScreen extends StatefulWidget {
  final BusinessService service;
  final String phone;
  final String? contactName;
  final BusinessPlaceSearch search;
  final Future<PlaceResult?> Function(double lat, double lng)? addressAt;
  final Future<(double, double)> Function()? myPosition;
  final Widget modeSwitch;

  const BusinessModeScreen({
    super.key,
    required this.service,
    required this.phone,
    this.contactName,
    required this.search,
    this.addressAt,
    this.myPosition,
    required this.modeSwitch,
  });

  @override
  State<BusinessModeScreen> createState() => _BusinessModeScreenState();
}

class _BusinessModeScreenState extends State<BusinessModeScreen> {
  BusinessProfile? _profile;
  bool _loading = true;
  bool _needsRegistration = false;
  String? _error;
  int _tab = 0;
  int _ordersVisits = 0;
  int _overviewVisits = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    try {
      final p = await widget.service.profile();
      if (!mounted) return;
      setState(() { _profile = p; _needsRegistration = false; _loading = false; });
    } on BusinessUnavailable catch (e) {
      if (!mounted) return;
      setState(() { _needsRegistration = e.notRegistered; _error = e.notRegistered ? null : e.message; _loading = false; });
    } catch (e) {
      if (!mounted) return;
      setState(() { _error = e.toString(); _loading = false; });
    }
  }

  @override
  Widget build(BuildContext context) {
    Widget body;
    if (_loading) {
      body = const Center(child: CircularProgressIndicator());
    } else if (_needsRegistration) {
      body = BusinessRegisterScreen(
        service: widget.service,
        phone: widget.phone,
        contactName: widget.contactName,
        onRegistered: (p) => setState(() { _profile = p; _needsRegistration = false; }),
      );
    } else if (_profile == null) {
      body = Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Text(_error ?? 'Could not open Business mode.', key: const ValueKey('business_error'), textAlign: TextAlign.center),
            const SizedBox(height: 12),
            OutlinedButton(onPressed: _load, child: const Text('Try again')),
          ]),
        ),
      );
    } else {
      final pages = <Widget>[
        BusinessOverviewScreen(service: widget.service, profile: _profile!, refreshTick: _overviewVisits),
        BusinessOrdersScreen(key: ValueKey('b_orders_$_ordersVisits'), service: widget.service),
        BusinessBookScreen(service: widget.service, search: widget.search, addressAt: widget.addressAt, myPosition: widget.myPosition, onBooked: () => setState(() { _ordersVisits++; _tab = 1; })),
        BusinessMoreScreen(service: widget.service, search: widget.search, addressAt: widget.addressAt, myPosition: widget.myPosition),
      ];
      body = Scaffold(
        body: IndexedStack(index: _tab, children: pages),
        bottomNavigationBar: NavigationBar(
          selectedIndex: _tab,
          onDestinationSelected: (i) => setState(() { if (i == 1) _ordersVisits++; if (i == 0 && _tab != 0) _overviewVisits++; _tab = i; }),
          destinations: const [
            NavigationDestination(icon: Icon(Icons.dashboard_outlined), selectedIcon: Icon(Icons.dashboard), label: 'Overview'),
            NavigationDestination(icon: Icon(Icons.receipt_long_outlined), selectedIcon: Icon(Icons.receipt_long), label: 'Orders'),
            NavigationDestination(icon: Icon(Icons.library_add_outlined), selectedIcon: Icon(Icons.library_add), label: 'Book'),
            NavigationDestination(icon: Icon(Icons.more_horiz), selectedIcon: Icon(Icons.more_horiz), label: 'More'),
          ],
        ),
      );
    }
    return Column(children: [
      SafeArea(bottom: false, child: Padding(padding: const EdgeInsets.fromLTRB(16, 8, 16, 4), child: widget.modeSwitch)),
      Expanded(child: body),
    ]);
  }
}
