import 'dart:async';
import 'package:flutter/material.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/customer/customer_models.dart';

typedef PlaceSearch = Future<List<PlaceResult>> Function(String query);

/// Full-height sheet where the customer types an address and picks one of the server's matches.
class AddressSearchSheet extends StatefulWidget {
  final String title;
  final PlaceSearch search;

  const AddressSearchSheet({super.key, required this.title, required this.search});

  /// Opens the sheet and returns the chosen place, or null if it was closed.
  static Future<PlaceResult?> show(BuildContext context, {required String title, required PlaceSearch search}) {
    return showModalBottomSheet<PlaceResult>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => AddressSearchSheet(title: title, search: search),
    );
  }

  @override
  State<AddressSearchSheet> createState() => _AddressSearchSheetState();
}

class _AddressSearchSheetState extends State<AddressSearchSheet> {
  final TextEditingController _query = TextEditingController();
  Timer? _debounce;
  List<PlaceResult> _results = const [];
  bool _loading = false;
  String? _error;
  int _requestId = 0;

  @override
  void dispose() {
    _debounce?.cancel();
    _query.dispose();
    super.dispose();
  }

  void _onChanged(String text) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () => _runSearch(text));
  }

  Future<void> _runSearch(String text) async {
    final id = ++_requestId;
    if (text.trim().length < 2) {
      setState(() {
        _results = const [];
        _loading = false;
        _error = null;
      });
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await widget.search(text);
      if (!mounted || id != _requestId) return;
      setState(() {
        _results = results;
        _loading = false;
      });
    } catch (e) {
      if (!mounted || id != _requestId) return;
      setState(() {
        _loading = false;
        _error = e.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final typed = _query.text.trim().length >= 2;

    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SizedBox(
        height: MediaQuery.of(context).size.height * 0.85,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(VaayuSpacing.md, VaayuSpacing.md, VaayuSpacing.md, VaayuSpacing.sm),
              child: Text(widget.title,
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: colors.textPrimary)),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: VaayuSpacing.md),
              child: TextField(
                key: const ValueKey('address_search_field'),
                controller: _query,
                autofocus: true,
                textInputAction: TextInputAction.search,
                decoration: const InputDecoration(
                  hintText: 'Area, street, landmark or building',
                  prefixIcon: Icon(Icons.search),
                ),
                onChanged: _onChanged,
                onSubmitted: _runSearch,
              ),
            ),
            const SizedBox(height: VaayuSpacing.sm),
            if (_loading) const LinearProgressIndicator(minHeight: 2),
            Expanded(
              child: _error != null
                  ? _Message(text: _error!, color: colors.danger)
                  : !typed
                      ? _Message(text: 'Type at least 2 letters to search.', color: colors.textSecondary)
                      : _results.isEmpty && !_loading
                          ? _Message(text: 'No matching places. Try a nearby landmark or area name.', color: colors.textSecondary)
                          : ListView.separated(
                              itemCount: _results.length,
                              separatorBuilder: (_, __) => Divider(height: 1, color: colors.border),
                              itemBuilder: (context, i) {
                                final place = _results[i];
                                return ListTile(
                                  key: ValueKey('address_result_$i'),
                                  leading: Icon(Icons.place_outlined, color: colors.textSecondary),
                                  title: Text(place.title, style: TextStyle(color: colors.textPrimary)),
                                  subtitle: place.subtitle.isEmpty
                                      ? null
                                      : Text(place.subtitle, style: TextStyle(color: colors.textSecondary)),
                                  onTap: () => Navigator.of(context).pop(place),
                                );
                              },
                            ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Message extends StatelessWidget {
  final String text;
  final Color color;
  const _Message({required this.text, required this.color});

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.all(VaayuSpacing.lg),
        child: Text(text, textAlign: TextAlign.center, style: TextStyle(color: color)),
      );
}
