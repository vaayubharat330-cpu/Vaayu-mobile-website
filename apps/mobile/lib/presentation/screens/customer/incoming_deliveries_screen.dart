import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import '../../../core/theme/vaayu_colors.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/customer/customer_models.dart';
import '../../common/widgets/status_badge.dart';
import '../../common/widgets/vaayu_card.dart';
import '../../state/customer_trip_controller.dart';

/// Parcels that other people are sending to the signed-in user's phone number.
///
/// The receiver uses this to follow the parcel and to read the DELIVERY CODE to the
/// driver at drop-off. The server only returns that code to the receiver; the sender
/// and the driver never see it. Receivers can view but not cancel or change a trip.
class IncomingDeliveriesScreen extends StatefulWidget {
  final CustomerTripController controller;

  const IncomingDeliveriesScreen({super.key, required this.controller});

  @override
  State<IncomingDeliveriesScreen> createState() => _IncomingDeliveriesScreenState();
}

class _IncomingDeliveriesScreenState extends State<IncomingDeliveriesScreen> {
  bool _showActive = true;
  bool _loading = true;
  String? _error;
  List<IncomingDelivery> _deliveries = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await widget.controller.loadIncomingDeliveries(activeOnly: _showActive);
      if (!mounted) return;
      setState(() {
        _deliveries = list;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString().replaceFirst('Exception: ', '');
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);

    return Scaffold(
      appBar: AppBar(title: const Text('Incoming deliveries')),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(VaayuSpacing.md),
            child: SegmentedButton<bool>(
              segments: const [
                ButtonSegment(value: true, label: FittedBox(fit: BoxFit.scaleDown, child: Text('On the way', maxLines: 1, softWrap: false))),
                ButtonSegment(value: false, label: FittedBox(fit: BoxFit.scaleDown, child: Text('Received', maxLines: 1, softWrap: false))),
              ],
              selected: {_showActive},
              onSelectionChanged: (sel) {
                setState(() => _showActive = sel.first);
                _load();
              },
            ),
          ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: _load,
              child: _buildBody(colors),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildBody(VaayuColors colors) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_error != null) {
      return ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(VaayuSpacing.lg),
        children: [
          Text(_error!, textAlign: TextAlign.center, style: TextStyle(color: colors.danger)),
          const SizedBox(height: VaayuSpacing.md),
          Center(child: TextButton(onPressed: _load, child: const Text('Try again'))),
        ],
      );
    }
    if (_deliveries.isEmpty) {
      return ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(VaayuSpacing.lg),
        children: [
          Icon(Icons.inventory_2_outlined, size: 48, color: colors.textSecondary),
          const SizedBox(height: VaayuSpacing.sm),
          Text(
            _showActive
                ? 'No parcels are on the way to you right now.'
                : 'No received parcels yet.',
            textAlign: TextAlign.center,
            style: TextStyle(color: colors.textSecondary),
          ),
          const SizedBox(height: VaayuSpacing.xs),
          Text(
            'Parcels show up here when a sender enters your mobile number as the receiver.',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 12, color: colors.textSecondary),
          ),
        ],
      );
    }
    return ListView.separated(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.all(VaayuSpacing.md),
      itemCount: _deliveries.length,
      separatorBuilder: (_, __) => const SizedBox(height: VaayuSpacing.md),
      itemBuilder: (context, i) => _IncomingDeliveryCard(delivery: _deliveries[i]),
    );
  }
}

class _IncomingDeliveryCard extends StatelessWidget {
  final IncomingDelivery delivery;

  const _IncomingDeliveryCard({required this.delivery});

  static String _statusLabel(String status) => switch (status.toUpperCase()) {
        'CREATED' || 'SEARCHING_DRIVER' => 'Finding a driver',
        'DRIVER_ASSIGNED' || 'DRIVER_ACCEPTED' => 'Driver assigned',
        'DRIVER_ARRIVING' => 'Driver going to pickup',
        'DRIVER_AT_PICKUP' => 'Driver at pickup',
        'PICKUP_CONFIRMED' || 'IN_TRANSIT' => 'On the way to you',
        'DRIVER_AT_DROPOFF' => 'Driver has arrived',
        'DELIVERED' => 'Delivered',
        'CANCELLED' => 'Cancelled by sender',
        'RETURNING_TO_SENDER' => 'Going back to the sender',
        'FAILED' => 'Not delivered',
        _ => status,
      };

  static StatusBadgeType _statusType(String status) => switch (status.toUpperCase()) {
        'DRIVER_AT_DROPOFF' => StatusBadgeType.warning,
        'CANCELLED' || 'FAILED' => StatusBadgeType.danger,
        'CREATED' || 'SEARCHING_DRIVER' => StatusBadgeType.connecting,
        _ => StatusBadgeType.online,
      };

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final atDoor = delivery.status.toUpperCase() == 'DRIVER_AT_DROPOFF';

    return VaayuCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  delivery.senderName != null ? 'From ${delivery.senderName}' : 'Incoming parcel',
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: colors.textPrimary),
                ),
              ),
              StatusBadge(label: _statusLabel(delivery.status), type: _statusType(delivery.status)),
            ],
          ),
          if (delivery.pickupAddress != null) ...[
            const SizedBox(height: VaayuSpacing.xs),
            Text('From: ${delivery.pickupAddress}', style: TextStyle(fontSize: 12, color: colors.textSecondary)),
          ],
          if (delivery.dropAddress != null)
            Text('To: ${delivery.dropAddress}', style: TextStyle(fontSize: 12, color: colors.textSecondary)),
          if (delivery.goodsCategory != null || delivery.vehicleName != null)
            Text(
              [delivery.goodsCategory, delivery.vehicleName].whereType<String>().join(' · '),
              style: TextStyle(fontSize: 12, color: colors.textSecondary),
            ),
          if (delivery.driverName != null) ...[
            const SizedBox(height: VaayuSpacing.sm),
            Text(
              [
                'Driver: ${delivery.driverName}',
                if (delivery.driverVehicleNumber != null) delivery.driverVehicleNumber!,
                if (delivery.driverPhone != null) delivery.driverPhone!,
              ].join(' · '),
              style: TextStyle(fontSize: 12, color: colors.textPrimary),
            ),
          ],
          if (delivery.isActive && delivery.deliveryOtp != null) ...[
            const SizedBox(height: VaayuSpacing.md),
            Semantics(
              label: 'Delivery code ${delivery.deliveryOtp}',
              child: Container(
                key: ValueKey('incoming_delivery_code_${delivery.id}'),
                padding: const EdgeInsets.all(VaayuSpacing.sm * 1.5),
                decoration: BoxDecoration(
                  color: colors.primary.withValues(alpha: atDoor ? 0.18 : 0.08),
                  borderRadius: VaayuRadius.lgBorder,
                  border: Border.all(color: colors.primary, width: atDoor ? 2 : 1),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        atDoor
                            ? 'The driver is here. Check the parcel, then give them this code.'
                            : 'Give this code to the driver only after you receive the parcel.',
                        style: TextStyle(fontSize: 12, color: colors.textPrimary),
                      ),
                    ),
                    const SizedBox(width: VaayuSpacing.sm),
                    Text(
                      delivery.deliveryOtp!,
                      style: TextStyle(
                        fontSize: 24,
                        fontWeight: FontWeight.w900,
                        letterSpacing: 4,
                        color: colors.primary,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
