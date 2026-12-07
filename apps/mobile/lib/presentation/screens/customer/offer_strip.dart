import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/theme/vaayu_theme.dart';
import '../../../domain/customer/offers_service.dart';

/// A row of partner offers above the booking form. Shows nothing when there are none.
class OfferStrip extends StatelessWidget {
  final List<Offer> offers;
  final void Function(Offer offer)? onOpened;
  const OfferStrip({super.key, required this.offers, this.onOpened});

  @override
  Widget build(BuildContext context) {
    if (offers.isEmpty) return const SizedBox.shrink();
    final colors = VaayuTheme.colorsOf(context);
    return SizedBox(
      height: 92,
      child: ListView.separated(
        key: const Key('offer_strip'),
        scrollDirection: Axis.horizontal,
        itemCount: offers.length,
        separatorBuilder: (_, __) => const SizedBox(width: 10),
        itemBuilder: (_, i) {
          final o = offers[i];
          return InkWell(
            key: ValueKey('offer_${o.id}'),
            borderRadius: BorderRadius.circular(14),
            onTap: () async {
              onOpened?.call(o);
              final url = o.actionUrl;
              if (url != null) {
                final uri = Uri.tryParse(url);
                if (uri != null) await launchUrl(uri, mode: LaunchMode.externalApplication);
              }
            },
            child: Container(
              width: 240,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: colors.surfaceElevated, borderRadius: BorderRadius.circular(14), border: Border.all(color: colors.border)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (o.businessName.isNotEmpty) Text(o.businessName.toUpperCase(), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, letterSpacing: 0.8, color: colors.textTertiary)),
                  const SizedBox(height: 2),
                  Text(o.title, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w700, color: colors.textPrimary)),
                  if (o.description.isNotEmpty) ...[
                    const SizedBox(height: 2),
                    Text(o.description, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: colors.textSecondary)),
                  ],
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}
