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

  const CustomerHomeFresh({
    super.key,
    required this.controller,
    required this.link,
    required this.onStart,
    required this.onResume,
    required this.onDiscard,
    required this.onOpenForMe,
    this.onOpenBusiness,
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

  static const _navy = Color(0xFF082346);
  static const _orange = Color(0xFFFE8006);
  static const _deepOrange = Color(0xFFB05804);
  static const _cloud = Color(0xFFF2F5FA);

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
    final top = MediaQuery.of(context).padding.top;
    return Scaffold(
      backgroundColor: _cloud,
      body: StreamBuilder<ViewState<LocalTripProjection>>(
        stream: widget.controller.activeTripStream,
        initialData: widget.controller.activeTripState,
        builder: (context, tripSnap) {
          final trip = (tripSnap.data ?? widget.controller.activeTripState).data;
          final live = trip != null && trip.tripId.isNotEmpty;
          return ValueListenableBuilder<BookingDraft?>(
            valueListenable: widget.link.draft,
            builder: (context, draft, _) {
              return ListView(
                key: const ValueKey('customer_home_fresh'),
                padding: EdgeInsets.zero,
                children: [
                  // 1. Navy header with the greeting and the search card.
                  // The navy band stops half-way down the search card, so the card sits on its edge
                  // while staying inside the layout (taps on its lower half still land).
                  Stack(
                    children: [
                      Positioned(
                        left: 0, right: 0, top: 0, bottom: 58,
                        child: Container(
                          decoration: const BoxDecoration(
                            color: _navy,
                            borderRadius: BorderRadius.vertical(bottom: Radius.circular(28)),
                          ),
                        ),
                      ),
                      Padding(
                        padding: EdgeInsets.fromLTRB(20, top + 18, 20, 0),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(children: [
                              Expanded(
                                child: Text(
                                  _first.isEmpty ? _greeting : '$_greeting, $_first',
                                  key: const ValueKey('fresh_greeting'),
                                  style: const TextStyle(color: Colors.white70, fontSize: 14, fontWeight: FontWeight.w500),
                                ),
                              ),
                              _HeaderChip(icon: Icons.inventory_2_outlined, label: tr('For me'), onTap: widget.onOpenForMe, keyName: 'fresh_for_me'),
                              if (widget.onOpenBusiness != null) ...[
                                const SizedBox(width: 8),
                                _HeaderChip(icon: Icons.business_center_outlined, label: tr('Business'), onTap: widget.onOpenBusiness!, keyName: 'fresh_business'),
                              ],
                            ]),
                            const SizedBox(height: 8),
                            Text(
                              live ? 'Your delivery is on its way' : 'What are we moving today?',
                              style: const TextStyle(color: Colors.white, fontFamily: 'Montserrat', fontSize: 24, height: 1.2, fontWeight: FontWeight.w800),
                            ),
                            const SizedBox(height: 18),
                            if (live) _LiveCard(onTap: widget.onResume) else _WhereCard(draft: draft, onStart: widget.onStart),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),

                  // 2. A paused order, to continue or swipe away.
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
                    // 3. Vehicles to swipe through.
                    _SectionTitle(title: 'Send with', action: 'All vehicles', onAction: () => widget.onStart(BookingStart.otherVehicles)),
                    SizedBox(
                      height: 156,
                      child: ListView(
                        key: const ValueKey('fresh_vehicles'),
                        scrollDirection: Axis.horizontal,
                        padding: const EdgeInsets.symmetric(horizontal: 16),
                        children: [
                          _VehicleTile(emoji: '🛵', name: 'Bike', note: 'Parcels and documents', onTap: () => widget.onStart(BookingStart.bike), keyName: 'fresh_vehicle_bike'),
                          _VehicleTile(emoji: '🛺', name: 'Auto', note: 'Shop stock, cartons', onTap: () => widget.onStart(BookingStart.auto), keyName: 'fresh_vehicle_auto'),
                          _VehicleTile(emoji: '🚚', name: 'Tata Ace', note: 'Furniture, small moves', onTap: () => widget.onStart(BookingStart.otherVehicles), keyName: 'fresh_vehicle_ace'),
                          _VehicleTile(emoji: '🛻', name: 'Pickups', note: '8 ft and 9 ft loads', onTap: () => widget.onStart(BookingStart.otherVehicles), keyName: 'fresh_vehicle_pickup'),
                          _VehicleTile(emoji: '🚛', name: 'Trucks', note: '14 ft and 17 ft', onTap: () => widget.onStart(BookingStart.otherVehicles), keyName: 'fresh_vehicle_truck'),
                        ],
                      ),
                    ),
                    const SizedBox(height: 20),

                    // 4. Two services.
                    const _SectionTitle(title: 'Services'),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      child: IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                        Expanded(child: _ServiceTile(
                          key: const ValueKey('landing_house_shifting'),
                          emoji: '🏠',
                          title: 'House shifting',
                          note: '14 ft truck with a loading helper',
                          dark: true,
                          onTap: () => widget.onStart(BookingStart.houseShifting),
                        )),
                        const SizedBox(width: 12),
                        Expanded(child: _ServiceTile(
                          key: const ValueKey('landing_outstation'),
                          emoji: '🛣️',
                          title: 'Outstation',
                          note: 'Out of Hyderabad, Tata Ace and bigger',
                          onTap: () => widget.onStart(BookingStart.outstation),
                        )),
                      ])),
                    ),
                    const SizedBox(height: 20),
                  ],

                  // 5. Free vehicles around.
                  if (_me != null) ...[
                    _SectionTitle(title: 'Near you', trailing: _nearby.isEmpty ? null : '${_nearby.length} free nearby'),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(20),
                        child: VaayuTripMap(key: const ValueKey('landing_map'), me: _me, nearby: _nearby, height: 180),
                      ),
                    ),
                    const SizedBox(height: 20),
                  ],

                  // 6. The two codes, folded by default.
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                    child: Material(
                      color: Colors.white,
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
                                child: const Icon(Icons.verified_user_outlined, color: _deepOrange),
                              ),
                              const SizedBox(width: 12),
                              Expanded(child: Text('Two codes keep every delivery safe', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15, color: colors.textPrimary))),
                              Icon(_codesOpen ? Icons.expand_less : Icons.expand_more, color: colors.textSecondary),
                            ]),
                            if (_codesOpen) ...[
                              const SizedBox(height: 12),
                              const _CodeLine(n: '1', text: 'Give the driver your pickup code when the goods are loaded.'),
                              const SizedBox(height: 8),
                              const _CodeLine(n: '2', text: 'The receiver gives the delivery code at the door.'),
                            ],
                          ]),
                        ),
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
      color: Colors.white,
      elevation: 6,
      shadowColor: const Color(0x33082346),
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
                    dot: Container(width: 12, height: 12, decoration: const BoxDecoration(color: Color(0xFF082346), shape: BoxShape.circle)),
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
      color: Colors.white,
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
              child: const Icon(Icons.local_shipping, color: Color(0xFF082346)),
            ),
            const SizedBox(width: 14),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(tr('Track order'), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17, color: Color(0xFF082346))),
              const SizedBox(height: 2),
              Text(tr('Your delivery is on its way'), style: const TextStyle(fontSize: 13, color: Color(0xFF5A6A82))),
            ])),
            const Icon(Icons.chevron_right, color: Color(0xFF082346)),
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
      color: Colors.white,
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
              Text(tr('Continue your order'), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: Color(0xFF082346))),
              const SizedBox(height: 2),
              Text(route, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, color: Color(0xFF5A6A82))),
              Text('${tr('Next')}: ${tr(draft.step)}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, color: Color(0xFF5A6A82))),
            ])),
            const Icon(Icons.chevron_right, color: Color(0xFF082346)),
          ]),
        ),
      ),
    );
  }
}

class _HeaderChip extends StatelessWidget {
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final String keyName;
  const _HeaderChip({required this.icon, required this.label, required this.onTap, required this.keyName});

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Colors.white.withValues(alpha: 0.1),
      borderRadius: BorderRadius.circular(999),
      child: InkWell(
        key: ValueKey(keyName),
        borderRadius: BorderRadius.circular(999),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Icon(icon, size: 16, color: const Color(0xFFFE8006)),
            const SizedBox(width: 6),
            Text(label, style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w600)),
          ]),
        ),
      ),
    );
  }
}

class _SectionTitle extends StatelessWidget {
  final String title;
  final String? action;
  final VoidCallback? onAction;
  final String? trailing;
  const _SectionTitle({required this.title, this.action, this.onAction, this.trailing});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 0, 12, 10),
      child: Row(children: [
        Expanded(child: Text(title, style: const TextStyle(fontFamily: 'Montserrat', fontSize: 18, fontWeight: FontWeight.w700, color: Color(0xFF082346)))),
        if (trailing != null) Padding(padding: const EdgeInsets.only(right: 8), child: Text(trailing!, style: const TextStyle(fontSize: 13, color: Color(0xFF5A6A82)))),
        if (action != null) TextButton(onPressed: onAction, child: Text(action!, style: const TextStyle(color: Color(0xFFB05804), fontWeight: FontWeight.w700))),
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
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
        child: InkWell(
          key: ValueKey(keyName),
          borderRadius: BorderRadius.circular(18),
          onTap: onTap,
          child: SizedBox(
            width: 120,
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Container(
                  width: 44, height: 44,
                  decoration: BoxDecoration(color: const Color(0xFFF2F5FA), borderRadius: BorderRadius.circular(12)),
                  alignment: Alignment.center,
                  child: Text(emoji, style: const TextStyle(fontSize: 24)),
                ),
                const Spacer(),
                Text(name, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14, color: Color(0xFF082346))),
                Text(note, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11, height: 1.25, color: Color(0xFF5A6A82))),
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
    final fg = dark ? Colors.white : const Color(0xFF082346);
    final sub = dark ? Colors.white70 : const Color(0xFF5A6A82);
    return Material(
      color: dark ? const Color(0xFF082346) : Colors.white,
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
              Text(title, style: TextStyle(fontFamily: 'Montserrat', fontWeight: FontWeight.w800, fontSize: 16, color: fg)),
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
        child: Text(n, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12, color: Color(0xFF082346))),
      ),
      const SizedBox(width: 10),
      Expanded(child: Text(text, style: const TextStyle(fontSize: 14, height: 1.35, color: Color(0xFF082346)))),
    ]);
  }
}

