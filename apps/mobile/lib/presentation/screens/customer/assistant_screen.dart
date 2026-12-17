import 'package:flutter/material.dart' hide Text;
import '../../../core/theme/vaayu_theme.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/i18n/app_language.dart';
import '../../../core/i18n/tr_text.dart';
import '../../../domain/support/support_service.dart';

/// The Vaayu assistant: ask in your own words; it answers from your orders, codes, wallet and bills and the
/// live prices, and puts buttons under the answer that do the thing (track, call the driver, cancel, top up,
/// call me back). Problems it cannot settle go to the support team with the chat attached.
class AssistantScreen extends StatefulWidget {
  final AssistantService service;
  final SupportService? supportService;

  /// The order the chat was opened from, if any.
  final String? tripId;

  /// What the buttons do in the app.
  final void Function(String tripId)? onOpenTrip;
  final void Function(String tripId)? onMessageDriver;
  final VoidCallback? onOpenWallet;
  final VoidCallback? onOpenOrders;
  final VoidCallback? onOpenSupport;

  /// `start` is drop, later, outstation or houseShifting.
  final void Function(String start)? onBook;

  /// Opens a phone number; replaced in tests.
  final Future<bool> Function(Uri uri)? launcher;

  const AssistantScreen({
    super.key,
    required this.service,
    this.supportService,
    this.tripId,
    this.onOpenTrip,
    this.onMessageDriver,
    this.onOpenWallet,
    this.onOpenOrders,
    this.onOpenSupport,
    this.onBook,
    this.launcher,
  });

  @override
  State<AssistantScreen> createState() => _AssistantScreenState();
}

class _Msg {
  final bool mine;
  final String text;
  final List<AssistantAction> actions;
  final bool error;
  const _Msg({required this.mine, required this.text, this.actions = const [], this.error = false});
}

class _AssistantScreenState extends State<AssistantScreen> {
  static const _orange = Color(0xFFFE8006);

  final _messages = <_Msg>[];
  final _input = TextEditingController();
  final _scroll = ScrollController();
  List<String> _suggestions = const ['Where is my driver?', 'Price for 10 km', 'My last bill', 'Talk to a person'];
  bool _busy = false;
  String? _lastText;

  @override
  void initState() {
    super.initState();
    _start();
  }

  @override
  void dispose() {
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _start() async {
    setState(() => _busy = true);
    try {
      final r = await widget.service.start(tripId: widget.tripId);
      if (!mounted) return;
      setState(() {
        _messages.add(_Msg(mine: false, text: r.text, actions: r.actions));
        if (r.suggestions.isNotEmpty) _suggestions = r.suggestions;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _messages.add(_Msg(mine: false, text: tr('Hi. Ask me about your order, prices, codes, cancelling, your wallet or bills.'))));
    } finally {
      if (mounted) setState(() => _busy = false);
      _toEnd();
    }
  }

  List<Map<String, String>> get _history => [
        for (final m in _messages.where((m) => !m.error)) {'from': m.mine ? 'me' : 'bot', 'text': m.text},
      ];

  Future<void> _send([String? preset]) async {
    final text = (preset ?? _input.text).trim();
    if (text.isEmpty || _busy) return;
    final history = _history;
    setState(() {
      _messages.add(_Msg(mine: true, text: text));
      _input.clear();
      _busy = true;
      _lastText = text;
    });
    _toEnd();
    try {
      final r = await widget.service.ask(text, tripId: widget.tripId, history: history);
      if (!mounted) return;
      setState(() {
        _messages.add(_Msg(mine: false, text: r.text, actions: r.actions));
        if (r.suggestions.isNotEmpty) _suggestions = r.suggestions;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _messages.add(_Msg(mine: false, text: tr('Could not reach Vaayu. Check your internet and tap Try again.'), error: true)));
    } finally {
      if (mounted) setState(() => _busy = false);
      _toEnd();
    }
  }

  void _toEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) _scroll.animateTo(_scroll.position.maxScrollExtent, duration: const Duration(milliseconds: 250), curve: Curves.easeOut);
    });
  }

  Future<void> _run(AssistantAction a) async {
    final messenger = ScaffoldMessenger.of(context);
    switch (a.type) {
      case 'open_tracking':
        if (a.tripId != null && widget.onOpenTrip != null) widget.onOpenTrip!(a.tripId!);
        break;
      case 'message_driver':
        if (a.tripId != null && widget.onMessageDriver != null) widget.onMessageDriver!(a.tripId!);
        break;
      case 'call':
        if (a.phone != null) {
          final ok = await (widget.launcher ?? (u) => launchUrl(u, mode: LaunchMode.externalApplication))(Uri(scheme: 'tel', path: a.phone));
          if (!ok) messenger.showSnackBar(SnackBar(content: Text('${tr('Could not open the dialler. Number')}: ${a.phone}')));
        }
        break;
      case 'call_back':
        final support = widget.supportService;
        if (support == null) break;
        setState(() => _busy = true);
        try {
          final msg = await support.requestCallBack(reason: 'From the assistant: ${_lastText ?? ''}', tripId: a.tripId);
          if (mounted) setState(() => _messages.add(_Msg(mine: false, text: msg)));
        } catch (e) {
          if (mounted) setState(() => _messages.add(_Msg(mine: false, text: tr('Could not send the call-back request. Please try again.'), error: true)));
        } finally {
          if (mounted) setState(() => _busy = false);
          _toEnd();
        }
        break;
      case 'open_support':
        widget.onOpenSupport?.call();
        break;
      case 'open_wallet':
        widget.onOpenWallet?.call();
        break;
      case 'open_orders':
        widget.onOpenOrders?.call();
        break;
      case 'book':
        widget.onBook?.call(a.start ?? 'drop');
        break;
    }
  }

  IconData _iconFor(String type) => switch (type) {
        'open_tracking' => Icons.near_me_rounded,
        'call' => Icons.call_rounded,
        'message_driver' => Icons.chat_bubble_outline_rounded,
        'call_back' => Icons.support_agent_rounded,
        'open_support' => Icons.mail_outline_rounded,
        'open_wallet' => Icons.account_balance_wallet_outlined,
        'open_orders' => Icons.receipt_long_outlined,
        'book' => Icons.local_shipping_outlined,
        _ => Icons.arrow_forward_rounded,
      };

  @override
  Widget build(BuildContext context) {
    final bottom = MediaQuery.of(context).padding.bottom;
    return Scaffold(
      backgroundColor: context.vc.background,
      appBar: AppBar(
        backgroundColor: context.vc.header,
        foregroundColor: Colors.white,
        titleSpacing: 0,
        title: Row(children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(color: _orange, borderRadius: BorderRadius.circular(12)),
            child: Icon(Icons.smart_toy_outlined, color: context.vc.textPrimary, size: 22),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(tr('Vaayu assistant'), style: const TextStyle(color: Colors.white, fontFamily: 'Montserrat', fontVariations: [FontVariation('wght', 800.0)],  fontWeight: FontWeight.w800, fontSize: 17)),
              Text(tr('Answers from your orders · our team steps in when needed'),
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white70, fontSize: 11.5)),
            ]),
          ),
        ]),
        actions: [
          if (widget.onOpenSupport != null)
            IconButton(
              key: const Key('assistant_my_requests'),
              tooltip: tr('My help requests'),
              icon: const Icon(Icons.inbox_outlined, color: Colors.white),
              onPressed: widget.onOpenSupport,
            ),
        ],
      ),
      body: Column(children: [
        Expanded(
          child: ListView.builder(
            key: const Key('assistant_messages'),
            controller: _scroll,
            padding: const EdgeInsets.fromLTRB(14, 16, 14, 8),
            itemCount: _messages.length + (_busy ? 1 : 0),
            itemBuilder: (context, i) {
              if (i == _messages.length) return const _Typing();
              final m = _messages[i];
              return _bubble(m, last: i == _messages.length - 1);
            },
          ),
        ),
        // Quick questions.
        SizedBox(
          height: 46,
          child: ListView(
            key: const Key('assistant_suggestions'),
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            children: [
              for (final s in _suggestions)
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ActionChip(
                    label: Text(tr(s)),
                    labelStyle: TextStyle(color: context.vc.textPrimary, fontWeight: FontWeight.w600, fontSize: 13),
                    backgroundColor: context.vc.surface,
                    side: const BorderSide(color: Color(0xFFD9E0EB)),
                    shape: const StadiumBorder(),
                    onPressed: _busy ? null : () => _send(tr(s)),
                  ),
                ),
            ],
          ),
        ),
        Container(
          color: context.vc.surface,
          padding: EdgeInsets.fromLTRB(12, 8, 8, 8 + bottom),
          child: Row(children: [
            Expanded(
              child: TextField(
                key: const Key('assistant_input'),
                controller: _input,
                minLines: 1,
                maxLines: 4,
                maxLength: 1000,
                textInputAction: TextInputAction.send,
                onSubmitted: (_) => _send(),
                decoration: InputDecoration(
                  counterText: '',
                  hintText: tr('Ask anything, e.g. where is my driver'),
                  filled: true,
                  fillColor: context.vc.background,
                  contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(24), borderSide: BorderSide.none),
                  enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(24), borderSide: BorderSide.none),
                  focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(24), borderSide: const BorderSide(color: _orange, width: 1.5)),
                ),
              ),
            ),
            const SizedBox(width: 8),
            Material(
              color: _orange,
              shape: const CircleBorder(),
              child: IconButton(
                key: const Key('assistant_send'),
                tooltip: tr('Send'),
                icon: Icon(Icons.send_rounded, color: context.vc.textPrimary),
                onPressed: _busy ? null : () => _send(),
              ),
            ),
          ]),
        ),
      ]),
    );
  }

  Widget _bubble(_Msg m, {required bool last}) {
    final bubble = Container(
      constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.8),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
      decoration: BoxDecoration(
        color: m.mine ? (context.vc.isDarkSurface ? context.vc.border : context.vc.textPrimary) : context.vc.surface,
        borderRadius: BorderRadius.only(
          topLeft: const Radius.circular(18),
          topRight: const Radius.circular(18),
          bottomLeft: Radius.circular(m.mine ? 18 : 4),
          bottomRight: Radius.circular(m.mine ? 4 : 18),
        ),
        border: m.error ? Border.all(color: const Color(0xFFC62828)) : null,
      ),
      child: Text(m.text, style: TextStyle(color: m.mine ? Colors.white : context.vc.textPrimary, fontSize: 14.5, height: 1.4)),
    );
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Column(
        crossAxisAlignment: m.mine ? CrossAxisAlignment.end : CrossAxisAlignment.start,
        children: [
          bubble,
          if (m.actions.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Wrap(spacing: 8, runSpacing: 8, children: [
                for (final a in m.actions)
                  OutlinedButton.icon(
                    key: Key('assistant_action_${a.type}'),
                    onPressed: _busy ? null : () => _run(a),
                    icon: Icon(_iconFor(a.type), size: 17, color: context.vc.secondary),
                    label: Text(tr(a.label)),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: context.vc.textPrimary,
                      backgroundColor: context.vc.surface,
                      minimumSize: const Size(0, 38),
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      side: const BorderSide(color: _orange, width: 1.2),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
                      textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                    ),
                  ),
              ]),
            ),
          if (m.error && last && _lastText != null)
            TextButton.icon(
              key: const Key('assistant_retry'),
              onPressed: _busy
                  ? null
                  : () {
                      final again = _lastText!;
                      setState(() {
                        _messages.removeLast();
                        if (_messages.isNotEmpty && _messages.last.mine) _messages.removeLast();
                      });
                      _send(again);
                    },
              icon: const Icon(Icons.refresh, size: 18),
              label: Text(tr('Try again')),
            ),
          if (!m.mine && !m.error)
            Padding(
              padding: const EdgeInsets.only(top: 3, left: 4),
              child: Text(tr('Vaayu assistant'), style: TextStyle(fontSize: 10.5, color: context.vc.textSecondary)),
            ),
        ],
      ),
    );
  }
}

/// Three dots while the answer is coming.
class _Typing extends StatefulWidget {
  const _Typing();

  @override
  State<_Typing> createState() => _TypingState();
}

class _TypingState extends State<_Typing> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 900))..repeat();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Align(
      key: const Key('assistant_typing'),
      alignment: Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
        decoration: BoxDecoration(color: context.vc.surface, borderRadius: BorderRadius.circular(18)),
        child: AnimatedBuilder(
          animation: _c,
          builder: (context, _) => Row(mainAxisSize: MainAxisSize.min, children: [
            for (var i = 0; i < 3; i++)
              Container(
                width: 7,
                height: 7,
                margin: const EdgeInsets.symmetric(horizontal: 2.5),
                decoration: BoxDecoration(
                  color: Color.lerp(const Color(0xFFC9D2DF), const Color(0xFF082346), ((_c.value * 3 - i) % 3) < 1 ? 1 : 0.2),
                  shape: BoxShape.circle,
                ),
              ),
          ]),
        ),
      ),
    );
  }
}
