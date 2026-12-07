import '../../core/network/api_client.dart';

/// An offer from a VAAYU partner shown on the booking screen.
class Offer {
  final String id;
  final String title;
  final String businessName;
  final String description;
  final String? actionUrl;
  const Offer({required this.id, required this.title, required this.businessName, this.description = '', this.actionUrl});

  static List<Offer> listFrom(dynamic raw) {
    if (raw is! List) return const [];
    return [
      for (final e in raw)
        if (e is Map && '${e['title'] ?? ''}'.trim().isNotEmpty && '${e['status'] ?? 'ACTIVE'}'.toUpperCase() == 'ACTIVE')
          Offer(
            id: '${e['id'] ?? e['adId'] ?? ''}',
            title: '${e['title']}'.trim(),
            businessName: '${e['businessName'] ?? ''}'.trim(),
            description: '${e['description'] ?? e['subtitle'] ?? ''}'.trim(),
            actionUrl: e['actionUrl'] is String && (e['actionUrl'] as String).isNotEmpty ? e['actionUrl'] as String : null,
          ),
    ];
  }
}

class OffersService {
  final ApiClient _apiClient;
  OffersService({required ApiClient apiClient}) : _apiClient = apiClient;

  /// Active offers. An empty list on any failure: the strip simply does not show.
  Future<List<Offer>> active() async {
    try {
      final response = await _apiClient.get('/api/advertisements/active');
      if (response.isSuccess && response.data is Map) return Offer.listFrom((response.data as Map)['advertisements']);
    } catch (_) {}
    return const [];
  }

  Future<void> clicked(String id) async {
    try {
      await _apiClient.post('/api/advertisements/click', body: {'adId': id});
    } catch (_) {}
  }
}
