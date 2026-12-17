import 'package:flutter/material.dart' hide Text;

import '../../../core/i18n/app_language.dart';
import '../../../core/i18n/tr_text.dart';
import '../../../core/network/api_client.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../domain/driver/driver_models.dart';

/// One incentive offer from Vaayu, e.g. "Complete 10 trips today, get ₹150".
class IncentiveOffer {
  final String title;
  final int target;
  final int progress;
  final num reward;
  final String? endsAt;
  const IncentiveOffer({required this.title, required this.target, required this.progress, required this.reward, this.endsAt});

  factory IncentiveOffer.fromJson(Map<String, dynamic> j) => IncentiveOffer(
        title: '${j['title'] ?? ''}',
        target: (j['target'] as num?)?.toInt() ?? 0,
        progress: (j['progress'] as num?)?.toInt() ?? 0,
        reward: (j['reward'] as num?) ?? 0,
        endsAt: j['endsAt'] is String ? j['endsAt'] as String : null,
      );

  bool get done => target > 0 && progress >= target;
}

/// Reads offers from GET /api/driver/incentives. Returns an empty list when the server has none
/// (or does not offer incentives yet) — never made-up offers.
Future<List<IncentiveOffer>> loadIncentives(ApiClient api) async {
  try {
    final r = await api.get('/api/driver/incentives');
    final d = r.data;
    if (r.isSuccess && d is Map && d['offers'] is List) {
      return (d['offers'] as List).whereType<Map>().map((m) => IncentiveOffer.fromJson(Map<String, dynamic>.from(m))).where((o) => o.title.isNotEmpty).toList();
    }
  } catch (_) {}
  return const [];
}

class DriverIncentivesScreen extends StatefulWidget {
  final Future<List<IncentiveOffer>> Function() load;
  final DriverProfile? profile;
  const DriverIncentivesScreen({super.key, required this.load, this.profile});

  @override
  State<DriverIncentivesScreen> createState() => _DriverIncentivesScreenState();
}

class _DriverIncentivesScreenState extends State<DriverIncentivesScreen> {
  List<IncentiveOffer>? _offers;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final o = await widget.load();
    if (mounted) setState(() => _offers = o);
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final p = widget.profile;
    final offers = _offers;
    return Scaffold(
      appBar: AppBar(title: Text(tr('Incentives'))),
      body: offers == null
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(padding: const EdgeInsets.all(16), children: [
                Container(
                  key: const Key('incentives_today'),
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(color: context.vc.isDarkSurface ? context.vc.surfaceElevated : const Color(0xFF082346), borderRadius: BorderRadius.circular(18)),
                  child: Row(children: [
                    Expanded(child: _stat(tr('Trips today'), '${p?.todayTrips ?? 0}')),
                    Expanded(child: _stat(tr('Earned today'), '₹${(p?.todayEarnings ?? 0).toStringAsFixed(0)}')),
                  ]),
                ),
                const SizedBox(height: 16),
                if (offers.isEmpty)
                  Container(
                    key: const Key('incentives_empty'),
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(color: colors.surface, borderRadius: BorderRadius.circular(22)),
                    child: Column(children: [
                      const Icon(Icons.emoji_events_outlined, size: 44, color: Color(0xFFB05804)),
                      const SizedBox(height: 8),
                      Text(tr('No incentive offers right now'), textAlign: TextAlign.center, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: colors.textPrimary)),
                      const SizedBox(height: 6),
                      Text(tr('When Vaayu starts an offer in your area, your target and progress show here. Stay online to be ready.'),
                          textAlign: TextAlign.center, style: TextStyle(color: colors.textSecondary, height: 1.4)),
                    ]),
                  )
                else
                  for (var i = 0; i < offers.length; i++) _offerCard(context, i, offers[i]),
              ]),
            ),
    );
  }

  Widget _stat(String label, String value) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(value, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: Colors.white)),
        const SizedBox(height: 2),
        Text(label, style: const TextStyle(color: Color(0xFFB8C4D6))),
      ]);

  Widget _offerCard(BuildContext context, int i, IncentiveOffer o) {
    final colors = VaayuTheme.colorsOf(context);
    final share = o.target == 0 ? 0.0 : (o.progress / o.target).clamp(0.0, 1.0);
    return Container(
      key: ValueKey('incentive_offer_$i'),
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(color: colors.surface, borderRadius: BorderRadius.circular(16), border: Border.all(color: o.done ? colors.success : colors.border)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: Text(o.title, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: colors.textPrimary))),
          Text('₹${o.reward}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: Color(0xFFFE8006))),
        ]),
        const SizedBox(height: 10),
        ClipRRect(
          borderRadius: BorderRadius.circular(999),
          child: LinearProgressIndicator(value: share, minHeight: 8, backgroundColor: colors.border, color: o.done ? colors.success : const Color(0xFFFE8006)),
        ),
        const SizedBox(height: 6),
        Text(o.done ? tr('Target reached') : '${o.progress} / ${o.target} ${tr('trips')}', style: TextStyle(color: colors.textSecondary)),
      ]),
    );
  }
}
