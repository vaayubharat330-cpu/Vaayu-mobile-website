import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/support/support_service.dart';
import '../../common/widgets/vaayu_button.dart';
import '../../common/widgets/vaayu_card.dart';

/// Help and support: raise a request, ask for a call back, and read the team's replies.
/// Used by both the customer and the driver app (topics differ by role).
class SupportScreen extends StatefulWidget {
  final SupportService service;
  final bool isDriver;

  const SupportScreen({super.key, required this.service, this.isDriver = false});

  @override
  State<SupportScreen> createState() => _SupportScreenState();
}

class _SupportScreenState extends State<SupportScreen> {
  List<SupportTicket>? _tickets;
  String? _error;
  bool _loading = true;
  bool _callbackBusy = false;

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
      final list = await widget.service.fetchMyTickets();
      if (!mounted) return;
      setState(() {
        _tickets = list;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  void _toast(String text) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
  }

  Future<void> _callBack() async {
    setState(() => _callbackBusy = true);
    try {
      final msg = await widget.service.requestCallBack();
      if (!mounted) return;
      _toast(msg);
      await _load();
    } catch (e) {
      if (mounted) _toast(e.toString());
    } finally {
      if (mounted) setState(() => _callbackBusy = false);
    }
  }

  Future<void> _newRequest() async {
    final created = await showModalBottomSheet<SupportTicket>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => _NewRequestSheet(service: widget.service, isDriver: widget.isDriver),
    );
    if (created != null && mounted) {
      _toast('Request #${created.shortId} sent. We will reply here.');
      await _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final textTheme = Theme.of(context).textTheme;
    final tickets = _tickets ?? const <SupportTicket>[];

    return Scaffold(
      backgroundColor: colors.background,
      appBar: AppBar(title: const Text('Help and support')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          key: const Key('support_list'),
          padding: VaayuSpacing.pagePadding,
          children: [
            VaayuCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('How can we help?',
                      style: textTheme.titleMedium?.copyWith(color: colors.textPrimary, fontWeight: FontWeight.w700)),
                  const SizedBox(height: VaayuSpacing.xs),
                  Text(
                    'Tell us what went wrong and our team will reply here. For a problem during a live order, you can also ask us to call you.',
                    style: textTheme.bodyMedium?.copyWith(color: colors.textSecondary),
                  ),
                  const SizedBox(height: VaayuSpacing.md),
                  VaayuButton(
                    key: const Key('support_new_request'),
                    label: 'Raise a request',
                    leadingIcon: Icons.edit_note,
                    onPressed: _newRequest,
                  ),
                  const SizedBox(height: VaayuSpacing.sm),
                  VaayuButton(
                    key: const Key('support_call_back'),
                    label: 'Call me back',
                    variant: VaayuButtonVariant.outlined,
                    leadingIcon: Icons.phone_callback,
                    isLoading: _callbackBusy,
                    onPressed: _callbackBusy ? null : _callBack,
                  ),
                ],
              ),
            ),
            const SizedBox(height: VaayuSpacing.lg),
            Text('Your requests', style: textTheme.titleSmall?.copyWith(color: colors.textSecondary)),
            const SizedBox(height: VaayuSpacing.sm),
            if (_loading && _tickets == null)
              const Padding(
                padding: EdgeInsets.all(VaayuSpacing.lg),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (_error != null && _tickets == null)
              VaayuCard(
                key: const Key('support_error'),
                child: Column(children: [
                  Text(_error!, style: textTheme.bodyMedium?.copyWith(color: colors.danger)),
                  TextButton(onPressed: _load, child: const Text('Try again')),
                ]),
              )
            else if (tickets.isEmpty)
              VaayuCard(
                key: const Key('support_empty'),
                child: Text('No requests yet.', style: textTheme.bodyMedium?.copyWith(color: colors.textSecondary)),
              )
            else
              ...tickets.map((t) => Padding(
                    padding: const EdgeInsets.only(bottom: VaayuSpacing.sm),
                    child: _TicketCard(ticket: t),
                  )),
          ],
        ),
      ),
    );
  }
}

class _TicketCard extends StatelessWidget {
  final SupportTicket ticket;
  const _TicketCard({required this.ticket});

  String _when(DateTime? d) {
    if (d == null) return '';
    final l = d.toLocal();
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(l.day)}/${two(l.month)} ${two(l.hour)}:${two(l.minute)}';
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final textTheme = Theme.of(context).textTheme;
    final statusColor = ticket.isResolved ? colors.success : (ticket.replies.isNotEmpty ? colors.primary : colors.warning);

    return VaayuCard(
      key: Key('support_ticket_${ticket.id}'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text('#${ticket.shortId} · ${ticket.category}',
                    style: textTheme.bodySmall?.copyWith(color: colors.textTertiary)),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: VaayuSpacing.sm, vertical: VaayuSpacing.xxs),
                decoration: BoxDecoration(
                  color: statusColor.withValues(alpha: 0.15),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Text(ticket.statusLabel, style: textTheme.labelSmall?.copyWith(color: statusColor)),
              ),
            ],
          ),
          const SizedBox(height: VaayuSpacing.xs),
          Text(ticket.subject,
              style: textTheme.titleSmall?.copyWith(color: colors.textPrimary, fontWeight: FontWeight.w600)),
          if (ticket.description != null && ticket.description!.isNotEmpty) ...[
            const SizedBox(height: VaayuSpacing.xs),
            Text(ticket.description!, style: textTheme.bodyMedium?.copyWith(color: colors.textSecondary)),
          ],
          const SizedBox(height: VaayuSpacing.xs),
          Text('Sent ${_when(ticket.createdAt)}', style: textTheme.bodySmall?.copyWith(color: colors.textTertiary)),
          if (ticket.replies.isEmpty && !ticket.isResolved) ...[
            const SizedBox(height: VaayuSpacing.xs),
            Text('Waiting for a reply from Vaayu support.',
                style: textTheme.bodySmall?.copyWith(color: colors.textSecondary, fontStyle: FontStyle.italic)),
          ],
          ...ticket.replies.map((r) => Container(
                key: const Key('support_reply'),
                width: double.infinity,
                margin: const EdgeInsets.only(top: VaayuSpacing.sm),
                padding: const EdgeInsets.all(VaayuSpacing.sm),
                decoration: BoxDecoration(
                  color: colors.primary.withValues(alpha: 0.10),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Vaayu support · ${_when(r.at)}',
                        style: textTheme.labelSmall?.copyWith(color: colors.primary)),
                    const SizedBox(height: VaayuSpacing.xxs),
                    Text(r.text, style: textTheme.bodyMedium?.copyWith(color: colors.textPrimary)),
                  ],
                ),
              )),
        ],
      ),
    );
  }
}

class _NewRequestSheet extends StatefulWidget {
  final SupportService service;
  final bool isDriver;
  const _NewRequestSheet({required this.service, required this.isDriver});

  @override
  State<_NewRequestSheet> createState() => _NewRequestSheetState();
}

class _NewRequestSheetState extends State<_NewRequestSheet> {
  final _subject = TextEditingController();
  final _details = TextEditingController();
  String? _topic;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _subject.dispose();
    _details.dispose();
    super.dispose();
  }

  bool get _ready => _topic != null && _subject.text.trim().length >= 3 && !_busy;

  Future<void> _send() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final t = await widget.service.createTicket(
        topic: _topic!,
        subject: _subject.text,
        description: _details.text,
      );
      if (mounted) Navigator.of(context).pop(t);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = e.toString();
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final textTheme = Theme.of(context).textTheme;
    final topics = widget.isDriver ? supportTopicsDriver : supportTopicsCustomer;

    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SafeArea(
        child: SingleChildScrollView(
          key: const Key('support_new_sheet'),
          padding: VaayuSpacing.pagePadding,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Raise a request',
                  style: textTheme.titleMedium?.copyWith(color: colors.textPrimary, fontWeight: FontWeight.w700)),
              const SizedBox(height: VaayuSpacing.sm),
              Text('What is it about?', style: textTheme.bodyMedium?.copyWith(color: colors.textSecondary)),
              const SizedBox(height: VaayuSpacing.xs),
              Wrap(
                spacing: VaayuSpacing.sm,
                runSpacing: VaayuSpacing.xs,
                children: topics
                    .map((t) => ChoiceChip(
                          key: Key('support_topic_$t'),
                          label: Text(t),
                          selected: _topic == t,
                          onSelected: (_) => setState(() => _topic = t),
                        ))
                    .toList(),
              ),
              const SizedBox(height: VaayuSpacing.md),
              TextField(
                key: const Key('support_subject'),
                controller: _subject,
                maxLength: 200,
                decoration: const InputDecoration(labelText: 'In a few words', hintText: 'e.g. Driver did not arrive'),
                onChanged: (_) => setState(() {}),
              ),
              TextField(
                key: const Key('support_details'),
                controller: _details,
                maxLength: 1000,
                minLines: 3,
                maxLines: 6,
                decoration: const InputDecoration(
                  labelText: 'Details (optional)',
                  hintText: 'Order number, what happened, when',
                ),
              ),
              if (_error != null) ...[
                Text(_error!, key: const Key('support_send_error'), style: textTheme.bodyMedium?.copyWith(color: colors.danger)),
                const SizedBox(height: VaayuSpacing.sm),
              ],
              VaayuButton(
                key: const Key('support_send'),
                label: 'Send',
                leadingIcon: Icons.send,
                isLoading: _busy,
                isDisabled: !_ready,
                onPressed: _ready ? _send : null,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
