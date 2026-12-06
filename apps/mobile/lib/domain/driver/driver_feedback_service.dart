import '../../core/network/api_client.dart';
import '../../core/network/api_error.dart';

/// A driver's rating of the customer after a trip. The server accepts one rating per trip.
class DriverFeedbackService {
  final ApiClient _apiClient;
  DriverFeedbackService({required ApiClient apiClient}) : _apiClient = apiClient;

  static const tags = <String>['Polite', 'Ready at pickup', 'Parcel packed well', 'Hard to reach', 'Wrong address', 'Rude'];

  Future<void> rateCustomer({required String tripId, String? driverId, required int rating, List<String> selectedTags = const [], String notes = ''}) async {
    final response = await _apiClient.post('/api/feedback/submit', body: {
      if (driverId != null) 'driver_id': driverId,
      'trip_id': tripId,
      'rating': rating,
      'tags': selectedTags,
      'notes': notes,
    }, idempotencyKey: 'rate-$tripId');
    final data = response.data;
    if (response.isSuccess && data is Map && data['success'] == true) return;
    if (data is Map && data['error'] is Map && (data['error'] as Map)['code'] == 'ALREADY_RATED') return;
    throw ApiException.fromResponse(response.statusCode, data, 'Could not save your rating. Please try again.');
  }
}
