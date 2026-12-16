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
          // A cancelled or finished order is not "on its way": the Send tab still shows it until it is dismissed.
          final live = trip != null && trip.tripId.isNotEmpty && !const {'DELIVERED', 'COMPLETED', 'CANCELLED', 'FAILED'}.contains(trip.status.toUpperCase());
          return ValueListenableBuilder<BookingDraft?>(
            valueListenable: widget.link.draft,
            builder: (context, draft, _) {
              return ListView(
                key: const ValueKey('customer_landing'),
                padding: const EdgeInsets.fromLTRB(VaayuSpacing.md, VaayuSpacing.md, VaayuSpacing.md, VaayuSpacing.md),
                children: [
                  Text('Where to?', style: Theme.of(context).textTheme.headlineMedium),
                  const SizedBox(height: VaayuSpacing.md),
                  if (!live) ...[
                    VaayuCard(
                      child: IntrinsicHeight(child: Row(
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
                          // Book later, on the right between pickup and drop.
                          const SizedBox(width: VaayuSpacing.sm),
                          Center(child: BookLaterBox(key: const ValueKey('landing_book_later'), onTap: () => widget.onStart(BookingStart.later))),
                        ],
                      )),
                    ),
                    if (_me != null) ...[
                      const SizedBox(height: VaayuSpacing.md),
                      VaayuTripMap(key: const ValueKey('landing_map'), me: _me, nearby: _nearby, height: 200),
                    ],
                  ],
                  const SizedBox(height: VaayuSpacing.lg),
                  // Two services, as on the website. Hidden while a delivery is live.
                  if (!live) ...[
                    Text('Services', key: const ValueKey('landing_services_title'), style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
                    const SizedBox(height: VaayuSpacing.sm),
                    _ServiceCard(
                      key: const ValueKey('landing_house_shifting'),
                      emoji: '🏠',
                      tag: 'PACKERS & MOVERS',
                      title: 'House & Office Relocation Shifting',
                      body: 'Complete 1-BHK, 2-BHK, 3-BHK home shifting with a loading helper & covered 14ft container truck.',
                      footer: 'Fixed Package Fare',
                      action: 'Book House Shifting',
                      onTap: () => widget.onStart(BookingStart.houseShifting),
                    ),
                    const SizedBox(height: VaayuSpacing.md),
                    _ServiceCard(
                      key: const ValueKey('landing_outstation'),
                      emoji: '🛣️',
                      tag: 'INTER-CITY LONG HAUL',
                      title: 'Outstation transport service',
                      body: 'Inter-city long haul transport (100+ km) across Telangana, Andhra Pradesh & PAN-India.',
                      footer: 'PAN-India Delivery',
                      action: 'Book Outstation',
                      onTap: () => widget.onStart(BookingStart.outstation),
                    ),
                  ],
                  const SizedBox(height: VaayuSpacing.lg),
                  if (live) ...[
                    _ResumeCard(
                      key: const ValueKey('landing_live_trip'),
                      icon: Icons.local_shipping_outlined,
                      title: 'Track order',
                      subtitle: 'Your delivery is on its way',
                      onTap: widget.onResume,
                    ),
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
                  ],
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
                    Text(title, style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15, color: colors.textPrimary)),
                    if (tag != null) ...[
                      const SizedBox(height: 4),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(color: colors.cta, borderRadius: BorderRadius.circular(6)),
                        child: Text(tag!, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w700)),
                      ),
                    ],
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

/// A service on the Home page: an icon, a tag, a title and a line about it, and a link to book it.
class _ServiceCard extends StatelessWidget {
  final String emoji;
  final String tag;
  final String title;
  final String body;
  final String footer;
  final String action;
  final VoidCallback onTap;

  const _ServiceCard({super.key, required this.emoji, required this.tag, required this.title, required this.body, required this.footer, required this.action, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final orange = colors.primary;
    return Material(
      color: Color.alphaBlend(orange.withValues(alpha: 0.06), colors.surfaceElevated),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(VaayuRadius.xl),
        side: BorderSide(color: orange.withValues(alpha: 0.45)),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(VaayuSpacing.md),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    width: 48,
                    height: 48,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(color: orange.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(14)),
                    child: Text(emoji, style: const TextStyle(fontSize: 26)),
                  ),
                  const Spacer(),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                    decoration: BoxDecoration(
                      color: orange.withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: orange.withValues(alpha: 0.4)),
                    ),
                    child: Text(tag, style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, letterSpacing: 0.4, color: orange)),
                  ),
                ],
              ),
              const SizedBox(height: VaayuSpacing.sm),
              Text(title, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: colors.textPrimary)),
              const SizedBox(height: 4),
              Text(body, style: TextStyle(fontSize: 13, height: 1.35, color: colors.textSecondary)),
              const SizedBox(height: VaayuSpacing.sm),
              Divider(height: 1, color: colors.divider),
              const SizedBox(height: VaayuSpacing.sm),
              Row(
                children: [
                  Expanded(child: Text(footer, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: orange))),
                  Text('$action →', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: colors.textPrimary)),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
