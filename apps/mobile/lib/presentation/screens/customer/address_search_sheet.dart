import 'dart:async';
import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import '../../../core/network/api_error.dart';
import '../../../core/theme/vaayu_colors.dart';
import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/customer/customer_models.dart';
import '../../../domain/maps/live_eta.dart';
import 'map_pin_picker_screen.dart';
import '../../../core/i18n/app_language.dart';

typedef PlaceSearch = Future<List<PlaceResult>> Function(String query);

/// The customer's saved and recent places. Each call may fail; the sheet then simply shows fewer rows.
class PlacesSource {
  final Future<List<SavedPlace>> Function() saved;
  final Future<List<SavedPlace>> Function() recent;
  final Future<List<SavedPlace>> Function(String label, SavedPlace place) save;
  final Future<List<SavedPlace>> Function(String id) delete;
  const PlacesSource({required this.saved, required this.recent, required this.save, required this.delete});
}

PlaceResult placeFromSaved(SavedPlace p) {
  final parts = p.address.split(',');
  return PlaceResult(
    title: p.isSaved ? p.label : parts.first.trim(),
    subtitle: p.isSaved ? p.address : parts.skip(1).join(',').trim(),
    address: p.address,
    lat: p.at.$1,
    lng: p.at.$2,
  );
}

/// Full-height sheet where the customer types an address and picks one of the server's matches.
class AddressSearchSheet extends StatefulWidget {
  final String title;
  final PlaceSearch search;

  /// Looks up the address at a map point. When given, the sheet offers "Use my current location"
  /// and "Pick on the map".
  final AddressAt? addressAt;

  /// Where the map opens (the address already chosen, or the other end of the trip).
  final (double, double)? mapStart;
  final MyPosition? myPosition;

  /// Saved (Home, Work...) and recent places, shown before anything is typed.
  final PlacesSource? places;

  const AddressSearchSheet({super.key, required this.title, required this.search, this.addressAt, this.mapStart, this.myPosition, this.places});

  /// Opens the sheet and returns the chosen place, or null if it was closed.
  static Future<PlaceResult?> show(BuildContext context,
      {required String title, required PlaceSearch search, AddressAt? addressAt, (double, double)? mapStart, MyPosition? myPosition, PlacesSource? places}) {
    return showModalBottomSheet<PlaceResult>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => AddressSearchSheet(title: title, search: search, addressAt: addressAt, mapStart: mapStart, myPosition: myPosition, places: places),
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
  List<SavedPlace> _saved = const [];
  List<SavedPlace> _recent = const [];

  @override
  void initState() {
    super.initState();
    _loadPlaces();
  }

  Future<void> _loadPlaces() async {
    final src = widget.places;
    if (src == null) return;
    final results = await Future.wait([src.saved().catchError((_) => <SavedPlace>[]), src.recent().catchError((_) => <SavedPlace>[])]);
    if (!mounted) return;
    setState(() {
      _saved = results[0];
      // A recent place that is already saved shows once, under its saved name.
      _recent = results[1].where((r) => !_saved.any((s) => _same(s, r))).toList();
    });
  }

  static bool _same(SavedPlace a, SavedPlace b) => (a.at.$1 - b.at.$1).abs() < 0.0005 && (a.at.$2 - b.at.$2).abs() < 0.0005;

  Future<void> _savePlace(SavedPlace place) async {
    final label = await showDialog<String>(context: context, builder: (_) => _SaveLabelDialog(address: place.address));
    if (label == null || !mounted) return;
    try {
      final saved = await widget.places!.save(label, place);
      if (!mounted) return;
      setState(() {
        _saved = saved;
        _recent = _recent.where((r) => !saved.any((s) => _same(s, r))).toList();
      });
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(key: const Key('place_saved'), content: Text('Saved as $label')));
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))));
    }
  }

  Future<void> _deletePlace(SavedPlace place) async {
    try {
      final saved = await widget.places!.delete(place.id!);
      if (!mounted) return;
      setState(() => _saved = saved);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))));
    }
  }

  IconData _iconFor(String label) {
    final l = label.toLowerCase();
    if (l.contains('home')) return Icons.home_outlined;
    if (l.contains('work') || l.contains('office')) return Icons.work_outline;
    return Icons.star_outline;
  }

  Widget _placesList(VaayuColors colors) {
    final rows = <Widget>[];
    if (_saved.isNotEmpty) {
      rows.add(_Header(text: 'Saved places', color: colors.textSecondary));
      for (var i = 0; i < _saved.length; i++) {
        final p = _saved[i];
        rows.add(ListTile(
          key: ValueKey('saved_place_$i'),
          leading: Icon(_iconFor(p.label), color: colors.primary),
          title: Text(p.label, style: TextStyle(color: colors.textPrimary, fontWeight: FontWeight.w600)),
          subtitle: Text(p.address, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(color: colors.textSecondary)),
          trailing: IconButton(
            key: ValueKey('saved_place_delete_$i'),
            tooltip: 'Remove ${p.label}',
            icon: Icon(Icons.close, color: colors.textSecondary),
            onPressed: () => _deletePlace(p),
          ),
          onTap: () => Navigator.of(context).pop(placeFromSaved(p)),
        ));
      }
    }
    if (_recent.isNotEmpty) {
      rows.add(_Header(text: 'Recent', color: colors.textSecondary));
      for (var i = 0; i < _recent.length; i++) {
        final p = _recent[i];
        final place = placeFromSaved(p);
        rows.add(ListTile(
          key: ValueKey('recent_place_$i'),
          leading: Icon(Icons.history, color: colors.textSecondary),
          title: Text(place.title, style: TextStyle(color: colors.textPrimary)),
          subtitle: place.subtitle.isEmpty ? null : Text(place.subtitle, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: colors.textSecondary)),
          trailing: IconButton(
            key: ValueKey('recent_place_save_$i'),
            tooltip: tr('Save this place'),
            icon: Icon(Icons.bookmark_add_outlined, color: colors.secondary),
            onPressed: () => _savePlace(p),
          ),
          onTap: () => Navigator.of(context).pop(place),
        ));
      }
    }
    if (rows.isEmpty) return _Message(text: 'Type at least 2 letters to search.', color: colors.textSecondary);
    return ListView(children: rows);
  }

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

  /// A Google suggestion has no coordinates yet: get them (one Google call) before the booking uses the place.
  Future<void> _choose(PlaceResult place) async {
    if (!place.needsResolve) {
      Navigator.of(context).pop(place);
      return;
    }
    try {
      final resolved = await place.resolve();
      if (!mounted) return;
      if (resolved != null) {
        Navigator.of(context).pop(resolved);
        return;
      }
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
      return;
    } catch (_) {}
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('Could not get this place right now. Try another or pick it on the map.'))));
  }

  Future<void> _openMap({required bool atMe}) async {
    final place = await MapPinPickerScreen.open(
      context,
      title: widget.title,
      addressAt: widget.addressAt!,
      start: atMe ? null : widget.mapStart,
      startAtMyLocation: atMe,
      myPosition: widget.myPosition,
    );
    if (place != null && mounted) Navigator.of(context).pop(place);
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
                decoration: InputDecoration(
                  hintText: tr('Area, street, landmark or building'),
                  prefixIcon: const Icon(Icons.search),
                ),
                onChanged: _onChanged,
                onSubmitted: _runSearch,
              ),
            ),
            const SizedBox(height: VaayuSpacing.sm),
            if (widget.addressAt != null && !typed) ...[
              ListTile(
                key: const ValueKey('address_use_my_location'),
                leading: Icon(Icons.my_location, color: colors.primary),
                title: Text(tr('Use my current location'), style: TextStyle(color: colors.textPrimary, fontWeight: FontWeight.w600)),
                subtitle: Text(tr('Then fine-tune the pin on the map'), style: TextStyle(color: colors.textSecondary)),
                onTap: () => _openMap(atMe: true),
              ),
              ListTile(
                key: const ValueKey('address_pick_on_map'),
                leading: Icon(Icons.map_outlined, color: colors.primary),
                title: Text(tr('Pick on the map'), style: TextStyle(color: colors.textPrimary, fontWeight: FontWeight.w600)),
                subtitle: Text(tr('Drop a pin on the exact building or gate'), style: TextStyle(color: colors.textSecondary)),
                onTap: () => _openMap(atMe: false),
              ),
              Divider(height: 1, color: colors.border),
            ],
            if (_loading) const LinearProgressIndicator(minHeight: 2),
            Expanded(
              child: _error != null
                  ? _Message(text: _error!, color: colors.danger)
                  : !typed
                      ? _placesList(colors)
                      : _results.isEmpty && !_loading
                          ? Column(children: [
                              _Message(text: 'No match found. Try a nearby landmark or area name, or drop a pin on the map.', color: colors.textSecondary),
                              if (widget.addressAt != null)
                                TextButton.icon(
                                  key: const ValueKey('address_empty_pick_on_map'),
                                  onPressed: () => _openMap(atMe: false),
                                  icon: Icon(Icons.map_outlined, color: colors.primary),
                                  label: Text(tr('Pick on the map'), style: TextStyle(color: colors.primary, fontWeight: FontWeight.w600)),
                                ),
                            ])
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
                                  onTap: () => _choose(place),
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

class _Header extends StatelessWidget {
  final String text;
  final Color color;
  const _Header({required this.text, required this.color});
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(VaayuSpacing.md, VaayuSpacing.md, VaayuSpacing.md, 4),
        child: Text(text, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: color)),
      );
}

/// Asks what to call a place: Home, Work, or a name the customer types.
class _SaveLabelDialog extends StatefulWidget {
  final String address;
  const _SaveLabelDialog({required this.address});
  @override
  State<_SaveLabelDialog> createState() => _SaveLabelDialogState();
}

class _SaveLabelDialogState extends State<_SaveLabelDialog> {
  String _choice = 'Home';
  final TextEditingController _other = TextEditingController();

  @override
  void dispose() {
    _other.dispose();
    super.dispose();
  }

  String? get _label {
    if (_choice != 'Other') return _choice;
    final t = _other.text.trim();
    return t.isEmpty || t.length > 40 ? null : t;
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(tr('Save this place')),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(widget.address, maxLines: 3, overflow: TextOverflow.ellipsis),
        const SizedBox(height: VaayuSpacing.md),
        Wrap(spacing: 8, children: [
          for (final c in const ['Home', 'Work', 'Other'])
            ChoiceChip(key: ValueKey('save_label_$c'), label: Text(c), selected: _choice == c, onSelected: (_) => setState(() => _choice = c)),
        ]),
        if (_choice == 'Other')
          TextField(
            key: const ValueKey('save_label_other'),
            controller: _other,
            maxLength: 40,
            decoration: InputDecoration(hintText: tr('Name, e.g. Shop or Warehouse')),
            onChanged: (_) => setState(() {}),
          ),
      ]),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(tr('Cancel'))),
        FilledButton(key: const ValueKey('save_label_confirm'), onPressed: _label == null ? null : () => Navigator.of(context).pop(_label), child: Text(tr('Save'))),
      ],
    );
  }
}
