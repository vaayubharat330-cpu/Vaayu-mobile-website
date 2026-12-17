import 'dart:io' show Platform;

import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import '../../../core/i18n/app_language.dart';
import '../../../core/projection/local_trip_projection.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_colors.dart';
import '../../../domain/maps/geo.dart';
import '../../../domain/maps/map_service.dart';
import '../../../domain/maps/live_eta.dart';
import '../../common/widgets/vaayu_map.dart';
import '../../state/customer_trip_controller.dart';
import '../../state/view_state.dart';
import 'customer_booking_sheet.dart';

/// The new customer Home (Brand Guidelines v1.0).
///
/// A navy header with a greeting, then one "Where is it going?" card that overlaps it (pickup, drop and
/// Book later), what is on the go (a paused order or a live delivery), vehicles to swipe through, two
/// services, the map of free vehicles around, and how the two codes keep a delivery safe.
/// Same callbacks as the classic Home, so the booking flow behind it is unchanged.
class CustomerHomeFresh extends StatefulWidget {
  final CustomerTripController controller;
  final BookingLink link;
  final String? name;
  final void Function(BookingStart start) onStart;
  final VoidCallback onResume;
  final VoidCallback onDiscard;
  final VoidCallback onOpenForMe;
  /// Shown as a "Business" chip in the header when the account also has a business.
  final VoidCallback? onOpenBusiness;

  /// Opens the Vaayu assistant (chat button over the map).
  final VoidCallback? onOpenAssistant;

  const CustomerHomeFresh({
    super.key,
    required this.controller,
    required this.link,
    required this.onStart,
    required this.onResume,
    required this.onDiscard,
    required this.onOpenForMe,
    this.onOpenBusiness,
    this.onOpenAssistant,
    this.name,
  });

  @override
  State<CustomerHomeFresh> createState() => _CustomerHomeFreshState();
}

class _CustomerHomeFreshState extends State<CustomerHomeFresh> {
  static final bool _inWidgetTest = Platform.environment.containsKey('FLUTTER_TEST');
  GeoPoint? _me;
  List<NearbyVehicle> _nearby = const [];
  bool _codesOpen = false;

  static const _orange = Color(0xFFFE8006);

  /// How much of the screen the sheet covers when the app opens: enough to show the search card
  /// and the vehicle row, leaving the rest to the map.
  static const double _sheetStart = 0.5;

  @override
  void initState() {
    super.initState();
    if (!_inWidgetTest) {
      MapService.myPosition().then((p) {
        if (!mounted) return;
        setState(() => _me = p);
        widget.controller.nearbyVehicles(p.$1, p.$2).then((list) {
          if (mounted) setState(() => _nearby = list);
        }).catchError((_) {});
      }).catchError((_) {});
    }
  }

  String get _greeting {
    final h = DateTime.now().toUtc().add(const Duration(hours: 5, minutes: 30)).hour;
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  }

  String get _first {
    final n = (widget.name ?? '').trim();
    return n.isEmpty ? '' : n.split(RegExp(r'\s+')).first;
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final media = MediaQuery.of(context);
    final top = media.padding.top;
    return Scaffold(
      backgroundColor: context.vc.background,
      body: StreamBuilder<ViewState<LocalTripProjection>>(
        stream: widget.controller.activeTripStream,
        initialData: widget.controller.activeTripState,
        builder: (context, tripSnap) {
          final trip = (tripSnap.data ?? widget.controller.activeTripState).data;
          // A cancelled or finished order is not "on its way": the Send tab still shows it until it is dismissed.
          final live = trip != null && trip.tripId.isNotEmpty && !const {'DELIVERED', 'COMPLETED', 'CANCELLED', 'FAILED'}.contains(trip.status.toUpperCase());
          return ValueListenableBuilder<BookingDraft?>(
            valueListenable: widget.link.draft,
            builder: (context, draft, _) {
              return Stack(
                key: const ValueKey('customer_home_fresh'),
                children: [
                  // 1. The map fills the screen as soon as the app opens.
                  Positioned.fill(
                    child: _inWidgetTest
                        ? const ColoredBox(key: ValueKey('landing_map'), color: Color(0xFFE6ECF3))
                        : LayoutBuilder(
                            // Your position sits in the middle of the part of the map between the top
                            // buttons and the sheet.
                            builder: (context, box) => VaayuTripMap(
                              key: const ValueKey('landing_map'),
                              me: _me,
                              nearby: _nearby,
                              height: double.infinity,
                              radius: 0,
                              centerOnMe: true,
                              overlay: EdgeInsets.only(top: top + 40, bottom: box.maxHeight * _sheetStart - 20),
                            ),
                          ),
                  ),

                  // 2. Floating controls over the map.
                  Positioned(
                    left: 14,
                    right: 14,
                    top: top + 10,
                    child: Row(children: [
                      Expanded(
                        child: Align(
                          alignment: Alignment.centerLeft,
                          child: _FloatPill(
                            child: Row(mainAxisSize: MainAxisSize.min, children: [
                              Container(
                                width: 30, height: 30,
                                alignment: Alignment.center,
                                decoration: BoxDecoration(color: context.vc.isDarkSurface ? context.vc.surfaceElevated : const Color(0xFF082346), shape: BoxShape.circle),
                                child: Text(_first.isEmpty ? 'V' : _first[0].toUpperCase(),
                                    style: const TextStyle(color: _orange, fontWeight: FontWeight.w800, fontSize: 14)),
                              ),
                              const SizedBox(width: 8),
                              Flexible(
                                child: Text(
                                  _first.isEmpty ? _greeting : '$_greeting, $_first',
                                  key: const ValueKey('fresh_greeting'),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(color: context.vc.textPrimary, fontSize: 14, fontWeight: FontWeight.w700),
                                ),
                              ),
                              const SizedBox(width: 6),
                            ]),
                          ),
                        ),
                      ),
                      if (widget.onOpenAssistant != null) ...[
                        const SizedBox(width: 8),
                        _FloatPill(
                          keyName: 'fresh_assistant',
                          onTap: widget.onOpenAssistant,
                          tooltip: tr('Vaayu assistant'),
                          child: Icon(Icons.smart_toy_outlined, color: context.vc.textPrimary, size: 22),
                        ),
                      ],
                      const SizedBox(width: 8),
                      _FloatPill(
                        keyName: 'fresh_for_me',
                        onTap: widget.onOpenForMe,
                        tooltip: tr('Coming to me'),
                        child: Icon(Icons.move_to_inbox_outlined, color: context.vc.textPrimary, size: 22),
                      ),
                      if (widget.onOpenBusiness != null) ...[
                        const SizedBox(width: 8),
                        _FloatPill(
                          keyName: 'fresh_business',
                          onTap: widget.onOpenBusiness,
                          child: Row(mainAxisSize: MainAxisSize.min, children: [
                            Icon(Icons.business_center_outlined, color: context.vc.secondary, size: 18),
                            const SizedBox(width: 4),
                            Text(tr('Business'), style: TextStyle(color: context.vc.textPrimary, fontWeight: FontWeight.w700, fontSize: 13)),
                          ]),
                        ),
                      ],
                    ]),
                  ),

                  // 3. The sheet: small when the app opens so the map shows, drag it up for everything else.
                  DraggableScrollableSheet(
                    key: const ValueKey('fresh_sheet'),
                    initialChildSize: _sheetStart,
                    minChildSize: 0.3,
                    maxChildSize: 0.94,
                    snap: true,
                    snapSizes: const [_sheetStart],
                    builder: (context, scroll) => Container(
                      decoration: BoxDecoration(
                        color: context.vc.background,
                        borderRadius: const BorderRadius.vertical(top: Radius.circular(28)),
                        boxShadow: context.vc.isDarkSurface ? null : const [BoxShadow(color: Color(0x33082346), blurRadius: 24, offset: Offset(0, -4))],
                      ),
                      child: ListView(
                        controller: scroll,
                        padding: EdgeInsets.only(bottom: 24 + media.padding.bottom),
                        children: [
                          Center(
                            child: Container(
                              key: const ValueKey('fresh_sheet_handle'),
                              margin: const EdgeInsets.only(top: 10, bottom: 12),
                              width: 44, height: 5,
                              decoration: BoxDecoration(color: const Color(0xFFC9D2DF), borderRadius: BorderRadius.circular(3)),
                            ),
                          ),
                          Padding(
                            padding: const EdgeInsets.fromLTRB(20, 0, 20, 10),
                            child: Text(
                              live ? tr('Your delivery is on its way') : tr('What are we moving today?'),
                              style: TextStyle(color: context.vc.textPrimary, fontFamily: 'Montserrat', fontVariations: const [FontVariation('wght', 800.0)],  fontSize: 22, height: 1.2, fontWeight: FontWeight.w800),
                            ),
                          ),
                          Padding(
                            padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                            child: live ? _LiveCard(onTap: widget.onResume) : _WhereCard(draft: draft, onStart: widget.onStart),
                          ),

                          // A paused order, to continue or swipe away.
                          if (!live && draft != null)
                            Padding(
                              padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                              child: Dismissible(
                                key: const ValueKey('paused_order'),
                                direction: DismissDirection.horizontal,
                                background: _deleteBg(colors, Alignment.centerLeft),
                                secondaryBackground: _deleteBg(colors, Alignment.centerRight),
                                onDismissed: (_) {
                                  widget.link.draft.value = null;
                                  widget.onDiscard();
                                },
                                child: _ContinueCard(draft: draft, onTap: widget.onResume),
                              ),
                            ),

                          if (!live) ...[
                            _SectionTitle(title: tr('Send with'), action: tr('All vehicles'), onAction: () => widget.onStart(BookingStart.otherVehicles)),
                            SizedBox(
                              height: 112,
                              child: ListView(
                                key: const ValueKey('fresh_vehicles'),
                                scrollDirection: Axis.horizontal,
                                padding: const EdgeInsets.symmetric(horizontal: 16),
                                children: [
                                  _VehicleTile(emoji: '🛵', name: tr('Bike'), note: tr('Parcels, documents'), onTap: () => widget.onStart(BookingStart.bike), keyName: 'fresh_vehicle_bike'),
                                  _VehicleTile(emoji: '🛺', name: tr('Auto'), note: tr('Shop stock'), onTap: () => widget.onStart(BookingStart.auto), keyName: 'fresh_vehicle_auto'),
                                  _VehicleTile(emoji: '🚚', name: 'Tata Ace', note: tr('Small moves'), onTap: () => widget.onStart(BookingStart.otherVehicles), keyName: 'fresh_vehicle_ace'),
                                  _VehicleTile(emoji: '🛻', name: tr('Pickups'), note: tr('8 ft and 9 ft'), onTap: () => widget.onStart(BookingStart.otherVehicles), keyName: 'fresh_vehicle_pickup'),
                                  _VehicleTile(emoji: '🚛', name: tr('Trucks'), note: tr('14 ft and 17 ft'), onTap: () => widget.onStart(BookingStart.otherVehicles), keyName: 'fresh_vehicle_truck'),
                                ],
                              ),
                            ),
                            const SizedBox(height: 20),
                            _SectionTitle(title: tr('Services')),
                            Padding(
                              padding: const EdgeInsets.symmetric(horizontal: 16),
                              child: IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                                Expanded(child: _ServiceTile(
                                  key: const ValueKey('landing_house_shifting'),
                                  emoji: '🏠',
                                  title: tr('House shifting'),
                                  note: tr('14 ft truck with a loading helper'),
                                  dark: true,
                                  onTap: () => widget.onStart(BookingStart.houseShifting),
                                )),
                                const SizedBox(width: 12),
                                Expanded(child: _ServiceTile(
                                  key: const ValueKey('landing_outstation'),
                                  emoji: '🛣️',
                                  title: tr('Outstation'),
                                  note: tr('Out of Hyderabad, Tata Ace and bigger'),
                                  onTap: () => widget.onStart(BookingStart.outstation),
                                )),
                              ])),
                            ),
                            const SizedBox(height: 20),
                          ],

                          // The two codes, folded by default.
                          Padding(
                            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                            child: Material(
                              color: context.vc.surface,
                              borderRadius: BorderRadius.circular(18),
                              child: InkWell(
                                key: const ValueKey('fresh_codes'),
                                borderRadius: BorderRadius.circular(18),
                                onTap: () => setState(() => _codesOpen = !_codesOpen),
                                child: Padding(
                                  padding: const EdgeInsets.all(16),
                                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                    Row(children: [
                                      Container(
                                        width: 40, height: 40,
                                        decoration: BoxDecoration(color: _orange.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(12)),
                                        child: Icon(Icons.verified_user_outlined, color: context.vc.secondary),
                                      ),
                                      const SizedBox(width: 12),
                                      Expanded(child: Text(tr('Two codes keep every delivery safe'), style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15, color: colors.textPrimary))),
                                      Icon(_codesOpen ? Icons.expand_less : Icons.expand_more, color: colors.textSecondary),
                                    ]),
                                    if (_codesOpen) ...[
                                      const SizedBox(height: 12),
                                      _CodeLine(n: '1', text: tr('Give the driver your pickup code when the goods are loaded.')),
                                      const SizedBox(height: 8),
                                      _CodeLine(n: '2', text: tr('The receiver gives the delivery code at the door.')),
                                    ],
                                  ]),
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              );
            },
          );
        },
      ),
    );
  }

  Widget _deleteBg(VaayuColors colors, Alignment align) => Container(
        alignment: align,
        padding: const EdgeInsets.symmetric(horizontal: 20),
        decoration: BoxDecoration(color: colors.danger, borderRadius: BorderRadius.circular(18)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          const Icon(Icons.delete_outline, color: Colors.white),
          const SizedBox(width: 6),
          Text(tr('Delete'), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
        ]),
      );
}

/// The overlapping search card: pickup and drop on the left, the Book later box on the right.
class _WhereCard extends StatelessWidget {
  final BookingDraft? draft;
  final void Function(BookingStart start) onStart;
  const _WhereCard({required this.draft, required this.onStart});

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    Widget row({required Key key, required Widget dot, required String label, required String? value, required String hint, required VoidCallback onTap}) {
      return InkWell(
        key: key,
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Row(children: [
            SizedBox(width: 22, child: Center(child: dot)),
            const SizedBox(width: 10),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(tr(label), style: TextStyle(fontSize: 12, color: colors.textSecondary, fontWeight: FontWeight.w600)),
                const SizedBox(height: 2),
                Text(
                  value ?? hint,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 15, fontWeight: value == null ? FontWeight.w400 : FontWeight.w700, color: value == null ? colors.textSecondary : colors.textPrimary),
                ),
              ]),
            ),
          ]),
        ),
      );
    }

    return Material(
      color: context.vc.surface,
      elevation: 2,
      shadowColor: const Color(0x22082346),
      borderRadius: BorderRadius.circular(22),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 8, 10, 8),
        child: IntrinsicHeight(
          child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Expanded(
              child: Stack(children: [
                // dashed line between the two dots
                Positioned(left: 10, top: 34, bottom: 34, child: Container(width: 2, color: const Color(0x331B3A66))),
                Column(mainAxisSize: MainAxisSize.min, children: [
                  row(
                    key: const ValueKey('landing_pickup'),
                    dot: Container(width: 12, height: 12, decoration: BoxDecoration(color: context.vc.primary, shape: BoxShape.circle)),
                    label: 'Pickup', value: draft?.pickup, hint: 'Where should we pick up?',
                    onTap: () => onStart(BookingStart.pickup),
                  ),
                  Divider(height: 1, indent: 32, color: colors.divider),
                  row(
                    key: const ValueKey('landing_drop'),
                    dot: Container(width: 12, height: 12, decoration: BoxDecoration(color: const Color(0xFFFE8006), borderRadius: BorderRadius.circular(3))),
                    label: 'Drop', value: draft?.drop, hint: 'Where is it going?',
                    onTap: () => onStart(BookingStart.drop),
                  ),
                ]),
              ]),
            ),
            const SizedBox(width: 8),
            Center(child: BookLaterBox(key: const ValueKey('landing_book_later'), onTap: () => onStart(BookingStart.later))),
          ]),
        ),
      ),
    );
  }
}

class _LiveCard extends StatelessWidget {
  final VoidCallback onTap;
  const _LiveCard({required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Material(
      key: const ValueKey('landing_live_trip'),
      color: context.vc.surface,
      elevation: 6,
      shadowColor: const Color(0x33082346),
      borderRadius: BorderRadius.circular(22),
      child: InkWell(
        borderRadius: BorderRadius.circular(22),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Row(children: [
            Container(
              width: 48, height: 48,
              decoration: BoxDecoration(color: const Color(0xFFFE8006), borderRadius: BorderRadius.circular(14)),
              child: Icon(Icons.local_shipping, color: context.vc.textPrimary),
            ),
            const SizedBox(width: 14),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(tr('Track order'), style: TextStyle(fontWeight: FontWeight.w800, fontSize: 17, color: context.vc.textPrimary)),
              const SizedBox(height: 2),
              Text(tr('Your delivery is on its way'), style: const TextStyle(fontSize: 13, color: Color(0xFF5A6A82))),
            ])),
            Icon(Icons.chevron_right, color: context.vc.textPrimary),
          ]),
        ),
      ),
    );
  }
}

class _ContinueCard extends StatelessWidget {
  final BookingDraft draft;
  final VoidCallback onTap;
  const _ContinueCard({required this.draft, required this.onTap});

  static String _short(String a) => a.split(',').first.trim();

  @override
  Widget build(BuildContext context) {
    final from = draft.pickup == null ? null : _short(draft.pickup!);
    final to = draft.drop == null ? null : _short(draft.drop!);
    final route = from != null && to != null ? '$from → $to' : (from ?? to ?? tr(draft.step));
    return Material(
      color: context.vc.surface,
      borderRadius: BorderRadius.circular(18),
      child: InkWell(
        borderRadius: BorderRadius.circular(18),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(borderRadius: BorderRadius.circular(18), border: Border.all(color: const Color(0xFFFE8006), width: 1.2)),
          child: Row(children: [
            const Icon(Icons.pending_actions_outlined, color: Color(0xFFB05804), size: 26),
            const SizedBox(width: 12),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(tr('Continue your order'), style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: context.vc.textPrimary)),
              const SizedBox(height: 2),
              Text(route, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, color: Color(0xFF5A6A82))),
              Text('${tr('Next')}: ${tr(draft.step)}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, color: Color(0xFF5A6A82))),
            ])),
            Icon(Icons.chevron_right, color: context.vc.textPrimary),
          ]),
        ),
      ),
    );
  }
}

/// A white (or navy) rounded pill floating over the map.
class _FloatPill extends StatelessWidget {
  final Widget child;
  final VoidCallback? onTap;
  final String? keyName;
  final String? tooltip;
  const _FloatPill({required this.child, this.onTap, this.keyName, this.tooltip});

  @override
  Widget build(BuildContext context) {
    final pill = Material(
      color: context.vc.surface,
      elevation: 4,
      shadowColor: const Color(0x40082346),
      borderRadius: BorderRadius.circular(999),
      child: InkWell(
        key: keyName == null ? null : ValueKey<String>(keyName!),
        borderRadius: BorderRadius.circular(999),
        onTap: onTap,
        child: Padding(padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8), child: child),
      ),
    );
    return tooltip == null ? pill : Tooltip(message: tooltip!, child: pill);
  }
}

class _SectionTitle extends StatelessWidget {
  final String title;
  final String? action;
  final VoidCallback? onAction;
  const _SectionTitle({required this.title, this.action, this.onAction});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 4, 12, 8),
      child: Row(children: [
        Expanded(child: Text(title, style: TextStyle(fontFamily: 'Montserrat', fontVariations: const [FontVariation('wght', 700.0)],  fontSize: 18, fontWeight: FontWeight.w700, color: context.vc.textPrimary))),
        if (action != null) TextButton(
            onPressed: onAction,
            style: TextButton.styleFrom(minimumSize: Size.zero, padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4), tapTargetSize: MaterialTapTargetSize.shrinkWrap),
            child: Text(action!, style: const TextStyle(color: Color(0xFFB05804), fontWeight: FontWeight.w700))),
      ]),
    );
  }
}

class _VehicleTile extends StatelessWidget {
  final String emoji;
  final String name;
  final String note;
  final VoidCallback onTap;
  final String keyName;
  const _VehicleTile({required this.emoji, required this.name, required this.note, required this.onTap, required this.keyName});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(right: 10),
      child: Material(
        color: context.vc.surface,
        borderRadius: BorderRadius.circular(18),
        child: InkWell(
          key: ValueKey(keyName),
          borderRadius: BorderRadius.circular(18),
          onTap: onTap,
          child: SizedBox(
            width: 120,
            child: Padding(
              padding: const EdgeInsets.all(10),
              // Picture, then the name and a short note right under it.
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Container(
                  width: 40, height: 40,
                  decoration: BoxDecoration(color: context.vc.background, borderRadius: BorderRadius.circular(12)),
                  alignment: Alignment.center,
                  child: Text(emoji, style: const TextStyle(fontSize: 22)),
                ),
                const SizedBox(height: 8),
                Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14, color: context.vc.textPrimary)),
                Text(note, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11, height: 1.25, color: Color(0xFF5A6A82))),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}

class _ServiceTile extends StatelessWidget {
  final String emoji;
  final String title;
  final String note;
  final bool dark;
  final VoidCallback onTap;
  const _ServiceTile({super.key, required this.emoji, required this.title, required this.note, required this.onTap, this.dark = false});

  @override
  Widget build(BuildContext context) {
    final fg = dark ? Colors.white : context.vc.textPrimary;
    final sub = dark ? Colors.white70 : context.vc.textSecondary;
    return Material(
      color: dark ? (context.vc.isDarkSurface ? context.vc.surfaceElevated : const Color(0xFF082346)) : context.vc.surface,
      borderRadius: BorderRadius.circular(20),
      child: InkWell(
        borderRadius: BorderRadius.circular(20),
        onTap: onTap,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 150),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
              Text(emoji, style: const TextStyle(fontSize: 30)),
              const SizedBox(height: 12),
              Text(title, style: TextStyle(fontFamily: 'Montserrat', fontVariations: const [FontVariation('wght', 800.0)],  fontWeight: FontWeight.w800, fontSize: 16, color: fg)),
              const SizedBox(height: 2),
              Text(note, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, height: 1.3, color: sub)),
              const SizedBox(height: 6),
              Row(children: [
                Text(tr('Book'), style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: dark ? const Color(0xFFFE8006) : const Color(0xFFB05804))),
                const SizedBox(width: 4),
                Icon(Icons.arrow_forward, size: 15, color: dark ? const Color(0xFFFE8006) : const Color(0xFFB05804)),
              ]),
            ]),
          ),
        ),
      ),
    );
  }
}

class _CodeLine extends StatelessWidget {
  final String n;
  final String text;
  const _CodeLine({required this.n, required this.text});

  @override
  Widget build(BuildContext context) {
    return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Container(
        width: 24, height: 24,
        alignment: Alignment.center,
        decoration: BoxDecoration(color: const Color(0xFFFE8006), borderRadius: BorderRadius.circular(7)),
        child: Text(n, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12, color: context.vc.textPrimary)),
      ),
      const SizedBox(width: 10),
      Expanded(child: Text(text, style: TextStyle(fontSize: 14, height: 1.35, color: context.vc.textPrimary))),
    ]);
  }
}

