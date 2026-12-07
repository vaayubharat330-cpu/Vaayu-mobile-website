import 'dart:async';
import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/chat/trip_chat_service.dart';

/// Messages between the sender and the driver of one trip. New messages are fetched every few seconds
/// while the screen is open.
class TripChatScreen extends StatefulWidget {
  final TripChatService service;
  final String tripId;

  /// 'CUSTOMER' or 'DRIVER': decides which side the bubbles are on.
  final String myRole;
  final String otherPartyLabel;
  final Duration pollEvery;

  const TripChatScreen({
    super.key,
    required this.service,
    required this.tripId,
    required this.myRole,
    this.otherPartyLabel = 'the driver',
    this.pollEvery = const Duration(seconds: 4),
  });

  @override
  State<TripChatScreen> createState() => _TripChatScreenState();
}

class _TripChatScreenState extends State<TripChatScreen> {
  final _input = TextEditingController();
  final _scroll = ScrollController();
  List<ChatMessage> _messages = const [];
  bool _loaded = false;
  bool _sending = false;
  String? _error;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _load();
    _timer = Timer.periodic(widget.pollEvery, (_) => _load());
  }

  @override
  void dispose() {
    _timer?.cancel();
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final list = await widget.service.messages(widget.tripId);
      if (!mounted) return;
      final grew = list.length != _messages.length;
      setState(() {
        _messages = list;
        _loaded = true;
        _error = null;
      });
      if (grew) _jumpToEnd();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loaded = true;
        _error = 'Could not load the messages. Check your connection.';
      });
    }
  }

  void _jumpToEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) _scroll.jumpTo(_scroll.position.maxScrollExtent);
    });
  }

  Future<void> _send() async {
    final text = _input.text.trim();
    if (text.isEmpty || _sending) return;
    setState(() {
      _sending = true;
      _error = null;
    });
    try {
      final sent = await widget.service.send(widget.tripId, text);
      if (!mounted) return;
      _input.clear();
      setState(() => _messages = [..._messages, sent]);
      _jumpToEnd();
    } catch (e) {
      if (mounted) setState(() => _error = 'Your message was not sent. Try again.');
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  String _time(DateTime? t) {
    if (t == null) return '';
    final h = t.hour % 12 == 0 ? 12 : t.hour % 12;
    return '$h:${t.minute.toString().padLeft(2, '0')} ${t.hour >= 12 ? 'pm' : 'am'}';
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    return Scaffold(
      backgroundColor: colors.background,
      appBar: AppBar(title: Text('Chat with ${widget.otherPartyLabel}')),
      body: Column(
        children: [
          Expanded(
            child: !_loaded
                ? const Center(child: CircularProgressIndicator())
                : _messages.isEmpty
                    ? Center(
                        child: Padding(
                          padding: VaayuSpacing.pagePadding,
                          child: Text('No messages yet. Say hello to ${widget.otherPartyLabel}.',
                              key: const Key('chat_empty'), textAlign: TextAlign.center, style: TextStyle(color: colors.textSecondary)),
                        ),
                      )
                    : ListView.builder(
                        key: const Key('chat_list'),
                        controller: _scroll,
                        padding: VaayuSpacing.pagePadding,
                        itemCount: _messages.length,
                        itemBuilder: (_, i) {
                          final m = _messages[i];
                          final mine = m.isMine(widget.myRole);
                          return Align(
                            alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
                            child: Container(
                              margin: const EdgeInsets.symmetric(vertical: 4),
                              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                              constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.78),
                              decoration: BoxDecoration(
                                color: mine ? colors.primary : colors.surface,
                                borderRadius: BorderRadius.circular(14),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  if (!mine && m.senderName.isNotEmpty)
                                    Text(m.senderName, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: colors.textSecondary)),
                                  Text(m.text, style: TextStyle(color: mine ? colors.onPrimary : colors.textPrimary)),
                                  Text(_time(m.at), style: TextStyle(fontSize: 10, color: mine ? colors.onPrimary : colors.textTertiary)),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
          ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              child: Text(_error!, key: const Key('chat_error'), style: TextStyle(color: colors.danger)),
            ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 4, 12, 8),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      key: const Key('chat_input'),
                      controller: _input,
                      minLines: 1,
                      maxLines: 3,
                      maxLength: 500,
                      textInputAction: TextInputAction.send,
                      onSubmitted: (_) => _send(),
                      decoration: const InputDecoration(hintText: 'Type a message', counterText: ''),
                    ),
                  ),
                  const SizedBox(width: 8),
                  IconButton.filled(
                    key: const Key('chat_send'),
                    onPressed: _sending ? null : _send,
                    icon: const Icon(Icons.send),
                    tooltip: 'Send',
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
