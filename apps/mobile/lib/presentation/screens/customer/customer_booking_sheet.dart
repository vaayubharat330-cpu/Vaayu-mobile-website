import 'dart:async';
import 'dart:io' show Platform;
import 'dart:math';
import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_colors.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/customer/customer_models.dart';
import '../../common/widgets/vaayu_button.dart';
import '../../common/widgets/vaayu_card.dart';
import '../../state/customer_trip_controller.dart';
import '../../state/view_state.dart';
import 'vehicle_tier_selector.dart';
import 'address_search_sheet.dart';
import '../../common/widgets/vaayu_map.dart';
import '../../../domain/maps/geo.dart';
import '../../../domain/maps/live_eta.dart';
import '../../../domain/maps/map_service.dart';
import '../../../domain/customer/offers_service.dart';
import '../../../domain/customer/schedule_slots.dart';
import 'fare_breakdown_sheet.dart';
import 'offer_strip.dart';
import '../../../core/i18n/app_language.dart';

/// Parcel booking: pickup and drop are searched on the server, vehicles come from the server,
/// and the price is the server's estimate. Bookings carry an idempotency key.
class CustomerBookingSheet extends StatefulWidget {
  final CustomerTripController controller;

  const CustomerBookingSheet({
    super.key,
    required this.controller,
  });

  @override
  State<CustomerBookingSheet> createState() => _CustomerBookingSheetState();
}

class _CustomerBookingSheetState extends State<CustomerBookingSheet> {
  PlaceResult? _pickup;
  PlaceResult? _dropoff;
  List<VehicleOption> _vehicles = const [];
  String? _vehiclesError;
  bool _loadingVehicles = true;
  String? _selectedVehicleId;

  /// Weight band the customer picked (its upper limit in kg). Required before booking.
  double? _weightKg;
  /// Loaders to help carry the goods: 0, 1 or 2. The server prices them per vehicle.
  int _helpers = 0;
  final List<TripStopInput> _stops = [];
  static const List<(String, double)> _weightBands = [
    ('Up to 15 kg', 15),
    ('Up to 100 kg', 100),
    ('Up to 750 kg', 750),
    ('Up to 1.5 tonnes', 1500),
    ('Up to 5 tonnes', 5000),
  ];

  /// What is being sent: tells the driver how to handle it. Required before booking.
  String? _goodsType;
  static const List<String> _goodsTypes = [
    'Documents',
    'Food',
    'Electronics',
    'Clothes & textiles',
    'Household items',
    'Furniture & appliances',
    'Construction material',
    'Other',
  ];

  /// Vehicles that can't carry the picked weight, with the reason shown on their card.
  Map<String, String> get _weightBlocked {
    final w = _weightKg;
    if (w == null) return const {};
    return {
      for (final v in _vehicles)
        if (v.capacityKg > 0 && v.capacityKg < w)
          v.id: '${v.name} carries up to ${v.capacityKg.toStringAsFixed(0)} kg. Choose a bigger vehicle.',
    };
  }
  bool _isBooking = false;

  /// The booking is a short flow, one question per screen: route, people, parcel, vehicle, review.
  int _step = 0;
  static const List<String> _stepTitles = ['Where to?', 'Who is involved?', 'What are you sending?', 'Choose a vehicle', 'Review and book'];

  /// Optional description of the parcel; the server refuses one that names a banned item.
  final TextEditingController _goodsNotesController = TextEditingController();

  /// The customer confirmed the parcel has no prohibited items. Required before booking.
  bool _declaredNoProhibited = false;

  // Receiver. When someone else receives the parcel, the delivery code goes to their
  // phone and only they can give it to the driver; the sender keeps the pickup code.
  bool _iAmReceiver = true;
  final TextEditingController _receiverNameController = TextEditingController();
  final TextEditingController _receiverPhoneController = TextEditingController();
  String? _receiverPhoneError;

  // Sender. When someone other than the person booking hands the parcel over, the driver calls them at pickup;
  // the person booking still holds the pickup code.
  bool _iAmSender = true;
  final TextEditingController _senderNameController = TextEditingController();
  final TextEditingController _senderPhoneController = TextEditingController();
  String? _senderPhoneError;

  // Book for later: a date and a one-hour slot, at least 45 minutes ahead and up to 7 days.
  bool _later = false;
  String? _schedDate;
  String? _schedSlot;

  List<Offer> _offers = const [];

  // The map before and during booking: where the customer is and the free vehicles around the pickup.
  GeoPoint? _me;
  List<NearbyVehicle> _nearby = const [];
  bool _nearbyLoaded = false;
  Timer? _nearbyTimer;
  int _nearbyReq = 0;
  static final bool _inWidgetTest = Platform.environment.containsKey('FLUTTER_TEST');

  GeoPoint? get _nearbyCenter => _pickup != null ? (_pickup!.lat, _pickup!.lng) : _me;

  Future<void> _locateMe() async {
    try {
      final me = await MapService.myPosition();
      if (!mounted) return;
      setState(() => _me = me);
      _loadNearby();
    } catch (_) {
      // No location: the map simply starts on the city until an address is chosen.
    }
  }

  Future<void> _loadNearby() async {
    final c = _nearbyCenter;
    if (c == null) return;
    final id = ++_nearbyReq;
    final list = await widget.controller.nearbyVehicles(c.$1, c.$2, vehicleId: _selectedVehicleId);
    if (!mounted || id != _nearbyReq) return;
    setState(() {
      _nearby = list;
      _nearbyLoaded = true;
    });
  }

  String? get _nearbyLine {
    if (!_nearbyLoaded || _nearbyCenter == null) return null;
    final name = _selectedVehicleName ?? 'vehicle';
    // When none is free nearby we say nothing: booking still works and dispatch keeps looking.
    if (_nearby.isEmpty) return null;
    final nearest = _nearby.map((v) => v.etaMinutes ?? 99).reduce(min);
    return '${_nearby.length} $name nearby · nearest about $nearest min away';
  }

  @override
  void dispose() {
    _nearbyTimer?.cancel();
    _receiverNameController.dispose();
    _receiverPhoneController.dispose();
    _senderNameController.dispose();
    _senderPhoneController.dispose();
    _goodsNotesController.dispose();
    super.dispose();
  }

  @override
  void initState() {
    super.initState();
    // A fresh sheet starts with no addresses, so a price left from the last booking must not show.
    widget.controller.clearEstimate();
    _loadVehicles();
    unawaited(widget.controller.activeOffers().then((o) { if (mounted) setState(() => _offers = o); }).catchError((_) {}));
    if (!_inWidgetTest) {
      _locateMe();
      _nearbyTimer = Timer.periodic(const Duration(seconds: 15), (_) => _loadNearby());
    }
  }

  Future<void> _loadVehicles() async {
    setState(() {
      _loadingVehicles = true;
      _vehiclesError = null;
    });
    try {
      final vehicles = await widget.controller.loadVehicles();
      if (!mounted) return;
      setState(() {
        _vehicles = vehicles;
        _loadingVehicles = false;
        _selectedVehicleId ??= vehicles.isNotEmpty ? vehicles.first.id : null;
      });
      _fetchEstimate();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loadingVehicles = false;
        _vehiclesError = e.toString();
      });
    }
  }

  String? get _selectedVehicleName {
    for (final v in _vehicles) {
      if (v.id == _selectedVehicleId) return v.name;
    }
    return null;
  }

  bool get _readyToPrice => _pickup != null && _dropoff != null && _selectedVehicleId != null;

  void _fetchEstimate() {
    if (!_readyToPrice) return;
    widget.controller.requestEstimate(TripEstimateRequest(
      pickupLat: _pickup!.lat,
      pickupLng: _pickup!.lng,
      dropLat: _dropoff!.lat,
      dropLng: _dropoff!.lng,
      vehicleId: _selectedVehicleId!,
      helperCount: _helpers,
      stops: List.of(_stops),
    ));
  }

  /// Now or later. Later starts on the first bookable date and slot; the vehicle step lets the customer change them.
  void _setLater(bool later) => setState(() {
        _later = later;
        if (_later && _schedDate == null) {
          final dates = bookableDates();
          _schedDate = dates.isEmpty ? null : dates.first;
          final slots = _schedDate == null ? const <String>[] : bookableSlots(_schedDate!);
          _schedSlot = slots.isEmpty ? null : slots.first;
        }
      });

  /// The customer tapped Outstation: they mean to send it out of the city, so ask for that drop.
  /// Whether a trip counts as outstation (leaves Hyderabad, over 75 km) is still decided by the server.
  bool _outstationIntent = false;

  bool _hasVehicle(String id) => _vehicles.any((v) => v.id == id);

  void _onVehicleSelected(String vehicleId) {
    setState(() {
      _selectedVehicleId = vehicleId;
    });
    _fetchEstimate();
    _loadNearby();
  }

  Future<void> _pickAddress({required bool pickup}) async {
    final near = pickup ? _dropoff : _pickup;
    final current = pickup ? _pickup : _dropoff;
    final start = current ?? near;
    final place = await AddressSearchSheet.show(
      context,
      title: pickup ? 'Pickup address' : 'Drop address',
      search: (q) => widget.controller.searchPlaces(q, nearLat: near?.lat, nearLng: near?.lng),
      addressAt: widget.controller.addressAt,
      mapStart: start == null ? null : (start.lat, start.lng),
      places: PlacesSource(
        saved: widget.controller.savedPlaces,
        recent: widget.controller.recentPlaces,
        save: (label, p) => widget.controller.savePlace(label, p.address, p.at.$1, p.at.$2),
        delete: widget.controller.deletePlace,
      ),
    );
    if (place == null || !mounted) return;
    setState(() {
      if (pickup) {
        _pickup = place;
      } else {
        _dropoff = place;
      }
      _route = null;
    });
    _fetchEstimate();
    _loadRoute();
    if (pickup) _loadNearby();
  }

  /// Adds an extra stop with the same search-and-pin picker as the pickup and the drop.
  Future<void> _addStop() async {
    if (_stops.length >= TripStopInput.max) return;
    final start = _stops.isNotEmpty ? (_stops.last.lat, _stops.last.lng) : (_pickup == null ? null : (_pickup!.lat, _pickup!.lng));
    final place = await AddressSearchSheet.show(
      context,
      title: 'Extra stop ${_stops.length + 1}',
      search: (q) => widget.controller.searchPlaces(q, nearLat: _pickup?.lat, nearLng: _pickup?.lng),
      addressAt: widget.controller.addressAt,
      mapStart: start,
      places: PlacesSource(
        saved: widget.controller.savedPlaces,
        recent: widget.controller.recentPlaces,
        save: (label, p) => widget.controller.savePlace(label, p.address, p.at.$1, p.at.$2),
        delete: widget.controller.deletePlace,
      ),
    );
    if (place == null || !mounted) return;
    setState(() { _stops.add(TripStopInput(isPickup: false, address: place.address, lat: place.lat, lng: place.lng)); _route = null; });
    _fetchEstimate();
    _loadRoute();
  }

  /// Road route between the chosen addresses, drawn on the preview map.
  RouteLine? _route;
  int _routeReq = 0;
  Future<void> _loadRoute() async {
    final p = _pickup, d = _dropoff;
    if (p == null || d == null) return;
    final id = ++_routeReq;
    final route = await widget.controller.routeBetween(p.lat, p.lng, d.lat, d.lng, vehicleId: _selectedVehicleId, via: [for (final s in _stops) (s.lat, s.lng)]);
    if (!mounted || id != _routeReq) return;
    setState(() => _route = route);
  }

  Future<void> _handleBookRide() async {
    if (!_readyToPrice) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(tr('Choose the pickup address, the drop address and a vehicle first.'))),
      );
      return;
    }
    String? receiverPhone;
    String? receiverName;
    if (!_iAmReceiver) {
      receiverPhone = normalizeIndianMobile(_receiverPhoneController.text);
      if (receiverPhone == null) {
        setState(() {
          _receiverPhoneError = 'Enter the receiver\'s 10-digit mobile number';
        });
        return;
      }
      final name = _receiverNameController.text.trim();
      receiverName = name.isEmpty ? null : name;
    }

    String? senderPhone;
    String? senderName;
    if (!_iAmSender) {
      senderPhone = normalizeIndianMobile(_senderPhoneController.text);
      if (senderPhone == null) {
        setState(() => _senderPhoneError = 'Enter the sender\'s 10-digit mobile number');
        return;
      }
      final n = _senderNameController.text.trim();
      senderName = n.isEmpty ? null : n;
    }
    if (_later && (_schedDate == null || _schedSlot == null || !isSlotBookable(_schedDate!, _schedSlot!))) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('Choose a date and time slot at least 45 minutes from now, or book now.'))));
      return;
    }

    setState(() {
      _isBooking = true;
      _receiverPhoneError = null;
      _senderPhoneError = null;
    });

    // Generate client-side UUID intent for server-enforced idempotency
    final random = Random();
    final randomHex = List.generate(16, (_) => random.nextInt(16).toRadixString(16)).join();
    final idempotencyKey = 'idem_${DateTime.now().millisecondsSinceEpoch}_$randomHex';

    final request = CreateBookingRequest(
      idempotencyKey: idempotencyKey,
      pickupLat: _pickup!.lat,
      pickupLng: _pickup!.lng,
      pickupAddress: _pickup!.address,
      dropLat: _dropoff!.lat,
      dropLng: _dropoff!.lng,
      dropAddress: _dropoff!.address,
      vehicleId: _selectedVehicleId!,
      helperCount: _helpers,
      stops: List.of(_stops),
      goodsWeightKg: _weightKg,
      goodsCategory: _goodsType,
      goodsNotes: _goodsNotesController.text,
      prohibitedItemsDeclared: _declaredNoProhibited,
      receiverName: receiverName,
      receiverPhone: receiverPhone,
      senderName: senderName,
      senderPhone: senderPhone,
      scheduledDate: _later ? _schedDate : null,
      scheduledTimeSlot: _later ? _schedSlot : null,
    );

    final success = await widget.controller.bookTrip(request);
    if (mounted) {
      setState(() {
        _isBooking = false;
      });
      if (!success) {
        final errorMsg = widget.controller.activeTripState.errorMessage ?? 'Booking failed';
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(errorMsg),
            backgroundColor: Colors.red.shade800,
          ),
        );
      }
    }
  }

  /// Goods Vaayu does not carry. Same list as the server's (services/goodsPolicy.js),
  /// which is what actually enforces it.
  static const List<String> prohibitedItems = [
    'Explosives, fireworks and crackers',
    'Gas cylinders, petrol, diesel, kerosene and other flammables',
    'Weapons and ammunition',
    'Drugs, narcotics and medicines without a prescription',
    'Alcohol and tobacco in bulk',
    'Cash, gold, jewellery and other valuables',
    'Live animals and birds',
    'Acids, poisons and other hazardous chemicals',
    'Stolen, counterfeit or illegal goods',
  ];

  void _showProhibitedList(BuildContext context) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => SafeArea(
        child: SingleChildScrollView(
          key: const ValueKey('prohibited_list_sheet'),
          padding: const EdgeInsets.all(VaayuSpacing.lg),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(tr('Vaayu can\'t carry'), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
              const SizedBox(height: VaayuSpacing.sm),
              for (final item in prohibitedItems)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 3),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Icon(Icons.block, size: 16, color: Colors.redAccent),
                      const SizedBox(width: 8),
                      Expanded(child: Text(item, style: const TextStyle(fontSize: 13))),
                    ],
                  ),
                ),
              const SizedBox(height: VaayuSpacing.sm),
              Text(tr('A driver can refuse a parcel that holds any of these. The order is then cancelled and a cancellation fee applies.'),
                  style: const TextStyle(fontSize: 12)),
            ],
          ),
        ),
      ),
    );
  }

  /// Why the current step cannot continue yet, or null when it can.
  String? _stepHint(String? blockedReason) {
    switch (_step) {
      case 0:
        return (_pickup == null || _dropoff == null) ? 'Choose the pickup and drop addresses to continue.' : null;
      case 1:
        if (!_iAmSender && normalizeIndianMobile(_senderPhoneController.text) == null) return tr('Enter the sender\'s 10-digit mobile number.');
        if (!_iAmReceiver && normalizeIndianMobile(_receiverPhoneController.text) == null) return tr('Enter the receiver\'s 10-digit mobile number.');
        return null;
      case 2:
        return (_weightKg == null || _goodsType == null || !_declaredNoProhibited) ? '' : null;
      case 3:
        if (_selectedVehicleId == null || blockedReason != null) return '';
        if (_later && (_schedDate == null || _schedSlot == null || !isSlotBookable(_schedDate!, _schedSlot!))) {
          return tr('Choose a date and time slot at least 45 minutes from now, or book now.');
        }
        return null;
      default:
        return (_weightKg != null && _goodsType != null && _declaredNoProhibited && blockedReason == null) ? null : '';
    }
  }

  /// The last screen: everything that will be booked, with a way back to change each part.
  Widget _reviewCard(VaayuColors colors, FareEstimateResult? estimate) {
    Widget row(String label, String value, int step) => InkWell(
          onTap: () => setState(() => _step = step),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              SizedBox(width: 84, child: Text(label, style: TextStyle(color: colors.textSecondary, fontSize: 13))),
              Expanded(child: Text(value, style: TextStyle(color: colors.textPrimary, fontSize: 14, fontWeight: FontWeight.w600))),
              Icon(Icons.edit_outlined, size: 16, color: colors.textSecondary),
            ]),
          ),
        );
    final stops = _stops.isEmpty ? '' : '\n${_stops.length} extra stop${_stops.length == 1 ? '' : 's'}';
    return VaayuCard(
      key: const ValueKey('booking_review_card'),
      child: Column(children: [
        row('Pickup', _pickup?.address ?? '', 0),
        row('Drop', '${_dropoff?.address ?? ''}$stops', 0),
        row('Sender', _iAmSender ? 'You' : '${_senderNameController.text.trim().isEmpty ? 'Sender' : _senderNameController.text.trim()} · ${_senderPhoneController.text.trim()}', 1),
        row('Receiver', _iAmReceiver ? 'You' : '${_receiverNameController.text.trim().isEmpty ? 'Receiver' : _receiverNameController.text.trim()} · ${_receiverPhoneController.text.trim()}', 1),
        row('Parcel', '${_goodsType ?? ''}${_weightKg == null ? '' : ' · up to ${_weightKg! >= 1000 ? '${(_weightKg! / 1000).toStringAsFixed(1)} t' : '${_weightKg!.toStringAsFixed(0)} kg'}'}', 2),
        row('Vehicle', '${_selectedVehicleName ?? ''}${_helpers == 0 ? '' : ' · $_helpers helper${_helpers == 1 ? '' : 's'}'}', 3),
        row('When', _later && _schedDate != null ? '$_schedDate · $_schedSlot' : 'Now', 3),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);

    return StreamBuilder<ViewState<FareEstimateResult>>(
      stream: widget.controller.estimateStream,
      initialData: widget.controller.estimateState,
      builder: (context, snapshot) {
        final estimateState = snapshot.data ?? widget.controller.estimateState;
        final estimate = estimateState.data;
        // The chosen vehicle cannot do this route (for example a bike for an 80 km trip).
        final Map<String, String> blocked = {
          if (_readyToPrice) ...?estimate?.unavailable,
          ..._weightBlocked,
        };
        final String? selectedBlockedReason = _selectedVehicleId == null ? null : blocked[_selectedVehicleId];
        final isLoadingEstimate = estimateState.isLoading;
        // The default (or last) vehicle can't do this trip: move to the first one that can,
        // so the price shown is always for a vehicle the customer can actually book.
        if (selectedBlockedReason != null && (!isLoadingEstimate || _weightBlocked.containsKey(_selectedVehicleId))) {
          final firstOk = _vehicles.where((v) => !blocked.containsKey(v.id)).map((v) => v.id).firstOrNull;
          if (firstOk != null && firstOk != _selectedVehicleId) {
            WidgetsBinding.instance.addPostFrameCallback((_) {
              if (mounted && _selectedVehicleId != firstOk) _onVehicleSelected(firstOk);
            });
          }
        }

        return Column(
          children: [
            Expanded(
              child: SingleChildScrollView(
              key: ValueKey('booking_scroll_$_step'),
          padding: const EdgeInsets.fromLTRB(VaayuSpacing.md, VaayuSpacing.md, VaayuSpacing.md, VaayuSpacing.sm),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              _StepHeader(step: _step, titles: _stepTitles),
              const SizedBox(height: VaayuSpacing.md),
              if (_step == 0 && _offers.isNotEmpty) ...[
                OfferStrip(offers: _offers, onOpened: widget.controller.offerOpened),
                const SizedBox(height: VaayuSpacing.md),
              ],
              // 1. Pickup & Destination Spatial Route Card
              if (_step == 0) VaayuCard(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Column(
                      children: [
                        const SizedBox(height: 2),
                        Icon(Icons.trip_origin, color: colors.primary, size: 18),
                        Container(
                          width: 2,
                          height: 34,
                          color: colors.border,
                        ),
                        Icon(Icons.location_on, color: colors.primary, size: 18),
                      ],
                    ),
                    const SizedBox(width: VaayuSpacing.md),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          _AddressRow(
                            key: const ValueKey('pickup_address_row'),
                            label: tr('Pickup'),
                            value: _pickup?.address,
                            placeholder: 'Where should the driver collect the parcel?',
                            onTap: () => _pickAddress(pickup: true),
                          ),
                          Divider(key: const ValueKey('pickup_drop_divider'), height: VaayuSpacing.sm * 1.5, thickness: 1, color: colors.divider),
                          _AddressRow(
                            key: const ValueKey('drop_address_row'),
                            label: tr('Drop'),
                            value: _dropoff?.address,
                            placeholder: 'Where should it be delivered?',
                            onTap: () => _pickAddress(pickup: false),
                          ),
                          ],
                      ),
                    ),
                  ],
                ),
              ),

              if (_step == 0 && _pickup != null && _dropoff != null) ...[
                const SizedBox(height: VaayuSpacing.sm),
                for (var i = 0; i < _stops.length; i++)
                  Padding(
                    key: ValueKey('stop_row_$i'),
                    padding: const EdgeInsets.only(bottom: VaayuSpacing.sm),
                    child: VaayuCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(
                            children: [
                              Icon(Icons.alt_route, color: colors.textSecondary, size: 20),
                              const SizedBox(width: VaayuSpacing.sm),
                              Expanded(child: Text(_stops[i].address, key: ValueKey('stop_address_$i'), maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w600, color: colors.textPrimary))),
                              IconButton(
                                key: ValueKey('stop_remove_$i'),
                                tooltip: tr('Remove stop'),
                                icon: const Icon(Icons.close),
                                onPressed: () { setState(() { _stops.removeAt(i); _route = null; }); _fetchEstimate(); _loadRoute(); },
                              ),
                            ],
                          ),
                          const SizedBox(height: VaayuSpacing.xs),
                          SegmentedButton<bool>(
                            key: ValueKey('stop_type_$i'),
                            showSelectedIcon: false,
                            segments: [
                              ButtonSegment(value: true, label: Text(tr('Pickup here'))),
                              ButtonSegment(value: false, label: Text(tr('Drop here'))),
                            ],
                            selected: {_stops[i].isPickup},
                            onSelectionChanged: (v) { setState(() => _stops[i] = _stops[i].copyWith(isPickup: v.first)); _fetchEstimate(); },
                          ),
                          const SizedBox(height: VaayuSpacing.sm),
                          TextFormField(
                            key: ValueKey('stop_phone_$i'),
                            initialValue: _stops[i].contactPhone,
                            keyboardType: TextInputType.phone,
                            maxLength: 10,
                            decoration: InputDecoration(isDense: true, counterText: '', labelText: tr('Mobile of the person there (optional)'), helperText: tr('They get the 4-digit code. Leave blank to hold it yourself.')),
                            onChanged: (v) => _stops[i] = v.trim().isEmpty ? _stops[i].copyWith(clearPhone: true) : _stops[i].copyWith(contactPhone: v.trim()),
                          ),
                        ],
                      ),
                    ),
                  ),
                if (_stops.length < TripStopInput.max)
                  Align(
                    alignment: Alignment.centerLeft,
                    child: TextButton.icon(
                      key: const Key('booking_add_stop'),
                      onPressed: _addStop,
                      icon: const Icon(Icons.add_location_alt_outlined),
                      label: Text(tr('Add a stop (pickup or drop)')),
                    ),
                  ),
                if (_stops.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(bottom: VaayuSpacing.xs),
                    child: Text(tr('Stops cost nothing. The price follows the whole route.'), style: TextStyle(fontSize: 12, color: colors.textSecondary)),
                  ),
              ],

              if (_step == 0 && (_pickup != null || _dropoff != null || _me != null || _nearby.isNotEmpty)) ...[
                const SizedBox(height: VaayuSpacing.md),
                VaayuTripMap(
                  key: const ValueKey('booking_route_map'),
                  pickup: _pickup == null ? null : (_pickup!.lat, _pickup!.lng),
                  drop: _dropoff == null ? null : (_dropoff!.lat, _dropoff!.lng),
                  stops: [for (final s in _stops) ((s.lat, s.lng), s.isPickup)],
                  route: _route?.points ?? const [],
                  nearby: _nearby,
                  me: _pickup == null ? _me : null,
                  height: 200,
                ),
                if (_route != null) ...[
                  const SizedBox(height: VaayuSpacing.xs),
                  Text(
                    '${_route!.distanceKm.toStringAsFixed(1)} km by road · about ${_route!.etaMin.round()} min'
                    '${_route!.trafficAware ? ' in current traffic' : ''}'
                    '${_route!.estimated ? ' (estimate)' : ''}',
                    key: const ValueKey('booking_route_summary'),
                    style: TextStyle(fontSize: 12, color: colors.textSecondary),
                  ),
                ],
                if (_nearbyLine != null) ...[
                  const SizedBox(height: 2),
                  Text(_nearbyLine!, key: const ValueKey('nearby_summary'), style: TextStyle(fontSize: 12, color: colors.textSecondary)),
                ],
              ],

              // Shortcuts: book for later, send out of the city, or go straight for a bike or an auto.
              if (_step == 0) ...[
                const SizedBox(height: VaayuSpacing.md),
                Row(
                  key: const ValueKey('booking_quick_options'),
                  children: [
                    _QuickOption(
                      key: const ValueKey('quick_book_later'),
                      icon: Icons.schedule,
                      label: tr('Book later'),
                      selected: _later,
                      onTap: () => _setLater(!_later),
                    ),
                    _QuickOption(
                      key: const ValueKey('quick_outstation'),
                      icon: Icons.route_outlined,
                      label: tr('Outstation'),
                      selected: _outstationIntent,
                      onTap: () {
                        setState(() => _outstationIntent = !_outstationIntent);
                        if (_outstationIntent) _pickAddress(pickup: false);
                      },
                    ),
                    if (_hasVehicle('v_2w'))
                      _QuickOption(
                        key: const ValueKey('quick_bike'),
                        icon: Icons.two_wheeler,
                        label: tr('Bike'),
                        selected: _selectedVehicleId == 'v_2w',
                        onTap: () => _onVehicleSelected('v_2w'),
                      ),
                    if (_hasVehicle('v_3w'))
                      _QuickOption(
                        key: const ValueKey('quick_auto'),
                        icon: Icons.electric_rickshaw,
                        label: tr('Auto'),
                        selected: _selectedVehicleId == 'v_3w',
                        onTap: () => _onVehicleSelected('v_3w'),
                      ),
                  ],
                ),
                if (_later) ...[
                  const SizedBox(height: VaayuSpacing.xs),
                  Text(tr('Pick the date and time on the vehicle step.'), key: const ValueKey('quick_later_note'), style: TextStyle(fontSize: 12, color: colors.textSecondary)),
                ],
                if (_outstationIntent) ...[
                  const SizedBox(height: VaayuSpacing.xs),
                  Text(tr('Choose a drop outside Hyderabad. Trips over 75 km include an outstation charge.'), key: const ValueKey('quick_outstation_note'), style: TextStyle(fontSize: 12, color: colors.textSecondary)),
                ],
              ],
              const SizedBox(height: VaayuSpacing.md),

              // 3. Parcel weight: decides which vehicles can take it.
              if (_step == 2) ...[
              Text(tr('How heavy is it?'), style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: colors.textPrimary)),
              const SizedBox(height: VaayuSpacing.sm),
              Wrap(
                spacing: VaayuSpacing.sm,
                runSpacing: VaayuSpacing.sm,
                children: [
                  for (final (label, kg) in _weightBands)
                    ChoiceChip(
                      key: ValueKey('weight_${kg.toStringAsFixed(0)}'),
                      label: Text(label),
                      selected: _weightKg == kg,
                      onSelected: (_) => setState(() => _weightKg = kg),
                    ),
                ],
              ),
              const SizedBox(height: VaayuSpacing.md),
              ],

              // 3. Vehicle Tier Selection
              if (_step == 3 && _loadingVehicles)
                const Padding(
                  padding: EdgeInsets.all(VaayuSpacing.md),
                  child: Center(child: CircularProgressIndicator()),
                )
              else if (_vehiclesError != null)
                VaayuCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(_vehiclesError!, style: TextStyle(color: colors.danger)),
                      TextButton(onPressed: _loadVehicles, child: Text(tr('Try again'))),
                    ],
                  ),
                )
              else if (_step == 3)
              VehicleTierSelector(
                vehicles: _vehicles,
                selectedVehicleId: _selectedVehicleId,
                onTierSelected: _onVehicleSelected,
                unavailable: blocked,
                // Prices only for the addresses on screen: no pickup or drop means no price.
                estimatedFares: !_readyToPrice
                    ? null
                    : estimate?.tierFares ??
                        (estimate?.estimatedFare != null && _selectedVehicleId != null
                            ? {_selectedVehicleId!: estimate!.estimatedFare!}
                            : null),
              ),

              const SizedBox(height: VaayuSpacing.md),

              if (_step == 3 && _readyToPrice) ...[
                Row(
                  key: const Key('booking_helpers_row'),
                  children: [
                    Icon(Icons.people_outline, color: colors.textSecondary, size: 20),
                    const SizedBox(width: VaayuSpacing.sm),
                    Expanded(child: Text(_helpers == 0 ? 'Need loading help?' : '$_helpers helper${_helpers == 1 ? '' : 's'} to load and unload', style: TextStyle(color: colors.textPrimary))),
                    IconButton(
                      key: const Key('booking_helpers_minus'),
                      tooltip: tr('Fewer helpers'),
                      onPressed: _helpers == 0 ? null : () { setState(() => _helpers--); _fetchEstimate(); },
                      icon: const Icon(Icons.remove_circle_outline),
                    ),
                    Text('$_helpers', key: const Key('booking_helpers_count'), style: TextStyle(color: colors.textPrimary, fontWeight: FontWeight.w700)),
                    IconButton(
                      key: const Key('booking_helpers_plus'),
                      tooltip: tr('More helpers'),
                      onPressed: _helpers >= 2 ? null : () { setState(() => _helpers++); _fetchEstimate(); },
                      icon: const Icon(Icons.add_circle_outline),
                    ),
                  ],
                ),
                const SizedBox(height: VaayuSpacing.sm),
              ],

              // 4. Server Estimate Summary Card
              if (_step >= 3) if (_readyToPrice && estimate != null && estimate.success && selectedBlockedReason == null)
                VaayuCard(
                  backgroundColor: colors.surface,
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Text(
                                  '₹${estimate.estimatedFare?.toStringAsFixed(0) ?? "--"}',
                                  style: TextStyle(
                                    fontSize: 22,
                                    fontWeight: FontWeight.w900,
                                    color: colors.primary,
                                  ),
                                ),
                                const SizedBox(width: VaayuSpacing.sm),
                                Text(
                                  tr('Price'),
                                  style: TextStyle(fontSize: 12, color: colors.textSecondary),
                                ),
                              ],
                            ),
                            // Names the vehicle the price is for, so it can't be mistaken for another row.
                            if (_selectedVehicleName != null)
                              Text(
                                'for $_selectedVehicleName',
                                key: const Key('booking_price_vehicle'),
                                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: colors.textPrimary),
                                overflow: TextOverflow.ellipsis,
                              ),
                            const SizedBox(height: 2),
                            Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    '${estimate.distanceKm?.toStringAsFixed(1) ?? "--"} km • ~${estimate.durationMins?.toStringAsFixed(0) ?? "--"} mins',
                                    style: TextStyle(fontSize: 12, color: colors.textSecondary),
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                      ConstrainedBox(
                        constraints: const BoxConstraints(minHeight: 48.0, minWidth: 48.0),
                        child: Center(
                          widthFactor: 1.0,
                          heightFactor: 1.0,
                          child: InkWell(
                            onTap: () => FareBreakdownSheet.show(context, estimate),
                            borderRadius: VaayuRadius.pillBorder,
                            child: Padding(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(
                                    tr('Breakdown'),
                                    style: TextStyle(
                                      fontSize: 13,
                                      fontWeight: FontWeight.w600,
                                      color: colors.secondary,
                                    ),
                                  ),
                                  Icon(Icons.chevron_right, size: 18, color: colors.secondary),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                )
              else if (_readyToPrice && isLoadingEstimate)
                Container(
                  height: 60,
                  alignment: Alignment.center,
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2, color: colors.primary),
                      ),
                      const SizedBox(width: VaayuSpacing.sm),
                      Text(
                        tr('Getting the price...'),
                        style: TextStyle(fontSize: 13, color: colors.textSecondary),
                      ),
                    ],
                  ),
                )
              else if (_readyToPrice && estimateState.errorMessage != null)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: VaayuSpacing.sm),
                  child: Text(estimateState.errorMessage!, style: TextStyle(color: colors.danger)),
                )
              else if (!_readyToPrice)
                Text(
                  tr('Choose the pickup and drop addresses to see the price.'),
                  style: TextStyle(fontSize: 13, color: colors.textSecondary),
                ),

              if (_step == 4) ...[
                const SizedBox(height: VaayuSpacing.md),
                _reviewCard(colors, estimate),
              ],
              const SizedBox(height: VaayuSpacing.lg),

              // 4b. What is in the parcel.
              if (_step == 2) ...[
              Text(tr('What are you sending?'), style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: colors.textPrimary)),
              const SizedBox(height: VaayuSpacing.sm),
              Wrap(
                spacing: VaayuSpacing.sm,
                runSpacing: VaayuSpacing.sm,
                children: [
                  for (final g in _goodsTypes)
                    ChoiceChip(
                      key: ValueKey('goods_$g'),
                      label: Text(g),
                      selected: _goodsType == g,
                      onSelected: (_) => setState(() => _goodsType = g),
                    ),
                ],
              ),
              const SizedBox(height: VaayuSpacing.sm),
              TextField(
                key: const ValueKey('goods_notes_field'),
                controller: _goodsNotesController,
                maxLength: 120,
                decoration: InputDecoration(
                  labelText: tr('Describe the items (optional)'),
                  hintText: tr('For example: 1 TV, 2 boxes of books'),
                  counterText: '',
                ),
              ),
              const SizedBox(height: VaayuSpacing.sm),
              VaayuCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    CheckboxListTile(
                      key: const ValueKey('prohibited_declaration'),
                      contentPadding: EdgeInsets.zero,
                      controlAffinity: ListTileControlAffinity.leading,
                      value: _declaredNoProhibited,
                      onChanged: (v) => setState(() => _declaredNoProhibited = v ?? false),
                      title: Text(
                        tr('This parcel has no prohibited items'),
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: colors.textPrimary),
                      ),
                      subtitle: Text(
                        tr('I confirm the details I gave are true.'),
                        style: TextStyle(fontSize: 11, color: colors.textSecondary),
                      ),
                    ),
                    Align(
                      alignment: Alignment.centerLeft,
                      child: TextButton(
                        key: const ValueKey('prohibited_list_button'),
                        onPressed: () => _showProhibitedList(context),
                        child: Text(tr('See what Vaayu can\'t carry')),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: VaayuSpacing.lg),
              ],

              // 5. Receiver
              if (_step == 1) ...[
              VaayuCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      tr('Who receives this parcel?'),
                      style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: colors.textPrimary),
                    ),
                    SwitchListTile.adaptive(
                      key: const ValueKey('receiver_is_me_switch'),
                      contentPadding: EdgeInsets.zero,
                      value: _iAmReceiver,
                      onChanged: (v) => setState(() {
                        _iAmReceiver = v;
                        _receiverPhoneError = null;
                      }),
                      title: Text(tr('I will receive it myself'), style: TextStyle(fontSize: 13, color: colors.textPrimary)),
                      subtitle: Text(
                        _iAmReceiver
                            ? 'You get both codes: pickup and delivery.'
                            : 'You get the pickup code. The receiver gets the delivery code by SMS.',
                        style: TextStyle(fontSize: 11, color: colors.textSecondary),
                      ),
                    ),
                    if (!_iAmReceiver) ...[
                      TextField(
                        key: const ValueKey('receiver_name_field'),
                        controller: _receiverNameController,
                        maxLength: 80,
                        textCapitalization: TextCapitalization.words,
                        decoration: InputDecoration(labelText: tr('Receiver name'), counterText: ''),
                      ),
                      const SizedBox(height: VaayuSpacing.sm),
                      TextField(
                        key: const ValueKey('receiver_phone_field'),
                        controller: _receiverPhoneController,
                        keyboardType: TextInputType.phone,
                        maxLength: 14,
                        decoration: InputDecoration(
                          labelText: tr('Receiver mobile number'),
                          prefixText: '+91 ',
                          counterText: '',
                          errorText: _receiverPhoneError,
                        ),
                        onChanged: (_) {
                          if (_receiverPhoneError != null) setState(() => _receiverPhoneError = null);
                        },
                      ),
                    ],
                  ],
                ),
              ),

              const SizedBox(height: VaayuSpacing.lg),

              // 5a. Sender: who hands the parcel to the driver
              VaayuCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(tr('Who hands over the parcel?'), style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: colors.textPrimary)),
                    SwitchListTile.adaptive(
                      key: const ValueKey('sender_is_me_switch'),
                      contentPadding: EdgeInsets.zero,
                      value: _iAmSender,
                      onChanged: (v) => setState(() {
                        _iAmSender = v;
                        _senderPhoneError = null;
                      }),
                      title: Text(tr('I will hand it over myself'), style: TextStyle(fontSize: 13, color: colors.textPrimary)),
                      subtitle: Text(
                        _iAmSender ? 'The driver calls you at pickup.' : 'The driver calls the sender at pickup. You still get the pickup code to give them.',
                        style: TextStyle(fontSize: 11, color: colors.textSecondary),
                      ),
                    ),
                    if (!_iAmSender) ...[
                      TextField(
                        key: const ValueKey('sender_name_field'),
                        controller: _senderNameController,
                        maxLength: 80,
                        textCapitalization: TextCapitalization.words,
                        decoration: InputDecoration(labelText: tr('Sender name'), counterText: ''),
                      ),
                      const SizedBox(height: VaayuSpacing.sm),
                      TextField(
                        key: const ValueKey('sender_phone_field'),
                        controller: _senderPhoneController,
                        keyboardType: TextInputType.phone,
                        maxLength: 14,
                        decoration: InputDecoration(labelText: tr('Sender mobile number'), prefixText: '+91 ', counterText: '', errorText: _senderPhoneError),
                        onChanged: (_) {
                          if (_senderPhoneError != null) setState(() => _senderPhoneError = null);
                        },
                      ),
                    ],
                  ],
                ),
              ),

              ],

              // 5b. When: now or a later slot
              if (_step == 3) VaayuCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(tr('When should the driver come?'), style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: colors.textPrimary)),
                    const SizedBox(height: VaayuSpacing.sm),
                    SegmentedButton<bool>(
                      key: const ValueKey('when_toggle'),
                      showSelectedIcon: false,
                      segments: [
                        ButtonSegment(value: false, label: Text(tr('Now'))),
                        ButtonSegment(value: true, label: Text(tr('Later'))),
                      ],
                      selected: {_later},
                      onSelectionChanged: (v) => _setLater(v.first),
                    ),
                    if (_later) ...[
                      const SizedBox(height: VaayuSpacing.sm),
                      if (_schedDate == null)
                        Text(tr('No time slots are open right now. Book now instead.'), key: const ValueKey('when_none'), style: TextStyle(color: colors.warning, fontSize: 12))
                      else ...[
                        DropdownButtonFormField<String>(
                          key: const ValueKey('when_date'),
                          initialValue: _schedDate,
                          decoration: InputDecoration(labelText: tr('Date')),
                          items: [for (final d in bookableDates()) DropdownMenuItem(value: d, child: Text(d))],
                          onChanged: (d) => setState(() {
                            _schedDate = d;
                            final slots = d == null ? const <String>[] : bookableSlots(d);
                            _schedSlot = slots.isEmpty ? null : slots.first;
                          }),
                        ),
                        const SizedBox(height: VaayuSpacing.sm),
                        DropdownButtonFormField<String>(
                          key: ValueKey('when_slot_$_schedDate'),
                          initialValue: _schedSlot,
                          decoration: InputDecoration(labelText: tr('Time slot')),
                          items: [for (final t in bookableSlots(_schedDate!)) DropdownMenuItem(value: t, child: Text(t))],
                          onChanged: (t) => setState(() => _schedSlot = t),
                        ),
                        const SizedBox(height: 4),
                        Text(tr('A driver is sent shortly before your slot. You can cancel before pickup.'), style: TextStyle(fontSize: 11, color: colors.textSecondary)),
                      ],
                    ],
                  ],
                ),
              ),

              const SizedBox(height: VaayuSpacing.lg),

            ],
          ),
              ),
            ),
            // The notices and buttons stay pinned under the scrolling step.
            Padding(
              padding: const EdgeInsets.fromLTRB(VaayuSpacing.md, 0, VaayuSpacing.md, VaayuSpacing.md),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
              // 6. Notices and the step buttons
              if (_step == 4 && _readyToPrice && estimate != null && estimate.isOutstation) ...[
                Text(tr('Outstation trip: it leaves Hyderabad and is over 75 km, so an outstation charge is included.'),
                    key: const Key('booking_outstation_note'), style: TextStyle(color: colors.warning, fontSize: 13)),
                const SizedBox(height: VaayuSpacing.sm),
              ],
              if (_step >= 3 && _readyToPrice && estimate != null && estimate.previousCancellationFee > 0) ...[
                Text('An unpaid cancellation fee of ₹${estimate.previousCancellationFee.toStringAsFixed(0)} from an earlier order will be added to this booking.',
                    key: const Key('booking_previous_fee_note'), style: TextStyle(color: colors.warning, fontSize: 13)),
                const SizedBox(height: VaayuSpacing.sm),
              ],
              if (_step == 2 && _weightKg == null) ...[
                Text(tr('Choose how heavy the parcel is to book.'), key: const Key('booking_weight_needed'), style: TextStyle(color: colors.textSecondary, fontSize: 13)),
                const SizedBox(height: VaayuSpacing.sm),
              ],
              if (_step == 2 && _goodsType == null) ...[
                Text(tr('Choose what you are sending to book.'), key: const Key('booking_goods_needed'), style: TextStyle(color: colors.textSecondary, fontSize: 13)),
                const SizedBox(height: VaayuSpacing.sm),
              ],
              if (_step == 2 && !_declaredNoProhibited) ...[
                Text(tr('Confirm the parcel has no prohibited items to book.'), key: const Key('booking_declaration_needed'), style: TextStyle(color: colors.textSecondary, fontSize: 13)),
                const SizedBox(height: VaayuSpacing.sm),
              ],
              if (_step >= 3 && selectedBlockedReason != null) ...[
                Text(selectedBlockedReason, key: const Key('booking_vehicle_blocked'), style: TextStyle(color: colors.danger, fontSize: 13)),
                const SizedBox(height: VaayuSpacing.sm),
              ],
              if (_stepHint(selectedBlockedReason) case final hint? when hint.isNotEmpty) ...[
                Text(hint, key: const Key('booking_step_hint'), style: TextStyle(color: colors.textSecondary, fontSize: 13)),
                const SizedBox(height: VaayuSpacing.sm),
              ],
              Row(
                children: [
                  if (_step > 0) ...[
                    Expanded(
                      child: VaayuButton(
                        key: const Key('booking_back'),
                        label: tr('Back'),
                        variant: VaayuButtonVariant.outlined,
                        onPressed: _isBooking ? null : () => setState(() => _step--),
                      ),
                    ),
                    const SizedBox(width: VaayuSpacing.sm),
                  ],
                  Expanded(
                    flex: 2,
                    child: VaayuButton(
                      key: Key(_step == 4 ? 'booking_book' : 'booking_next'),
                      label: _step == 4 ? 'Book delivery' : 'Continue',
                      leadingIcon: _step == 4 ? Icons.local_shipping_outlined : null,
                      isLoading: _isBooking,
                      onPressed: _stepHint(selectedBlockedReason) == null ? (_step == 4 ? _handleBookRide : () => setState(() => _step++)) : null,
                    ),
                  ),
                ],
              ),
                ],
              ),
            ),
          ],
        );
      },
    );
  }
}

class _AddressRow extends StatelessWidget {
  final String label;
  final String? value;
  final String placeholder;
  final VoidCallback onTap;

  const _AddressRow({super.key, required this.label, required this.value, required this.placeholder, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: colors.textSecondary)),
            const SizedBox(height: 2),
            Text(
              value ?? placeholder,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 14,
                fontWeight: value == null ? FontWeight.w400 : FontWeight.w700,
                color: value == null ? colors.textTertiary : colors.textPrimary,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// The question for this step with a progress bar. The step number is not shown, to save room at the top;
/// screen readers still hear "Step 2 of 5" from the progress bar.
class _StepHeader extends StatelessWidget {
  final int step;
  final List<String> titles;
  const _StepHeader({required this.step, required this.titles});

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final theme = Theme.of(context).textTheme;
    return Column(
      key: const ValueKey('booking_step_header'),
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(titles[step], style: theme.headlineMedium),
        const SizedBox(height: VaayuSpacing.sm),
        ClipRRect(
          borderRadius: VaayuRadius.pillBorder,
          child: LinearProgressIndicator(
            value: (step + 1) / titles.length,
            semanticsLabel: 'Step ${step + 1} of ${titles.length}',
            minHeight: 6,
            backgroundColor: colors.divider,
            valueColor: AlwaysStoppedAnimation<Color>(colors.cta),
          ),
        ),
      ],
    );
  }
}

/// One shortcut tile on the first booking step: an icon with a short label, highlighted when chosen.
class _QuickOption extends StatelessWidget {
  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;
  const _QuickOption({super.key, required this.icon, required this.label, required this.selected, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final fg = selected ? colors.cta : colors.primary;
    return Expanded(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4),
        child: Semantics(
          button: true,
          selected: selected,
          child: Material(
            color: selected ? colors.cta.withValues(alpha: 0.10) : colors.surface,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
              side: BorderSide(color: selected ? colors.cta : colors.border, width: selected ? 1.5 : 1),
            ),
            child: InkWell(
              borderRadius: BorderRadius.circular(12),
              onTap: onTap,
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 4),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(icon, color: fg, size: 24),
                    const SizedBox(height: 4),
                    Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: fg)),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
