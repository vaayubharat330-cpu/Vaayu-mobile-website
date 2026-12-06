import '../../core/network/api_client.dart';
import '../../core/network/api_error.dart';

/// The customer's own details and notification choices, as the server keeps them.
class CustomerProfile {
  final String name;
  final String phone;
  final String email;
  final String city;
  final bool notifySms;
  final bool notifyWhatsapp;

  const CustomerProfile({
    required this.name,
    required this.phone,
    required this.email,
    required this.city,
    this.notifySms = true,
    this.notifyWhatsapp = false,
  });

  factory CustomerProfile.fromJson(Map<String, dynamic> json) {
    final prefs = json['preferences'] is Map ? Map<String, dynamic>.from(json['preferences'] as Map) : const <String, dynamic>{};
    return CustomerProfile(
      name: (json['name'] ?? '').toString(),
      phone: (json['phone'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      city: (json['city'] ?? '').toString(),
      notifySms: prefs['notifySms'] != false,
      notifyWhatsapp: prefs['notifyWhatsapp'] == true,
    );
  }
}

class ProfileService {
  final ApiClient _apiClient;
  ProfileService({required ApiClient apiClient}) : _apiClient = apiClient;

  Future<CustomerProfile> load() async {
    final response = await _apiClient.get('/api/customer/profile');
    final data = response.data;
    if (response.isSuccess && data is Map && data['profile'] is Map) {
      return CustomerProfile.fromJson(Map<String, dynamic>.from(data['profile'] as Map));
    }
    throw ApiException.fromResponse(response.statusCode, data, 'Could not load your details.');
  }

  Future<CustomerProfile> save({required String name, required String email, required String city, required bool notifySms, required bool notifyWhatsapp}) async {
    final response = await _apiClient.post('/api/customer/profile', body: {
      'name': name.trim(),
      'email': email.trim(),
      'city': city.trim(),
      'preferences': {'notifySms': notifySms, 'notifyWhatsapp': notifyWhatsapp},
    });
    final data = response.data;
    if (response.isSuccess && data is Map && data['success'] == true) {
      final p = data['profile'];
      if (p is Map) return CustomerProfile.fromJson(Map<String, dynamic>.from(p));
      return load();
    }
    throw ApiException.fromResponse(response.statusCode, data, 'Could not save your details.');
  }
}
