import 'dart:async';
import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

/// Free loading/unloading time per vehicle, then a per-minute charge (same table as the server).
class WaitingRule {
  final int freeMin;
  final double perMin;
  final int capRupees;
  const WaitingRule(this.freeMin, this.perMin, this.capRupees);

  static const _rules = <String, WaitingRule>{
    'v_2w': WaitingRule(5, 1.5, 60),
    'v_mini_3w': WaitingRule(15, 2, 150),
    'v_3w': WaitingRule(15, 2, 150),
    'v_ace': WaitingRule(20, 2.5, 250),
    'v_pickup_8ft': WaitingRule(25, 3, 300),
    'v_pickup_9ft': WaitingRule(25, 3, 300),
    'v_14ft': WaitingRule(40, 4, 500),
    'v_17ft': WaitingRule(45, 4, 600),
  };
  static WaitingRule forVehicle(String? vehicleId) => _rules[vehicleId] ?? const WaitingRule(20, 2.5, 250);

  /// Rupees owed after waiting [waited] (whole minutes past the free time).
  int chargeFor(Duration waited) {
    final over = waited.inMinutes - freeMin;
    if (over <= 0) return 0;
    return (over * perMin).round().clamp(0, capRupees);
  }
}

/// Line that ticks every second: free time left, then the waiting charge so far.
class WaitingTimer extends StatefulWidget {
  final DateTime arrivedAt;
  final String? vehicleId;
  /// 'loading' at pickup, 'unloading' at drop.
  final String activity;
  final DateTime Function() now;

  const WaitingTimer({super.key, required this.arrivedAt, required this.vehicleId, this.activity = 'loading', DateTime Function()? now})
      : now = now ?? DateTime.now;

  @override
  State<WaitingTimer> createState() => _WaitingTimerState();
}

class _WaitingTimerState extends State<WaitingTimer> {
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) { if (mounted) setState(() {}); });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  static String _mmss(Duration d) => '${d.inMinutes}:${(d.inSeconds % 60).toString().padLeft(2, '0')}';

  @override
  Widget build(BuildContext context) {
    final rule = WaitingRule.forVehicle(widget.vehicleId);
    var waited = widget.now().difference(widget.arrivedAt);
    if (waited.isNegative) waited = Duration.zero;
    final free = Duration(minutes: rule.freeMin);
    final over = waited > free;
    final charge = rule.chargeFor(waited);
    final text = over
        ? 'Free ${widget.activity} time over. Waiting charge ₹$charge so far (₹${rule.perMin.toStringAsFixed(rule.perMin % 1 == 0 ? 0 : 1)}/min, max ₹${rule.capRupees}).'
        : 'Free ${widget.activity} time: ${_mmss(free - waited)} left of ${rule.freeMin} min.';
    final color = over ? Colors.orange : Colors.green;
    return Container(
      key: const Key('waiting_timer'),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(10)),
      child: Row(
        children: [
          Icon(Icons.timer_outlined, color: color, size: 18),
          const SizedBox(width: 8),
          Expanded(child: Text(text, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600))),
        ],
      ),
    );
  }
}
