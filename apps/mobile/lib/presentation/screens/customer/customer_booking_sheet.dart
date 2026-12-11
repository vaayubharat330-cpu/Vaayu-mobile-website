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
import '../../../core/ui/app_design.dart';

/// How a booking can be started from the Home tab.
enum BookingStart { pickup, drop, later, outstation, bike, auto, otherVehicles, houseShifting }

/// An order in progress, as the Home tab shows it so the customer can continue it.
typedef BookingDraft = ({String? pickup, String? drop, String step, String? kind});

/// Joins the Home tab to the booking in the Send tab: Home starts or continues the order,
/// and the booking reports what is filled in so far (null when nothing is).
class BookingLink {
  final ValueNotifier<BookingDraft?> draft = ValueNotifier<BookingDraft?>(null);
  void Function(BookingStart start)? _handler;
  Object? _owner;

  /// Hands the start to the booking; false when no booking is open (for example during a live trip).
  bool start(BookingStart s) {
    final h = _handler;
    if (h == null) return false;
    h(s);
    return true;
  }

  bool _disposed = false;

  void _setDraft(BookingDraft? d) {
    if (!_disposed) draft.value = d;
  }

  void dispose() {
    _disposed = true;
    draft.dispose();
  }
}

/// Parcel booking: pickup and drop are searched on the server, vehicles come from the server,
/// and the price is the server's estimate. Bookings carry an idempotency key.
class CustomerBookingSheet extends StatefulWidget {
  final CustomerTripController controller;

  /// The signed-in customer, used to fill the sender or receiver in one tap ("I am the sender").
  final String? myName;
  final String? myPhone;

  const CustomerBookingSheet({
    super.key,
    required this.controller,
    this.myName,
    this.myPhone,
    this.link,
  });

  /// Set inside the app shell so the Home tab can start and resume this booking.
  final BookingLink? link;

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
  /// A loading helper: 0 or 1 (one person at most). The server prices it per vehicle.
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

  /// The booking is a short flow, one question per screen. Each path has its own screens:
  ///   normal:      route, vehicle, people, parcel, review
  ///   later:       date and time first, then the normal screens
  ///   outstation:  destination city, date and time, route, one-way or return, then the normal screens
  ///   bike / auto: the vehicle is already chosen, so its screen is skipped
  _Flow _flow = _Flow.normal;
  int _step = 0;
  List<_Screen> get _screens => switch (_flow) {
        _Flow.normal => const [_Screen.route, _Screen.vehicle, _Screen.people, _Screen.parcel, _Screen.review],
        _Flow.later => const [_Screen.when, _Screen.route, _Screen.vehicle, _Screen.people, _Screen.parcel, _Screen.review],
        _Flow.outstation => const [_Screen.city, _Screen.when, _Screen.route, _Screen.tripType, _Screen.vehicle, _Screen.people, _Screen.parcel, _Screen.review],
        _Flow.fixedVehicle => const [_Screen.route, _Screen.people, _Screen.parcel, _Screen.review],
        _Flow.vehicleFirst => const [_Screen.vehicle, _Screen.route, _Screen.people, _Screen.parcel, _Screen.review],
      };
  _Screen get _cur => _screens[_step];

  /// Bike, Auto or a vehicle picked from the list before the addresses: the route must suit that vehicle.
  bool get _vehicleChosenFirst => _flow == _Flow.fixedVehicle || _flow == _Flow.vehicleFirst;
  bool get _onLast => _step == _screens.length - 1;
  List<String> get _stepTitles => [for (final sc in _screens) sc.title];

  /// Outstation: the city the parcel goes to (narrows the drop search) and whether the vehicle comes back.
  _OutCity? _outCity;
  bool _roundTrip = false;

  /// A return trip goes out to the drop as a stop and ends back at the pickup; the server checks it and then
  /// does not charge for an empty return. These are the stops and final drop that are actually sent.
  List<TripStopInput> get _sentStops => _roundTrip && _dropoff != null
      ? [..._stops, TripStopInput(isPickup: false, address: _dropoff!.address, lat: _dropoff!.lat, lng: _dropoff!.lng)]
      : List.of(_stops);
  PlaceResult? get _sentDrop => _roundTrip ? _pickup : _dropoff;

  /// Optional description of the parcel; the server refuses one that names a banned item.
  final TextEditingController _goodsNotesController = TextEditingController();

  /// The customer confirmed the parcel has no prohibited items. Required before booking.
  bool _declaredNoProhibited = false;

  // Receiver. When someone else receives the parcel, the delivery code goes to their
  // phone and only they can give it to the driver; the sender keeps the pickup code.
  // Nothing is assumed: the customer ticks "I am the receiver" or types the receiver in.
  bool _iAmReceiver = false;
  final TextEditingController _receiverNameController = TextEditingController();
  final TextEditingController _receiverPhoneController = TextEditingController();
  String? _receiverPhoneError;

  // Sender. When someone other than the person booking hands the parcel over, the driver calls them at pickup;
  // the person booking still holds the pickup code.
  bool _iAmSender = false;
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
    });
  }

  /// Started from Home: open the address search or the chosen path on this booking.
  void _startFromHome(BookingStart s) {
    switch (s) {
      case BookingStart.pickup:
        if (_cur != _Screen.route) setState(() => _step = _screens.indexOf(_Screen.route));
        _pickAddress(pickup: true);
      case BookingStart.drop:
        if (_cur != _Screen.route) setState(() => _step = _screens.indexOf(_Screen.route));
        _pickAddress(pickup: false);
      case BookingStart.later:
        if (_flow != _Flow.later) _startFlow(_Flow.later);
      case BookingStart.outstation:
        if (_flow != _Flow.outstation) _startFlow(_Flow.outstation);
      case BookingStart.otherVehicles:
        // Every vehicle first; tapping one goes on to the pickup and drop.
        _startFlow(_Flow.vehicleFirst);
        setState(() => _selectedVehicleId = null);
      case BookingStart.bike:
      case BookingStart.auto:
        final id = s == BookingStart.bike ? 'v_2w' : 'v_3w';
        if (_flow == _Flow.fixedVehicle && _selectedVehicleId == id) return;
        if (!_hasVehicle(id)) return;
        if (_flow == _Flow.later || _flow == _Flow.outstation) _exitFlow();
        _chooseFixedVehicle(id);
      case BookingStart.houseShifting:
        // House shifting: the 14ft truck with one loading helper; the customer then gives pickup and drop.
        if (_flow == _Flow.later || _flow == _Flow.outstation) _exitFlow();
        if (!_hasVehicle('v_14ft')) return;
        if (!(_flow == _Flow.fixedVehicle && _selectedVehicleId == 'v_14ft')) _chooseFixedVehicle('v_14ft');
        setState(() => _helpers = 1);
        _fetchEstimate();
    }
  }

  BookingDraft? get _draft {
    if (_pickup == null && _dropoff == null && _step == 0 && (_flow == _Flow.normal || (_flow == _Flow.vehicleFirst && _selectedVehicleId == null))) return null;
    final kind = switch (_flow) {
      _Flow.later => 'Book later',
      _Flow.outstation => _outCity == null ? 'Outstation' : 'Outstation to ${_outCity!.name}',
      _Flow.fixedVehicle => _selectedVehicleId == 'v_2w' ? 'Bike' : (_selectedVehicleId == 'v_3w' ? 'Auto' : null),
      _Flow.vehicleFirst => _vehicles.where((v) => v.id == _selectedVehicleId).map((v) => v.name).firstOrNull ?? 'Other vehicles',
      _Flow.normal => null,
    };
    return (pickup: _pickup?.address, drop: _dropoff?.address, step: _cur.title, kind: kind);
  }

  bool _draftQueued = false;
  void _publishDraft() {
    final link = widget.link;
    if (link == null || _draftQueued) return;
    _draftQueued = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _draftQueued = false;
      if (!mounted || link._owner != this) return;
      link._setDraft(_draft);
    });
  }

  @override
  void dispose() {
    final link = widget.link;
    if (link != null && link._owner == this) {
      link._handler = null;
      link._owner = null;
      // The tree is locked while disposing: clear the draft right after.
      Future.microtask(() { if (link._owner == null) link._setDraft(null); });
    }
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
    final link = widget.link;
    if (link != null) {
      link._owner = this;
      link._handler = _startFromHome;
    }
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
        // Vehicle first: nothing is picked for the customer.
        if (_flow != _Flow.vehicleFirst) _selectedVehicleId ??= vehicles.isNotEmpty ? vehicles.first.id : null;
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
      dropLat: _sentDrop!.lat,
      dropLng: _sentDrop!.lng,
      vehicleId: _selectedVehicleId!,
      helperCount: _helpers,
      stops: _sentStops,
      roundTrip: _roundTrip,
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

  bool _hasVehicle(String id) => _vehicles.any((v) => v.id == id);

  /// "Today" / "Tomorrow" / "Sat 13" and "10 AM" for the Book later box.
  String _laterLabel() {
    final d = _schedDate;
    final t = _schedSlot;
    if (d == null || t == null) return tr('Book later');
    final day = d == istDateString(0) ? tr('Today') : d == istDateString(1) ? tr('Tomorrow') : () {
      final p = d.split('-');
      final dt = DateTime(int.parse(p[0]), int.parse(p[1]), int.parse(p[2]));
      const w = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      return '${w[dt.weekday - 1]} ${dt.day}';
    }();
    final start = t.split(' - ').first.replaceAll(':00', '').replaceFirst(RegExp(r'^0'), '');
    return '$day, $start';
  }

  /// The small Book later box beside pickup and drop: a clock and "Book later", or the chosen time.
  Widget _bookLaterTile(VaayuColors colors) {
    final on = _later && _schedDate != null && _schedSlot != null;
    return BookLaterBox(key: const ValueKey('route_book_later'), chosen: on ? _laterLabel() : null, onTap: _openLaterSheet);
  }

  /// Day and time for a later booking, in a sheet; "Book now instead" goes back to now.
  Future<void> _openLaterSheet() async {
    final dates = bookableDates();
    String? date = (_schedDate != null && dates.contains(_schedDate)) ? _schedDate : (dates.isEmpty ? null : dates.first);
    String? slot = (date != null && _schedSlot != null && bookableSlots(date).contains(_schedSlot)) ? _schedSlot : (date == null || bookableSlots(date).isEmpty ? null : bookableSlots(date).first);
    final result = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(builder: (ctx, setSheet) {
        String dayLabel(String d) {
          if (d == istDateString(0)) return tr('Today');
          if (d == istDateString(1)) return tr('Tomorrow');
          final p = d.split('-');
          final dt = DateTime(int.parse(p[0]), int.parse(p[1]), int.parse(p[2]));
          const w = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
          return '${w[dt.weekday - 1]} ${dt.day}';
        }
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(VaayuSpacing.lg, 0, VaayuSpacing.lg, VaayuSpacing.lg),
            child: Column(
              key: const ValueKey('later_sheet'),
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(tr('Book later'), style: Theme.of(ctx).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
                const SizedBox(height: VaayuSpacing.md),
                if (date == null)
                  Text(tr('No time slots are open right now. Book now instead.'))
                else ...[
                  Text(tr('Day'), style: Theme.of(ctx).textTheme.labelMedium),
                  const SizedBox(height: 6),
                  Wrap(spacing: 8, runSpacing: 8, children: [
                    for (final d in dates)
                      ChoiceChip(
                        key: ValueKey('later_day_$d'),
                        label: Text(dayLabel(d)),
                        selected: d == date,
                        onSelected: (_) => setSheet(() {
                          date = d;
                          final s = bookableSlots(d);
                          if (slot == null || !s.contains(slot)) slot = s.isEmpty ? null : s.first;
                        }),
                      ),
                  ]),
                  const SizedBox(height: VaayuSpacing.md),
                  Text(tr('Time'), style: Theme.of(ctx).textTheme.labelMedium),
                  const SizedBox(height: 6),
                  Wrap(spacing: 8, runSpacing: 8, children: [
                    for (final t in bookableSlots(date!))
                      ChoiceChip(
                        key: ValueKey('later_slot_$t'),
                        label: Text(t.split(' - ').first.replaceAll(':00', '').replaceFirst(RegExp(r'^0'), '')),
                        selected: t == slot,
                        onSelected: (_) => setSheet(() => slot = t),
                      ),
                  ]),
                  const SizedBox(height: VaayuSpacing.sm),
                  Text(tr('A driver is sent shortly before your slot. You can cancel before pickup.'), style: Theme.of(ctx).textTheme.bodySmall),
                ],
                const SizedBox(height: VaayuSpacing.md),
                FilledButton(
                  key: const ValueKey('later_done'),
                  onPressed: date == null || slot == null ? null : () => Navigator.of(ctx).pop('later'),
                  child: Text(tr('Done')),
                ),
                TextButton(
                  key: const ValueKey('later_now_instead'),
                  onPressed: () => Navigator.of(ctx).pop('now'),
                  child: Text(tr('Book now instead')),
                ),
              ],
            ),
          ),
        );
      }),
    );
    if (!mounted || result == null) return;
    setState(() {
      if (result == 'later' && date != null && slot != null) {
        _later = true;
        _schedDate = date;
        _schedSlot = slot;
      } else if (result == 'now') {
        _later = false;
      }
    });
  }

  /// Ticking "I am the sender/receiver" fills in the signed-in customer; unticking empties the fields again.
  void _setMe({required bool sender, required bool me}) {
    final name = sender ? _senderNameController : _receiverNameController;
    final phone = sender ? _senderPhoneController : _receiverPhoneController;
    setState(() {
      if (sender) {
        _iAmSender = me;
        _senderPhoneError = null;
      } else {
        _iAmReceiver = me;
        _receiverPhoneError = null;
      }
      name.text = me ? (widget.myName ?? '') : '';
      final digits = (widget.myPhone ?? '').replaceAll(RegExp(r'\D'), '');
      phone.text = me && digits.length >= 10 ? digits.substring(digits.length - 10) : '';
    });
  }

  /// One person: a heading, the "I am ..." tick box, and name and mobile fields (filled and locked when ticked).
  Widget _personCard(VaayuColors colors, {required bool sender}) {
    final me = sender ? _iAmSender : _iAmReceiver;
    final who = sender ? 'sender' : 'receiver';
    final error = sender ? _senderPhoneError : _receiverPhoneError;
    return VaayuCard(
      key: ValueKey('${who}_card'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(sender ? tr('Sender') : tr('Receiver'), style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: colors.textPrimary)),
          CheckboxListTile(
            key: ValueKey('${who}_is_me'),
            contentPadding: EdgeInsets.zero,
            controlAffinity: ListTileControlAffinity.leading,
            dense: true,
            value: me,
            onChanged: (v) => _setMe(sender: sender, me: v ?? false),
            title: Text(sender ? tr('I am the sender') : tr('I am the receiver'), style: TextStyle(fontSize: 14, color: colors.textPrimary)),
          ),
          TextField(
            key: ValueKey('${who}_name_field'),
            controller: sender ? _senderNameController : _receiverNameController,
            readOnly: me,
            maxLength: 80,
            textCapitalization: TextCapitalization.words,
            decoration: InputDecoration(labelText: tr('Name'), counterText: ''),
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: VaayuSpacing.sm),
          TextField(
            key: ValueKey('${who}_phone_field'),
            controller: sender ? _senderPhoneController : _receiverPhoneController,
            readOnly: me,
            keyboardType: TextInputType.phone,
            maxLength: 14,
            decoration: InputDecoration(labelText: tr('Mobile number'), prefixText: '+91 ', counterText: '', errorText: error),
            onChanged: (_) => setState(() {
              if (sender) {
                _senderPhoneError = null;
              } else {
                _receiverPhoneError = null;
              }
            }),
          ),
        ],
      ),
    );
  }

  /// Book later and Outstation open their own screens. Outstation trips are always booked for a date and time;
  /// whether a trip is charged as outstation (leaves Hyderabad, over 75 km) is still decided by the server.
  void _startFlow(_Flow flow) {
    setState(() {
      _flow = flow;
      _step = 0;
      _roundTrip = false;
      if (flow != _Flow.outstation) _outCity = null;
    });
    if (flow == _Flow.later || flow == _Flow.outstation) _setLater(true);
  }

  /// Bike or Auto: that vehicle is booked, so the vehicle screen is skipped. Tapping it again goes back.
  void _chooseFixedVehicle(String vehicleId) {
    if (_flow == _Flow.fixedVehicle && _selectedVehicleId == vehicleId) {
      _exitFlow();
      return;
    }
    setState(() {
      _flow = _Flow.fixedVehicle;
      _step = 0;
    });
    _onVehicleSelected(vehicleId);
  }

  /// Back from the first screen of a special path returns to the normal booking.
  void _exitFlow() {
    setState(() {
      _flow = _Flow.normal;
      _step = 0;
      _later = false;
      _roundTrip = false;
      _outCity = null;
      _route = null;
    });
    _fetchEstimate();
    _loadRoute();
  }

  void _setRoundTrip(bool roundTrip) {
    setState(() {
      _roundTrip = roundTrip;
      _route = null;
    });
    _fetchEstimate();
    _loadRoute();
  }

  /// The chosen vehicle's load limit in kg, or 0 when unknown.
  double get _selectedCapacityKg {
    for (final v in _vehicles) {
      if (v.id == _selectedVehicleId) return v.capacityKg;
    }
    return 0;
  }

  void _onVehicleSelected(String vehicleId) {
    setState(() {
      _selectedVehicleId = vehicleId;
      // The vehicle is chosen before the parcel now: a weight it cannot carry has to be chosen again.
      final cap = _selectedCapacityKg;
      if (_weightKg != null && cap > 0 && _weightKg! > cap) _weightKg = null;
    });
    _fetchEstimate();
    _loadNearby();
  }

  Future<void> _pickAddress({required bool pickup}) async {
    // Outstation: the drop is searched around the chosen city, not around the pickup in Hyderabad.
    final city = !pickup && _flow == _Flow.outstation && _outCity?.lat != null ? _outCity : null;
    final near = pickup ? _dropoff : _pickup;
    final current = pickup ? _pickup : _dropoff;
    final start = current ?? (city == null ? near : null);
    final nearLat = city?.lat ?? near?.lat;
    final nearLng = city?.lng ?? near?.lng;
    final place = await AddressSearchSheet.show(
      context,
      title: pickup ? 'Pickup address' : (city == null ? 'Drop address' : 'Drop address in ${city.name}'),
      search: (q) => widget.controller.searchPlaces(q, nearLat: nearLat, nearLng: nearLng),
      addressAt: widget.controller.addressAt,
      mapStart: start != null ? (start.lat, start.lng) : (city == null ? null : (city.lat!, city.lng!)),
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
    final p = _pickup, d = _sentDrop;
    if (p == null || d == null || _dropoff == null) return;
    final id = ++_routeReq;
    final route = await widget.controller.routeBetween(p.lat, p.lng, d.lat, d.lng, vehicleId: _selectedVehicleId, via: [for (final s in _sentStops) (s.lat, s.lng)]);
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
      dropLat: _sentDrop!.lat,
      dropLng: _sentDrop!.lng,
      dropAddress: _sentDrop!.address,
      vehicleId: _selectedVehicleId!,
      helperCount: _helpers,
      stops: _sentStops,
      roundTrip: _roundTrip,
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
  /// An empty hint only disables the button; the screen itself shows what is missing.
  bool get _slotOk => !_later || (_schedDate != null && _schedSlot != null && isSlotBookable(_schedDate!, _schedSlot!));

  String? _stepHint(String? blockedReason) {
    switch (_cur) {
      case _Screen.city:
        return _outCity == null ? '' : null;
      case _Screen.when:
        return _slotOk ? null : '';
      case _Screen.route:
        if (_pickup == null || _dropoff == null) return '';
        // Bike or Auto chosen up front, but this route is not one it can do: the reason is shown above the button.
        if (_vehicleChosenFirst && blockedReason != null) return '';
        return null;
      case _Screen.tripType:
        return null;
      case _Screen.vehicle:
        return (_selectedVehicleId == null || blockedReason != null) ? '' : null;
      case _Screen.people:
        bool done(bool me, TextEditingController name, TextEditingController phone) =>
            me || (name.text.trim().isNotEmpty && normalizeIndianMobile(phone.text) != null);
        return done(_iAmSender, _senderNameController, _senderPhoneController) && done(_iAmReceiver, _receiverNameController, _receiverPhoneController) ? null : '';
      case _Screen.parcel:
        return (_weightKg == null || _goodsType == null || !_declaredNoProhibited) ? '' : null;
      case _Screen.review:
        if (!_slotOk) return tr('Choose a date and time slot at least 45 minutes from now.');
        return (_weightKg != null && _goodsType != null && _declaredNoProhibited && blockedReason == null) ? null : '';
    }
  }

  /// Outstation: the charges that come with leaving the city, shown before booking.
  Widget _outstationCharges(VaayuColors colors, FareEstimateResult? estimate) {
    if (estimate == null || !estimate.success || !_readyToPrice) return const SizedBox.shrink();
    double amt(String k) => ((estimate.fareBreakdown ?? const {})[k] as num?)?.toDouble() ?? 0;
    Widget line(String label, double value, String key) => Padding(
          key: ValueKey(key),
          padding: const EdgeInsets.symmetric(vertical: 3),
          child: Row(children: [
            Expanded(child: Text(label, style: TextStyle(fontSize: 13, color: colors.textSecondary))),
            Text('₹${value.toStringAsFixed(0)}', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: colors.textPrimary)),
          ]),
        );
    final lines = <Widget>[
      line('Base and distance', amt('baseFare') + amt('distanceFare') + amt('timeFare'), 'charge_trip'),
      if (amt('driverAllowance') > 0) line('Driver allowance (outstation)', amt('driverAllowance'), 'charge_allowance'),
      if (amt('returnTripCharge') > 0) line('Empty return to Hyderabad', amt('returnTripCharge'), 'charge_return'),
      if (amt('tollFee') > 0) line('Tolls', amt('tollFee'), 'charge_tolls'),
      if (amt('helperFee') > 0) line('Helpers', amt('helperFee'), 'charge_helpers'),
      if (amt('farPickupCharge') > 0) line('Far pickup', amt('farPickupCharge'), 'charge_far_pickup'),
      if (amt('surgeAdjustment') > 0) line('Night, peak or rain charge', amt('surgeAdjustment'), 'charge_surge'),
      if (amt('platformFee') > 0) line('Platform fee and GST', amt('platformFee') + amt('platformFeeGst') + amt('fareGst'), 'charge_platform'),
    ];
    return VaayuCard(
      key: const ValueKey('outstation_charges'),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(tr('Outstation charges'), style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: colors.textPrimary)),
        const SizedBox(height: 4),
        ...lines,
        Text(tr('Tolls are not included; pay them on the way if the route has any.'),
            key: const ValueKey('charge_tolls_excluded'), style: TextStyle(fontSize: 12, color: colors.textSecondary)),
        if (!estimate.isOutstation)
          Text(tr('This route stays under 75 km or inside Hyderabad, so there is no outstation charge.'),
              key: const ValueKey('charge_not_outstation'), style: TextStyle(fontSize: 12, color: colors.textSecondary)),
        if (_roundTrip)
          Text(tr('Return trip: the vehicle comes back to the pickup, so there is no empty-return charge.'),
              key: const ValueKey('charge_round_trip'), style: TextStyle(fontSize: 12, color: colors.textSecondary)),
      ]),
    );
  }

  /// The last screen: everything that will be booked, with a way back to change each part.
  Widget _reviewCard(VaayuColors colors, FareEstimateResult? estimate) {
    Widget row(String label, String value, _Screen screen) => InkWell(
          onTap: () {
            final i = _screens.indexOf(screen);
            if (i >= 0) setState(() => _step = i);
          },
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
        row('Pickup', _pickup?.address ?? '', _Screen.route),
        row('Drop', '${_dropoff?.address ?? ''}$stops', _Screen.route),
        if (_flow == _Flow.outstation) row('Trip', _roundTrip ? 'Return to the pickup' : 'One-way', _Screen.tripType),
        row('Sender', _iAmSender ? 'You' : '${_senderNameController.text.trim().isEmpty ? 'Sender' : _senderNameController.text.trim()} · ${_senderPhoneController.text.trim()}', _Screen.people),
        row('Receiver', _iAmReceiver ? 'You' : '${_receiverNameController.text.trim().isEmpty ? 'Receiver' : _receiverNameController.text.trim()} · ${_receiverPhoneController.text.trim()}', _Screen.people),
        row('Parcel', '${_goodsType ?? ''}${_weightKg == null ? '' : ' · up to ${_weightKg! >= 1000 ? '${(_weightKg! / 1000).toStringAsFixed(1)} t' : '${_weightKg!.toStringAsFixed(0)} kg'}'}', _Screen.parcel),
        row('Vehicle', '${_selectedVehicleName ?? ''}${_helpers == 0 ? '' : ' · $_helpers helper${_helpers == 1 ? '' : 's'}'}', _Screen.vehicle),
        row('When', _later && _schedDate != null ? '$_schedDate · $_schedSlot' : 'Now', _Screen.when),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final fresh = AppDesign.fresh.value;
    _publishDraft();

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
        if (!_vehicleChosenFirst && selectedBlockedReason != null && (!isLoadingEstimate || _weightBlocked.containsKey(_selectedVehicleId))) {
          final firstOk = _vehicles.where((v) => !blocked.containsKey(v.id)).map((v) => v.id).firstOrNull;
          if (firstOk != null && firstOk != _selectedVehicleId) {
            WidgetsBinding.instance.addPostFrameCallback((_) {
              if (mounted && _selectedVehicleId != firstOk) _onVehicleSelected(firstOk);
            });
          }
        }

        // New look: on the address step the map runs edge to edge at the top, with the distance on it,
        // and the step sits on a rounded panel below; the other steps use the same panel.
        final showTopMap = fresh && _cur == _Screen.route &&
            (!_inWidgetTest || _pickup != null || _dropoff != null || _me != null || _nearby.isNotEmpty);
        return Column(
          children: [
            if (showTopMap)
              SizedBox(
                height: MediaQuery.of(context).size.height * 0.34,
                child: Stack(children: [
                  Positioned.fill(
                    child: VaayuTripMap(
                      key: const ValueKey('booking_route_map'),
                      pickup: _pickup == null ? null : (_pickup!.lat, _pickup!.lng),
                      drop: _dropoff == null ? null : (_dropoff!.lat, _dropoff!.lng),
                      stops: [for (final s in _stops) ((s.lat, s.lng), s.isPickup)],
                      route: _route?.points ?? const [],
                      nearby: _pickup != null && _dropoff != null ? const [] : _nearby,
                      me: _pickup == null ? _me : null,
                      height: double.infinity,
                      radius: 0,
                      overlay: const EdgeInsets.only(bottom: 24),
                    ),
                  ),
                  if (_route != null)
                    Positioned(
                      left: 12,
                      bottom: 34,
                      child: Material(
                        color: const Color(0xE6082346),
                        borderRadius: BorderRadius.circular(999),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                          child: Text(
                            '${_route!.distanceKm.toStringAsFixed(1)} km · ${_route!.etaMin.round()} min'
                            '${_route!.trafficAware ? ' in traffic' : ''}'
                            '${_route!.estimated ? ' (estimate)' : ''}',
                            key: const ValueKey('booking_route_summary'),
                            style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 13),
                          ),
                        ),
                      ),
                    ),
                ]),
              ),
            Expanded(
              child: Container(
                transform: showTopMap ? Matrix4.translationValues(0, -20, 0) : null,
                decoration: fresh
                    ? BoxDecoration(
                        color: colors.background,
                        borderRadius: showTopMap ? const BorderRadius.vertical(top: Radius.circular(24)) : null,
                      )
                    : null,
                child: SingleChildScrollView(
              key: ValueKey('booking_scroll_${_flow.name}_$_step'),
          padding: EdgeInsets.fromLTRB(VaayuSpacing.md, fresh ? 20 : VaayuSpacing.md, VaayuSpacing.md, VaayuSpacing.sm),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              _StepHeader(step: _step, titles: _stepTitles),
              const SizedBox(height: VaayuSpacing.md),
              if (_cur == _Screen.route && _flow == _Flow.normal && _offers.isNotEmpty) ...[
                OfferStrip(offers: _offers, onOpened: widget.controller.offerOpened),
                const SizedBox(height: VaayuSpacing.md),
              ],
              // 1. Pickup & Destination Spatial Route Card
              if (_cur == _Screen.route) VaayuCard(
                child: IntrinsicHeight(child: Row(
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
                          BookingAddressRow(
                            key: const ValueKey('pickup_address_row'),
                            label: tr('Pickup'),
                            value: _pickup?.address,
                            placeholder: 'Where should the driver collect the parcel?',
                            onTap: () => _pickAddress(pickup: true),
                          ),
                          Divider(key: const ValueKey('pickup_drop_divider'), height: VaayuSpacing.sm * 1.5, thickness: 1, color: colors.divider),
                          BookingAddressRow(
                            key: const ValueKey('drop_address_row'),
                            label: tr('Drop'),
                            value: _dropoff?.address,
                            placeholder: _flow == _Flow.outstation && _outCity?.lat != null ? 'Where in ${_outCity!.name} should it be delivered?' : 'Where should it be delivered?',
                            onTap: () => _pickAddress(pickup: false),
                          ),
                          ],
                      ),
                    ),
                    // Book later, on the right between pickup and drop (outstation always has a date already).
                    if (_flow != _Flow.outstation) ...[
                      const SizedBox(width: VaayuSpacing.sm),
                      Center(child: _bookLaterTile(colors)),
                    ],
                  ],
                )),
              ),

              if (_cur == _Screen.route && _pickup != null && _dropoff != null) ...[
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
                if (_stops.length < TripStopInput.max - (_roundTrip ? 1 : 0))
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

              if (!fresh && _cur == _Screen.route && (_pickup != null || _dropoff != null || _me != null || _nearby.isNotEmpty)) ...[
                const SizedBox(height: VaayuSpacing.md),
                VaayuTripMap(
                  key: const ValueKey('booking_route_map'),
                  pickup: _pickup == null ? null : (_pickup!.lat, _pickup!.lng),
                  drop: _dropoff == null ? null : (_dropoff!.lat, _dropoff!.lng),
                  stops: [for (final s in _stops) ((s.lat, s.lng), s.isPickup)],
                  route: _route?.points ?? const [],
                  nearby: _pickup != null && _dropoff != null ? const [] : _nearby,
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
              ],

              // Shortcuts: book for later, send out of the city, or go straight for a bike or an auto.
              if (_cur == _Screen.route && (_flow == _Flow.normal || _flow == _Flow.fixedVehicle) && !(_pickup != null && _dropoff != null)) ...[
                const SizedBox(height: VaayuSpacing.md),
                Row(
                  key: const ValueKey('booking_quick_options'),
                  children: [
                    QuickOptionTile(
                      key: const ValueKey('quick_book_later'),
                      icon: Icons.schedule,
                      label: tr('Book later'),
                      selected: false,
                      onTap: () => _startFlow(_Flow.later),
                    ),
                    QuickOptionTile(
                      key: const ValueKey('quick_outstation'),
                      icon: Icons.route_outlined,
                      label: tr('Outstation'),
                      selected: false,
                      onTap: () => _startFlow(_Flow.outstation),
                    ),
                    if (_hasVehicle('v_2w'))
                      QuickOptionTile(
                        key: const ValueKey('quick_bike'),
                        icon: Icons.two_wheeler,
                        label: tr('Bike'),
                        selected: _flow == _Flow.fixedVehicle && _selectedVehicleId == 'v_2w',
                        onTap: () => _chooseFixedVehicle('v_2w'),
                      ),
                    if (_hasVehicle('v_3w'))
                      QuickOptionTile(
                        key: const ValueKey('quick_auto'),
                        icon: Icons.electric_rickshaw,
                        label: tr('Auto'),
                        selected: _flow == _Flow.fixedVehicle && _selectedVehicleId == 'v_3w',
                        onTap: () => _chooseFixedVehicle('v_3w'),
                      ),
                  ],
                ),
              ],

              // Outstation: which city the parcel goes to.
              if (_cur == _Screen.city) ...[
                Wrap(
                  key: const ValueKey('outstation_cities'),
                  spacing: VaayuSpacing.sm,
                  runSpacing: VaayuSpacing.sm,
                  children: [
                    for (final c in _outstationCities)
                      ChoiceChip(
                        key: ValueKey('city_${c.name}'),
                        label: Text(c.name),
                        selected: _outCity?.name == c.name,
                        onSelected: (_) => setState(() {
                          _outCity = c;
                          _dropoff = null;
                          _route = null;
                        }),
                      ),
                  ],
                ),
              ],

              // Book later and outstation: the date and the time slot.
              if (_cur == _Screen.when) VaayuCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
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
                ),
              ),

              // Outstation: one-way, or out and back to the pickup.
              if (_cur == _Screen.tripType) ...[
                _TripTypeCard(
                  key: const ValueKey('trip_one_way'),
                  icon: Icons.arrow_forward,
                  title: tr('One-way'),
                  subtitle: 'The parcel is dropped in ${_outCity?.name ?? 'the city'} and the trip ends there.',
                  selected: !_roundTrip,
                  onTap: () => _setRoundTrip(false),
                ),
                const SizedBox(height: VaayuSpacing.sm),
                _TripTypeCard(
                  key: const ValueKey('trip_return'),
                  icon: Icons.sync_alt,
                  title: tr('Return'),
                  subtitle: _stops.length >= TripStopInput.max
                      ? tr('Remove an extra stop to book a return trip.')
                      : 'The vehicle goes to ${_outCity?.name ?? 'the drop'} and comes back to the pickup. No empty-return charge.',
                  selected: _roundTrip,
                  onTap: _stops.length >= TripStopInput.max ? null : () => _setRoundTrip(true),
                ),
              ],
              if (_cur == _Screen.route || _cur == _Screen.city || _cur == _Screen.when || _cur == _Screen.tripType)
                const SizedBox(height: VaayuSpacing.md),

              // 3. Parcel weight: decides which vehicles can take it.
              if (_cur == _Screen.parcel) ...[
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
                      onSelected: _selectedCapacityKg > 0 && kg > _selectedCapacityKg ? null : (_) => setState(() => _weightKg = kg),
                    ),
                ],
              ),
              const SizedBox(height: VaayuSpacing.md),
              ],

              // 3. Vehicle Tier Selection
              if (_cur == _Screen.vehicle && _loadingVehicles)
                const Padding(
                  padding: EdgeInsets.all(VaayuSpacing.md),
                  child: Center(child: CircularProgressIndicator()),
                )
              else if ((_cur == _Screen.vehicle || _cur == _Screen.route) && _vehiclesError != null)
                VaayuCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(_vehiclesError!, style: TextStyle(color: colors.danger)),
                      TextButton(onPressed: _loadVehicles, child: Text(tr('Try again'))),
                    ],
                  ),
                )
              else if (_cur == _Screen.vehicle)
              VehicleTierSelector(
                vehicles: _vehicles,
                selectedVehicleId: _selectedVehicleId,
                onTierSelected: (id) {
                  _onVehicleSelected(id);
                  // Vehicle first: choosing one moves straight on to the pickup and drop.
                  if (_flow == _Flow.vehicleFirst && _cur == _Screen.vehicle && !blocked.containsKey(id)) setState(() => _step++);
                },
                unavailable: blocked,
                // Prices only for the addresses on screen: no pickup or drop means no price.
                // The vehicle-first list is for choosing a vehicle only: no prices there.
                estimatedFares: !_readyToPrice || _flow == _Flow.vehicleFirst
                    ? null
                    : estimate?.tierFares ??
                        (estimate?.estimatedFare != null && _selectedVehicleId != null
                            ? {_selectedVehicleId!: estimate!.estimatedFare!}
                            : null),
              ),

              if (_cur == _Screen.vehicle) const SizedBox(height: VaayuSpacing.md),

              // 4. Server Estimate Summary Card
              if ((_cur == _Screen.vehicle && _flow != _Flow.vehicleFirst) || _cur == _Screen.review) if (_readyToPrice && estimate != null && estimate.success && selectedBlockedReason == null)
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

              if (_flow == _Flow.outstation && (_cur == _Screen.vehicle || _cur == _Screen.review)) ...[
                const SizedBox(height: VaayuSpacing.md),
                _outstationCharges(colors, estimate),
              ],
              if (_cur == _Screen.review) ...[
                const SizedBox(height: VaayuSpacing.md),
                _reviewCard(colors, estimate),
              ],
              if (_cur == _Screen.vehicle || _cur == _Screen.review) const SizedBox(height: VaayuSpacing.lg),

              // 4b. What is in the parcel.
              if (_cur == _Screen.parcel) ...[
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

              // 5. Sender and receiver: each with an "I am ..." tick box that fills in the signed-in customer.
              if (_cur == _Screen.people) ...[
              _personCard(colors, sender: true),
              const SizedBox(height: VaayuSpacing.md),
              _personCard(colors, sender: false),
              ],

              // Loading help is asked with the people, not on the vehicle or review screens.
              if (_cur == _Screen.people) ...[
                const SizedBox(height: VaayuSpacing.md),
                // One helper at most: most loads have only one person to help.
                Material(
                  key: const Key('booking_helpers_row'),
                  color: Colors.transparent,
                  child: SwitchListTile(
                    key: const Key('booking_helper_switch'),
                    contentPadding: EdgeInsets.zero,
                    secondary: Icon(Icons.people_outline, color: colors.textSecondary, size: 20),
                    title: Text(_helpers == 0 ? 'Need loading help?' : '1 helper to load and unload', style: TextStyle(color: colors.textPrimary)),
                    subtitle: Text(tr('One person helps the driver load and unload'), style: TextStyle(fontSize: 12, color: colors.textSecondary)),
                    value: _helpers > 0,
                    onChanged: (on) { setState(() => _helpers = on ? 1 : 0); _fetchEstimate(); },
                  ),
                ),
              ],


              const SizedBox(height: VaayuSpacing.sm),

            ],
          ),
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
              if (_onLast && _flow != _Flow.outstation && _readyToPrice && estimate != null && estimate.isOutstation) ...[
                Text(tr('Outstation trip: it leaves Hyderabad and is over 75 km, so an outstation charge is included.'),
                    key: const Key('booking_outstation_note'), style: TextStyle(color: colors.warning, fontSize: 13)),
                const SizedBox(height: VaayuSpacing.sm),
              ],
              if ((_cur == _Screen.vehicle || _cur == _Screen.review) && _readyToPrice && estimate != null && estimate.previousCancellationFee > 0) ...[
                Text('An unpaid cancellation fee of ₹${estimate.previousCancellationFee.toStringAsFixed(0)} from an earlier order will be added to this booking.',
                    key: const Key('booking_previous_fee_note'), style: TextStyle(color: colors.warning, fontSize: 13)),
                const SizedBox(height: VaayuSpacing.sm),
              ],
              if ((_cur == _Screen.vehicle || _cur == _Screen.review || (_vehicleChosenFirst && _cur == _Screen.route && _pickup != null && _dropoff != null)) && selectedBlockedReason != null) ...[
                Text(selectedBlockedReason, key: const Key('booking_vehicle_blocked'), style: TextStyle(color: colors.danger, fontSize: 13)),
                const SizedBox(height: VaayuSpacing.sm),
              ],
              if (_stepHint(selectedBlockedReason) case final hint? when hint.isNotEmpty) ...[
                Text(hint, key: const Key('booking_step_hint'), style: TextStyle(color: colors.textSecondary, fontSize: 13)),
                const SizedBox(height: VaayuSpacing.sm),
              ],
              Row(
                children: [
                  if (_step > 0 || _flow != _Flow.normal) ...[
                    Expanded(
                      child: VaayuButton(
                        key: const Key('booking_back'),
                        label: tr('Back'),
                        variant: VaayuButtonVariant.outlined,
                        onPressed: _isBooking ? null : (_step > 0 ? () => setState(() => _step--) : _exitFlow),
                      ),
                    ),
                    const SizedBox(width: VaayuSpacing.sm),
                  ],
                  Expanded(
                    flex: 2,
                    child: VaayuButton(
                      key: Key(_onLast ? 'booking_book' : 'booking_next'),
                      // From the addresses straight to the vehicles: say so on the button.
                      label: _onLast ? 'Book delivery' : (_screens[_step + 1] == _Screen.vehicle ? 'Select vehicle' : 'Continue'),
                      leadingIcon: _onLast ? Icons.local_shipping_outlined : null,
                      trailingIcon: !_onLast && _screens[_step + 1] == _Screen.vehicle ? Icons.arrow_forward : null,
                      isLoading: _isBooking,
                      onPressed: _stepHint(selectedBlockedReason) == null ? (_onLast ? _handleBookRide : () => setState(() => _step++)) : null,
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

class BookingAddressRow extends StatelessWidget {
  final String label;
  final String? value;
  final String placeholder;
  final VoidCallback onTap;

  const BookingAddressRow({super.key, required this.label, required this.value, required this.placeholder, required this.onTap});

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
    if (AppDesign.fresh.value) {
      // New look: a bold title over one short bar per step (no step number, as asked earlier).
      return Column(
        key: const ValueKey('booking_step_header'),
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(titles[step], style: theme.headlineMedium?.copyWith(fontSize: 24, fontWeight: FontWeight.w800)),
          const SizedBox(height: 12),
          Semantics(
            label: 'Step ${step + 1} of ${titles.length}',
            child: Row(children: [
              for (var i = 0; i < titles.length; i++) ...[
                Expanded(
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 250),
                    height: 5,
                    decoration: BoxDecoration(
                      color: i <= step ? colors.cta : colors.divider,
                      borderRadius: BorderRadius.circular(3),
                    ),
                  ),
                ),
                if (i < titles.length - 1) const SizedBox(width: 6),
              ],
            ]),
          ),
        ],
      );
    }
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
class QuickOptionTile extends StatelessWidget {
  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  /// Five in a row: smaller text that may wrap to two lines.
  final bool compact;
  const QuickOptionTile({super.key, required this.icon, required this.label, required this.selected, required this.onTap, this.compact = false});

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final fg = selected ? colors.cta : colors.primary;
    return Expanded(
      child: Padding(
        padding: EdgeInsets.symmetric(horizontal: compact ? 3 : 4),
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
                padding: EdgeInsets.symmetric(vertical: 10, horizontal: compact ? 2 : 4),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(icon, color: fg, size: 24),
                    const SizedBox(height: 4),
                    Text(label, maxLines: compact ? 2 : 1, overflow: TextOverflow.ellipsis, textAlign: TextAlign.center,
                        style: TextStyle(fontSize: compact ? 11 : 12, fontWeight: FontWeight.w600, color: fg, height: 1.15)),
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

/// The booking paths: plain, booked for later, outstation, and Bike or Auto chosen up front.
enum _Flow { normal, later, outstation, fixedVehicle, vehicleFirst }

/// One booking screen and the question it asks.
enum _Screen {
  when('When should the driver come?'),
  city('Which city is it going to?'),
  route('Where to?'),
  tripType('One-way or return?'),
  vehicle('Choose a vehicle'),
  people('Sender and receiver'),
  parcel('What are you sending?'),
  review('Review and book');

  final String title;
  const _Screen(this.title);
}

/// A destination city for outstation trips; its centre narrows the drop address search.
class _OutCity {
  final String name;
  final double? lat;
  final double? lng;
  const _OutCity(this.name, [this.lat, this.lng]);
}

const List<_OutCity> _outstationCities = [
  _OutCity('Warangal', 17.9689, 79.5941),
  _OutCity('Karimnagar', 18.4386, 79.1288),
  _OutCity('Nizamabad', 18.6725, 78.0941),
  _OutCity('Khammam', 17.2473, 80.1514),
  _OutCity('Nalgonda', 17.0575, 79.2671),
  _OutCity('Mahbubnagar', 16.7488, 78.0035),
  _OutCity('Vijayawada', 16.5062, 80.6480),
  _OutCity('Guntur', 16.3067, 80.4365),
  _OutCity('Kurnool', 15.8281, 78.0373),
  _OutCity('Visakhapatnam', 17.6868, 83.2185),
  _OutCity('Bengaluru', 12.9716, 77.5946),
  _OutCity('Chennai', 13.0827, 80.2707),
  _OutCity('Pune', 18.5204, 73.8567),
  _OutCity('Mumbai', 19.0760, 72.8777),
  _OutCity('Another city'),
];

/// One-way or return: a large selectable card.
class _TripTypeCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final bool selected;
  final VoidCallback? onTap;
  const _TripTypeCard({super.key, required this.icon, required this.title, required this.subtitle, required this.selected, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final enabled = onTap != null;
    return Semantics(
      button: true,
      selected: selected,
      enabled: enabled,
      child: Material(
        color: selected ? colors.cta.withValues(alpha: 0.10) : colors.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: BorderSide(color: selected ? colors.cta : colors.border, width: selected ? 1.5 : 1),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(VaayuSpacing.md),
            child: Row(children: [
              Icon(icon, color: enabled ? (selected ? colors.cta : colors.primary) : colors.textTertiary),
              const SizedBox(width: VaayuSpacing.md),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(title, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: enabled ? colors.textPrimary : colors.textTertiary)),
                  const SizedBox(height: 2),
                  Text(subtitle, style: TextStyle(fontSize: 12, color: colors.textSecondary)),
                ]),
              ),
              if (selected) Icon(Icons.check_circle, color: colors.cta),
            ]),
          ),
        ),
      ),
    );
  }
}

/// A clock over "Book later" in a small outlined box, placed beside pickup and drop (Home and Send).
/// [chosen] is the picked day and time, shown in place of "Book later".
class BookLaterBox extends StatelessWidget {
  final String? chosen;
  final VoidCallback onTap;
  const BookLaterBox({super.key, this.chosen, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final on = chosen != null;
    return Material(
      color: on ? colors.primary.withValues(alpha: 0.08) : Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(VaayuRadius.md),
        side: BorderSide(color: on ? colors.primary : colors.textPrimary.withValues(alpha: 0.55), width: on ? 1.5 : 1),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(VaayuRadius.md),
        onTap: onTap,
        child: SizedBox(
          width: 84,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 6),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(Icons.access_time, size: 22, color: on ? colors.primary : colors.textPrimary),
                const SizedBox(height: 6),
                Text(
                  chosen ?? tr('Book later'),
                  key: const ValueKey('book_later_box_label'),
                  textAlign: TextAlign.center,
                  maxLines: 2,
                  style: TextStyle(fontSize: 12, fontWeight: on ? FontWeight.w700 : FontWeight.w500, color: on ? colors.primary : colors.textPrimary),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
