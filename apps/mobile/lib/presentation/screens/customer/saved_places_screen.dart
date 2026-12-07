import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';

import '../../../core/theme/vaayu_theme.dart';
import '../../../domain/maps/live_eta.dart';

/// Account > Saved places: the customer's Home, Work and other labels. Places are added while choosing an
/// address (the heart/save option in the address search); here they can be reviewed and removed.
class SavedPlacesScreen extends StatefulWidget {
  final Future<List<SavedPlace>> Function() load;
  final Future<List<SavedPlace>> Function(String id) delete;
  const SavedPlacesScreen({super.key, required this.load, required this.delete});

  @override
  State<SavedPlacesScreen> createState() => _SavedPlacesScreenState();
}

class _SavedPlacesScreenState extends State<SavedPlacesScreen> {
  List<SavedPlace>? _places;
  String? _error;
  String? _busyId;

  @override
  void initState() {
    super.initState();
    _refresh();
  }

  Future<void> _refresh() async {
    setState(() => _error = null);
    try {
      final list = await widget.load();
      if (mounted) setState(() => _places = list);
    } catch (_) {
      if (mounted) setState(() => _error = 'Could not load your saved places. Check your connection and try again.');
    }
  }

  Future<void> _remove(SavedPlace p) async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Remove ${p.label}?'),
        content: Text(p.address),
        actions: [
          TextButton(key: const Key('saved_remove_cancel'), onPressed: () => Navigator.of(ctx).pop(false), child: const Text('Keep it')),
          TextButton(key: const Key('saved_remove_confirm'), onPressed: () => Navigator.of(ctx).pop(true), child: const Text('Remove')),
        ],
      ),
    );
    if (yes != true || p.id == null) return;
    setState(() => _busyId = p.id);
    try {
      final list = await widget.delete(p.id!);
      if (mounted) setState(() { _places = list; _busyId = null; });
    } catch (e) {
      if (!mounted) return;
      setState(() => _busyId = null);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))));
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final places = _places;
    return Scaffold(
      appBar: AppBar(title: const Text('Saved places')),
      body: _error != null
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  Text(_error!, key: const Key('saved_error'), textAlign: TextAlign.center, style: TextStyle(color: colors.danger)),
                  const SizedBox(height: 12),
                  FilledButton(key: const Key('saved_retry'), onPressed: _refresh, child: const Text('Try again')),
                ]),
              ),
            )
          : places == null
              ? const Center(child: CircularProgressIndicator())
              : places.isEmpty
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Text('No saved places yet. When you choose a pickup or drop address, save it as Home, Work or any name you like.', key: const Key('saved_empty'), textAlign: TextAlign.center, style: TextStyle(color: colors.textSecondary)),
                      ),
                    )
                  : ListView(
                      padding: const EdgeInsets.all(16),
                      children: [
                        for (final p in places)
                          Card(
                            key: ValueKey('saved_${p.id}'),
                            child: ListTile(
                              leading: Icon(p.label.toLowerCase() == 'home' ? Icons.home_outlined : p.label.toLowerCase() == 'work' ? Icons.work_outline : Icons.place_outlined),
                              title: Text(p.label),
                              subtitle: Text(p.address, maxLines: 2, overflow: TextOverflow.ellipsis),
                              trailing: _busyId == p.id
                                  ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                                  : IconButton(key: ValueKey('saved_delete_${p.id}'), tooltip: 'Remove ${p.label}', icon: const Icon(Icons.delete_outline), onPressed: () => _remove(p)),
                            ),
                          ),
                      ],
                    ),
    );
  }
}
