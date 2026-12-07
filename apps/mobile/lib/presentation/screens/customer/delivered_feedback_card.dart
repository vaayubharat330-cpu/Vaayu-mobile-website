import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../common/widgets/vaayu_button.dart';
import '../../../core/i18n/app_language.dart';

/// After a delivery: rate the driver and, if the customer wants, tip them. Both are optional and can be
/// done separately; whichever is already done (rating or tip) is not asked for again.
///
/// The tip is paid from the Vaayu wallet and the driver gets all of it. The server limits are Rs 10 to
/// Rs 500 for one tip, and a rating or tip can be added for 7 days after delivery.
class DeliveredFeedbackCard extends StatefulWidget {
  final String driverName;
  final int? existingRating;
  final double? existingTip;
  final Future<void> Function(int rating, List<String> tags, String comment) onRate;
  final Future<void> Function(double amount) onTip;

  const DeliveredFeedbackCard({
    super.key,
    required this.driverName,
    required this.onRate,
    required this.onTip,
    this.existingRating,
    this.existingTip,
  });

  /// The quick tags the server accepts. Good ones for 4 and 5 stars, the others for 3 stars or fewer.
  static const positiveTags = <String>['Polite', 'On time', 'Careful with parcel', 'Kept me updated'];
  static const negativeTags = <String>['Late', 'Rude', 'Parcel not handled well', 'Did not follow the route'];
  static const tipChoices = <int>[10, 20, 50, 100];
  static const tipMin = 10;
  static const tipMax = 500;

  @override
  State<DeliveredFeedbackCard> createState() => _DeliveredFeedbackCardState();
}

class _DeliveredFeedbackCardState extends State<DeliveredFeedbackCard> {
  int _rating = 0;
  final Set<String> _tags = {};
  final TextEditingController _comment = TextEditingController();
  final TextEditingController _otherTip = TextEditingController();
  int _tip = 0;
  bool _otherSelected = false;
  bool _busy = false;
  String? _error;
  late int? _ratedStars = widget.existingRating;
  late double? _tippedAmount = widget.existingTip;

  @override
  void dispose() {
    _comment.dispose();
    _otherTip.dispose();
    super.dispose();
  }

  bool get _ratingPending => _ratedStars == null;
  bool get _tipPending => _tippedAmount == null;
  bool get _canSubmit => !_busy && ((_ratingPending && _rating > 0) || (_tipPending && _tip > 0));

  String get _submitLabel {
    if (_busy) return tr('Sending…');
    final rating = _ratingPending && _rating > 0;
    final tip = _tipPending && _tip > 0;
    if (rating && tip) return 'Submit and tip ₹$_tip';
    if (tip) return 'Send ₹$_tip tip';
    return _ratingPending ? 'Submit rating' : 'Send tip';
  }

  void _setRating(int stars) {
    setState(() {
      final wasPositive = _rating >= 4;
      _rating = stars;
      if ((stars >= 4) != wasPositive) _tags.clear();
    });
  }

  void _setOtherTip(String text) {
    final value = int.tryParse(text.trim()) ?? 0;
    setState(() => _tip = value);
  }

  String? get _tipProblem {
    if (!_tipPending || _tip == 0) return null;
    if (_tip < DeliveredFeedbackCard.tipMin || _tip > DeliveredFeedbackCard.tipMax) {
      return 'A tip is between ₹${DeliveredFeedbackCard.tipMin} and ₹${DeliveredFeedbackCard.tipMax}.';
    }
    return null;
  }

  Future<void> _submit() async {
    if (_tipProblem != null) {
      setState(() => _error = _tipProblem);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    if (_ratingPending && _rating > 0) {
      try {
        await widget.onRate(_rating, _tags.toList(), _comment.text.trim());
        if (mounted) setState(() => _ratedStars = _rating);
      } catch (e) {
        if (mounted) {
          setState(() {
            _busy = false;
            _error = _message(e, 'Could not save your rating. Please try again.');
          });
        }
        return;
      }
    }
    if (_tipPending && _tip > 0) {
      try {
        await widget.onTip(_tip.toDouble());
        if (mounted) setState(() => _tippedAmount = _tip.toDouble());
      } catch (e) {
        if (mounted) {
          setState(() {
            _busy = false;
            _error = _message(e, 'Could not send the tip. Please try again.');
          });
        }
        return;
      }
    }
    if (mounted) setState(() => _busy = false);
  }

  static String _message(Object e, String fallback) {
    final text = e.toString().replaceFirst('Exception: ', '').trim();
    return text.isEmpty ? fallback : text;
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final textTheme = Theme.of(context).textTheme;
    final allDone = !_ratingPending && !_tipPending;
    final name = widget.driverName;

    if (allDone) {
      return Column(
        key: const ValueKey('delivered_feedback_done'),
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(tr('Thanks for your feedback'), style: textTheme.titleMedium?.copyWith(color: colors.textPrimary, fontWeight: FontWeight.w700)),
          const SizedBox(height: VaayuSpacing.xs),
          Row(children: [
            for (var i = 1; i <= 5; i++) Icon(i <= (_ratedStars ?? 0) ? Icons.star : Icons.star_border, size: 20, color: colors.cta),
            const SizedBox(width: VaayuSpacing.sm),
            Text('You rated $name', style: textTheme.bodyMedium?.copyWith(color: colors.textSecondary)),
          ]),
          if ((_tippedAmount ?? 0) > 0) ...[
            const SizedBox(height: VaayuSpacing.xs),
            Text('You tipped ₹${_tippedAmount!.toStringAsFixed(0)}', key: const ValueKey('delivered_tip_sent'), style: textTheme.bodyMedium?.copyWith(color: colors.textSecondary)),
          ],
        ],
      );
    }

    final tagList = _rating >= 4 ? DeliveredFeedbackCard.positiveTags : DeliveredFeedbackCard.negativeTags;
    return Column(
      key: const ValueKey('delivered_feedback'),
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (_ratingPending) ...[
          Text('How was your delivery with $name?', style: textTheme.titleMedium?.copyWith(color: colors.textPrimary, fontWeight: FontWeight.w700)),
          const SizedBox(height: VaayuSpacing.xs),
          Row(children: [
            for (var i = 1; i <= 5; i++)
              IconButton(
                key: ValueKey('delivered_star_$i'),
                visualDensity: VisualDensity.compact,
                tooltip: '$i star${i == 1 ? '' : 's'}',
                onPressed: _busy ? null : () => _setRating(i),
                icon: Icon(i <= _rating ? Icons.star : Icons.star_border, size: 32, color: i <= _rating ? colors.cta : colors.textSecondary),
              ),
          ]),
          if (_rating > 0) ...[
            const SizedBox(height: VaayuSpacing.xs),
            Wrap(spacing: VaayuSpacing.xs, runSpacing: VaayuSpacing.xs, children: [
              for (final tag in tagList)
                FilterChip(
                  key: ValueKey('delivered_tag_$tag'),
                  label: Text(tag),
                  selected: _tags.contains(tag),
                  onSelected: _busy ? null : (on) => setState(() => on ? _tags.add(tag) : _tags.remove(tag)),
                ),
            ]),
            const SizedBox(height: VaayuSpacing.sm),
            TextField(
              key: const ValueKey('delivered_comment'),
              controller: _comment,
              enabled: !_busy,
              maxLength: 300,
              maxLines: 2,
              textCapitalization: TextCapitalization.sentences,
              decoration: InputDecoration(hintText: tr('Anything else you want to tell us? (optional)'), counterText: ''),
            ),
          ],
          const SizedBox(height: VaayuSpacing.md),
        ],
        if (_tipPending) ...[
          Text(tr('Say thanks with a tip'), style: textTheme.titleMedium?.copyWith(color: colors.textPrimary, fontWeight: FontWeight.w700)),
          const SizedBox(height: 2),
          Text('Optional. Paid from your wallet, and $name gets all of it.', style: textTheme.bodySmall?.copyWith(color: colors.textSecondary)),
          const SizedBox(height: VaayuSpacing.xs),
          Wrap(spacing: VaayuSpacing.xs, runSpacing: VaayuSpacing.xs, children: [
            for (final amount in DeliveredFeedbackCard.tipChoices)
              ChoiceChip(
                key: ValueKey('delivered_tip_$amount'),
                label: Text('₹$amount'),
                selected: !_otherSelected && _tip == amount,
                onSelected: _busy
                    ? null
                    : (on) => setState(() {
                          _otherSelected = false;
                          _otherTip.clear();
                          _tip = on ? amount : 0;
                        }),
              ),
            ChoiceChip(
              key: const ValueKey('delivered_tip_other'),
              label: Text(tr('Other')),
              selected: _otherSelected,
              onSelected: _busy
                  ? null
                  : (on) => setState(() {
                        _otherSelected = on;
                        _tip = 0;
                        _otherTip.clear();
                      }),
            ),
          ]),
          if (_otherSelected) ...[
            const SizedBox(height: VaayuSpacing.xs),
            SizedBox(
              width: 160,
              child: TextField(
                key: const ValueKey('delivered_tip_field'),
                controller: _otherTip,
                enabled: !_busy,
                keyboardType: TextInputType.number,
                maxLength: 3,
                onChanged: _setOtherTip,
                decoration: InputDecoration(prefixText: '₹ ', hintText: tr('Amount'), counterText: ''),
              ),
            ),
          ],
          if (_tipProblem != null) ...[
            const SizedBox(height: 4),
            Text(_tipProblem!, key: const ValueKey('delivered_tip_problem'), style: TextStyle(color: colors.danger, fontSize: 13)),
          ],
        ],
        if (_error != null) ...[
          const SizedBox(height: VaayuSpacing.sm),
          Text(_error!, key: const ValueKey('delivered_feedback_error'), style: TextStyle(color: colors.danger)),
        ],
        const SizedBox(height: VaayuSpacing.md),
        VaayuButton(
          key: const ValueKey('delivered_submit'),
          label: _submitLabel,
          onPressed: _canSubmit && _tipProblem == null ? _submit : null,
        ),
        if (_ratedStars != null && _tipPending) ...[
          const SizedBox(height: VaayuSpacing.xs),
          Text('Rated $_ratedStars star${_ratedStars == 1 ? '' : 's'}. Thank you.', key: const ValueKey('delivered_rated_note'), style: textTheme.bodySmall?.copyWith(color: colors.textSecondary)),
        ],
      ],
    );
  }
}
