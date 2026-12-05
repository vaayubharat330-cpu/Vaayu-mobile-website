import 'dart:io' show Platform;
import 'package:flutter/material.dart';
import '../../../domain/maps/map_service.dart';
import 'vaayu_map.dart';

typedef RouteLoader = Future<RouteLine?> Function(double fromLat, double fromLng, double toLat, double toLng);

/// An order on the map: pickup, drop, the driver's live position and the road route between pickup and drop.
/// The route is fetched once per order; the driver pin moves as new positions arrive.
class LiveTripMap extends StatefulWidget {
  final String tripId;
  final (double, double) pickup;
  final (double, double) drop;
  final (double, double)? driver;
  final RouteLoader loadRoute;
  final double height;

  const LiveTripMap({
    super.key,
    required this.tripId,
    required this.pickup,
    required this.drop,
    required this.loadRoute,
    this.driver,
    this.height = 220,
  });

  @override
  State<LiveTripMap> createState() => _LiveTripMapState();
}

/// Widget tests run without a server: the route is only asked for there when a test turns this on.
bool liveTripMapLoadsRoutesInTests = false;
final bool _inWidgetTest = Platform.environment.containsKey('FLUTTER_TEST');

class _LiveTripMapState extends State<LiveTripMap> {
  RouteLine? _route;
  String? _loadedFor;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(LiveTripMap old) {
    super.didUpdateWidget(old);
    if (old.tripId != widget.tripId) _load();
  }

  Future<void> _load() async {
    final id = widget.tripId;
    if (_loadedFor == id) return;
    _loadedFor = id;
    if (_inWidgetTest && !liveTripMapLoadsRoutesInTests) return;
    final r = await widget.loadRoute(widget.pickup.$1, widget.pickup.$2, widget.drop.$1, widget.drop.$2);
    if (!mounted || widget.tripId != id) return;
    setState(() => _route = r);
  }

  @override
  Widget build(BuildContext context) => VaayuTripMap(
        key: const Key('live_trip_map'),
        pickup: widget.pickup,
        drop: widget.drop,
        driver: widget.driver,
        route: _route?.points ?? const [],
        height: widget.height,
      );
}
