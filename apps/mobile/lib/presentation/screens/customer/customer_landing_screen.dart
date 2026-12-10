import 'dart:io' show Platform;

import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import '../../../core/i18n/app_language.dart';
import '../../../core/projection/local_trip_projection.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/maps/geo.dart';
import '../../../domain/maps/map_service.dart';
import '../../../domain/maps/live_eta.dart';
import '../../common/widgets/vaayu_card.dart';
import '../../common/widgets/vaayu_map.dart';
import '../../state/customer_trip_controller.dart';
import '../../state/view_state.dart';
import 'customer_booking_sheet.dart';

/// The first page of the customer app. Starting an order here moves to the Send tab;
/// an order left half-way is shown here to continue, or swiped away to delete it.
class CustomerLandingScreen extends StatefulWidget {
  final CustomerTripController controller;
  final BookingLink link;

  /// Open the Send tab and start the order this way.
  final void Function(BookingStart start) onStart;

  /// Open the Send tab where the order (or live delivery) is.
  final VoidCallback onResume;

  /// Delete the paused order.
  final VoidCallback onDiscard;
  final VoidCallback onOpenForMe;

  const CustomerLandingScreen({
    super.key,
    required this.controller,
    required this.link,
    required this.onStart,
    required this.onResume,
    required this.onDiscard,
    required this.onOpenForMe,
  });

  @override
  State<CustomerLandingScreen> createState() => _CustomerLandingScreenState();
}

class _CustomerLandingScreenState extends State<CustomerLandingScreen> {
  static final bool _inWidgetTest = Platform.environment.containsKey('FLUTTER_TEST');
  GeoPoint? _me;
  List<NearbyVehicle> _nearby = const [];

  @override
  void initState() {
    super.initState();
    if (!_inWidgetTest) {
      MapService.myPosition().then((p) {
        if (!mounted) return;
        setState(() => _me = p);
        // The free vehicles around also frame the map at a sensible zoom, as on the Send screen.
        widget.controller.nearbyVehicles(p.$1, p.$2).then((list) {
          if (mounted) setState(() => _nearby = list);
        }).catchError((_) {});
      }).catchError((_) {});
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    return Scaffold(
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
                key: const ValueKey('customer_landing'),
                padding: const EdgeInsets.fromLTRB(VaayuSpacing.md, VaayuSpacing.md, VaayuSpacing.md, VaayuSpacing.md),
                children: [
                  Text('Where to?', style: Theme.of(context).textTheme.headlineMedium),
                  const SizedBox(height: VaayuSpacing.md),
                  if (live) ...[
                    _ResumeCard(
                      key: const ValueKey('landing_live_trip'),
                      icon: Icons.local_shipping_outlined,
                      title: 'Your delivery is on its way',
                      subtitle: 'Tap to track it',
                      onTap: widget.onResume,
                    ),
                    const SizedBox(height: VaayuSpacing.md),
                  ] else if (draft != null) ...[
                    Dismissible(
                      key: const ValueKey('paused_order'),
                      direction: DismissDirection.horizontal,
                      background: _deleteBackground(colors, Alignment.centerLeft),
                      secondaryBackground: _deleteBackground(colors, Alignment.centerRight),
                      onDismissed: (_) {
                        // Gone from the list at once; the booking behind it is thrown away by the shell.
                        widget.link.draft.value = null;
                        widget.onDiscard();
                      },
                      child: _ResumeCard(
                        icon: Icons.pending_actions_outlined,
                        title: 'Continue your order',
                        subtitle: _draftSummary(draft),
                        tag: draft.kind,
                        onTap: widget.onResume,
                      ),
                    ),
                    const SizedBox(height: VaayuSpacing.xs),
                    Text('Swipe left or right to delete it.', style: TextStyle(fontSize: 12, color: colors.textSecondary)),
                    const SizedBox(height: VaayuSpacing.md),
                  ],
                  if (!live) ...[
                    VaayuCard(
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Column(children: [
                            const SizedBox(height: 2),
                            Icon(Icons.trip_origin, color: colors.primary, size: 18),
                            Container(width: 2, height: 34, color: colors.border),
                            Icon(Icons.location_on, color: colors.primary, size: 18),
                          ]),
                          const SizedBox(width: VaayuSpacing.md),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                BookingAddressRow(
                                  key: const ValueKey('landing_pickup'),
                                  label: tr('Pickup'),
                                  value: draft?.pickup,
                                  placeholder: 'Where should the driver collect the parcel?',
                                  onTap: () => widget.onStart(BookingStart.pickup),
                                ),
                                Divider(height: VaayuSpacing.sm * 1.5, thickness: 1, color: colors.divider),
                                BookingAddressRow(
                                  key: const ValueKey('landing_drop'),
                                  label: tr('Drop'),
                                  value: draft?.drop,
                                  placeholder: 'Where should it be delivered?',
                                  onTap: () => widget.onStart(BookingStart.drop),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                    if (_me != null) ...[
                      const SizedBox(height: VaayuSpacing.md),
                      VaayuTripMap(key: const ValueKey('landing_map'), me: _me, nearby: _nearby, height: 200),
                    ],
                    const SizedBox(height: VaayuSpacing.lg),
                    Text('Services', key: const ValueKey('landing_services_title'), style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
                    const SizedBox(height: VaayuSpacing.sm),
                    IntrinsicHeight(
                      child: Row(
                        key: const ValueKey('landing_quick_options'),
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          QuickOptionTile(key: const ValueKey('landing_book_later'), icon: Icons.schedule, label: tr('Book later'), selected: false, compact: true, onTap: () => widget.onStart(BookingStart.later)),
                          QuickOptionTile(key: const ValueKey('landing_outstation'), icon: Icons.route_outlined, label: tr('Outstation'), selected: false, compact: true, onTap: () => widget.onStart(BookingStart.outstation)),
                          QuickOptionTile(key: const ValueKey('landing_bike'), icon: Icons.two_wheeler, label: tr('Bike'), selected: false, compact: true, onTap: () => widget.onStart(BookingStart.bike)),
                          QuickOptionTile(key: const ValueKey('landing_auto'), icon: Icons.electric_rickshaw, label: tr('Auto'), selected: false, compact: true, onTap: () => widget.onStart(BookingStart.auto)),
                          QuickOptionTile(key: const ValueKey('landing_other_vehicles'), icon: Icons.local_shipping_outlined, label: tr('Other vehicles'), selected: false, compact: true, onTap: () => widget.onStart(BookingStart.otherVehicles)),
                        ],
                      ),
                    ),
                    const SizedBox(height: VaayuSpacing.sm),
                  ],
                  Row(
                    key: const ValueKey('landing_more_options'),
                    children: [
                      QuickOptionTile(key: const ValueKey('landing_for_me'), icon: Icons.move_to_inbox_outlined, label: tr('For me'), selected: false, compact: true, onTap: widget.onOpenForMe),
                      // Same width as the service tiles above.
                      const Spacer(),
                      const Spacer(),
                      const Spacer(),
                      const Spacer(),
                    ],
                  ),
                ],
              );
            },
          );
        },
      ),
    );
  }

  String _draftSummary(BookingDraft d) {
    final from = d.pickup == null ? null : _short(d.pickup!);
    final to = d.drop == null ? null : _short(d.drop!);
    final route = from != null && to != null ? '$from → $to' : (from ?? to);
    return route == null ? tr(d.step) : '$route\n${tr('Next')}: ${tr(d.step)}';
  }

  static String _short(String address) => address.split(',').first.trim();

  Widget _deleteBackground(dynamic colors, Alignment align) {
    return Container(
      alignment: align,
      padding: const EdgeInsets.symmetric(horizontal: VaayuSpacing.lg),
      decoration: BoxDecoration(color: colors.danger, borderRadius: BorderRadius.circular(12)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(Icons.delete_outline, color: Colors.white),
          const SizedBox(width: 6),
          Text(tr('Delete'), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
        ],
      ),
    );
  }
}

class _ResumeCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final String? tag;
  final VoidCallback onTap;
  const _ResumeCard({super.key, required this.icon, required this.title, required this.subtitle, required this.onTap, this.tag});

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    return Material(
      color: colors.cta.withValues(alpha: 0.08),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: colors.cta, width: 1.2)),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(VaayuSpacing.md),
          child: Row(
            children: [
              Icon(icon, color: colors.cta, size: 28),
              const SizedBox(width: VaayuSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(children: [
                      Flexible(child: Text(title, style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15, color: colors.textPrimary))),
                      if (tag != null) ...[
                        const SizedBox(width: 6),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(color: colors.cta, borderRadius: BorderRadius.circular(6)),
                          child: Text(tag!, style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w700)),
                        ),
                      ],
                    ]),
                    const SizedBox(height: 2),
                    Text(subtitle, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, color: colors.textSecondary)),
                  ],
                ),
              ),
              Icon(Icons.chevron_right, color: colors.cta),
            ],
          ),
        ),
      ),
    );
  }
}
