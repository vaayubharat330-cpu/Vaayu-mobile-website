import 'dart:async';
import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/customer/customer_models.dart';
import '../../../domain/maps/map_service.dart';
import '../../../domain/maps/geo.dart';
import '../../common/maps/map_canvas.dart';

typedef AddressAt = Future<PlaceResult?> Function(double lat, double lng);
typedef MyPosition = Future<(double, double)> Function();

/// Full-screen map with a pin fixed in the middle. The customer moves the map under the pin;
/// the address under the pin is looked up when the map stops, and "Confirm" returns it.
class MapPinPickerScreen extends StatefulWidget {
  final String title;
  final AddressAt addressAt;
  final MyPosition myPosition;
  final (double, double)? start;
  final bool startAtMyLocation;

  const MapPinPickerScreen({
    super.key,
    required this.title,
    required this.addressAt,
    this.myPosition = MapService.myPosition,
    this.start,
    this.startAtMyLocation = false,
  });

  static Future<PlaceResult?> open(BuildContext context,
      {required String title, required AddressAt addressAt, (double, double)? start, bool startAtMyLocation = false, MyPosition? myPosition}) {
    return Navigator.of(context).push<PlaceResult>(MaterialPageRoute(
      builder: (_) => MapPinPickerScreen(
        title: title,
        addressAt: addressAt,
        start: start,
        startAtMyLocation: startAtMyLocation,
        myPosition: myPosition ?? MapService.myPosition,
      ),
    ));
  }

  @override
  State<MapPinPickerScreen> createState() => _MapPinPickerScreenState();
}

class _MapPinPickerScreenState extends State<MapPinPickerScreen> {
  final MapCanvasController _map = MapCanvasController.create();
  GeoPoint? _me;
  Timer? _debounce;
  PlaceResult? _place;
  bool _looking = false;
  bool _moving = false;
  String? _error;
  int _req = 0;
  late GeoPoint _center = widget.start ?? MapCanvas.hyderabad;

  @override
  void dispose() {
    _debounce?.cancel();
    _map.dispose();
    super.dispose();
  }

  void _onMoved(GeoPoint center, bool byUser) {
    _center = center;
    if (!_moving) setState(() => _moving = true);
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 600), _lookUp);
  }

  Future<void> _lookUp() async {
    final id = ++_req;
    final at = _center;
    setState(() {
      _moving = false;
      _looking = true;
      _error = null;
    });
    try {
      final place = await widget.addressAt(at.$1, at.$2);
      if (!mounted || id != _req) return;
      setState(() {
        _looking = false;
        _place = place;
        _error = place == null ? 'No address found here. Move the pin onto a road or building.' : null;
      });
    } catch (e) {
      if (!mounted || id != _req) return;
      setState(() {
        _looking = false;
        _place = null;
        _error = 'Could not look up this spot. Check the internet and move the pin again.';
      });
    }
  }

  Future<void> _goToMe() async {
    try {
      final (lat, lng) = await widget.myPosition();
      if (!mounted) return;
      setState(() => _me = (lat, lng));
      _map.moveTo((lat, lng), zoom: 17);
      _center = (lat, lng);
      _lookUp();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(key: const Key('my_location_failed'), content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final place = _place;
    final canConfirm = place != null && !_looking && !_moving;
    return Scaffold(
      appBar: AppBar(title: Text(widget.title)),
      body: Stack(
        children: [
          MapCanvas(
            testKey: 'pin_picker_map',
            controller: _map,
            initialCenter: _center,
            initialZoom: widget.start != null ? 17 : 12,
            onCameraMove: _onMoved,
            pins: [if (_me != null) MapPin(id: 'me', at: _me!, kind: MapPinKind.me, testKey: 'pin_picker_me')],
            onReady: () {
              if (widget.startAtMyLocation) {
                _goToMe();
              } else {
                _lookUp();
              }
            },
          ),
          // The pin stays in the middle; its tip marks the spot.
          IgnorePointer(
            child: Center(
              child: Padding(
                padding: const EdgeInsets.only(bottom: 44),
                child: AnimatedScale(
                  scale: _moving ? 1.15 : 1,
                  duration: const Duration(milliseconds: 150),
                  child: Stack(key: const Key('pin_picker_pin'), alignment: Alignment.topCenter, children: [
                    Icon(Icons.location_on, size: 52, color: colors.primary, shadows: const [Shadow(blurRadius: 4, color: Colors.black26)]),
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Container(
                        width: 18,
                        height: 18,
                        padding: const EdgeInsets.all(2),
                        decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle),
                        child: Image.asset('assets/brand/monogram.png', fit: BoxFit.contain, excludeFromSemantics: true),
                      ),
                    ),
                  ]),
                ),
              ),
            ),
          ),
          Positioned(
            right: VaayuSpacing.md,
            top: VaayuSpacing.md,
            child: FloatingActionButton.small(
              key: const Key('pin_picker_my_location'),
              heroTag: 'pin_picker_my_location',
              tooltip: 'Go to my location',
              onPressed: _goToMe,
              backgroundColor: colors.surface,
              foregroundColor: colors.primary,
              child: const Icon(Icons.my_location),
            ),
          ),
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            child: Material(
              color: colors.surface,
              elevation: 8,
              child: SafeArea(
                top: false,
                child: Padding(
                  padding: const EdgeInsets.all(VaayuSpacing.md),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text('Move the map to put the pin on the exact spot.',
                          style: TextStyle(fontSize: 12, color: colors.textSecondary)),
                      const SizedBox(height: VaayuSpacing.sm),
                      SizedBox(
                        height: 44,
                        child: _looking || _moving
                            ? Row(children: [
                                const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
                                const SizedBox(width: VaayuSpacing.sm),
                                Text('Finding the address…', style: TextStyle(color: colors.textSecondary)),
                              ])
                            : Text(
                                _error ?? place?.address ?? '',
                                key: const Key('pin_picker_address'),
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                    fontSize: 14,
                                    fontWeight: _error == null ? FontWeight.w600 : FontWeight.w400,
                                    color: _error == null ? colors.textPrimary : colors.danger),
                              ),
                      ),
                      const SizedBox(height: VaayuSpacing.sm),
                      FilledButton(
                        key: const Key('pin_picker_confirm'),
                        onPressed: canConfirm ? () => Navigator.of(context).pop(place) : null,
                        child: const Text('Confirm this location'),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
