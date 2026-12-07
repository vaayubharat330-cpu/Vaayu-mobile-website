import '../../core/network/api_client.dart';
import '../../core/network/api_error.dart';

/// One reply from the Vaayu support team on a help request.
class SupportReply {
  final String text;
  final DateTime? at;
  const SupportReply({required this.text, this.at});

  factory SupportReply.fromJson(Map<String, dynamic> json) => SupportReply(
        text: (json['reply'] ?? '').toString(),
        at: DateTime.tryParse((json['timestamp'] ?? '').toString()),
      );
}

/// A help request the signed-in customer or driver raised, with its status and the team's replies.
class SupportTicket {
  final String id;
  final String subject;
  final String? description;
  final String category;
  final String? tripId;
  final String status;
  final DateTime? createdAt;
  final List<SupportReply> replies;

  const SupportTicket({
    required this.id,
    required this.subject,
    required this.category,
    required this.status,
    this.description,
    this.tripId,
    this.createdAt,
    this.replies = const [],
  });

  bool get isResolved => status.toUpperCase() == 'RESOLVED' || status.toUpperCase() == 'CLOSED';

  /// Short ticket number people can read out on a call.
  String get shortId {
    final clean = id.replaceAll(RegExp(r'[^A-Za-z0-9]'), '');
    return clean.length <= 6 ? clean.toUpperCase() : clean.substring(clean.length - 6).toUpperCase();
  }

  String get statusLabel {
    switch (status.toUpperCase()) {
      case 'OPEN':
        return 'Open';
      case 'IN_PROGRESS':
      case 'ASSIGNED':
        return 'Being looked at';
      case 'RESOLVED':
      case 'CLOSED':
        return 'Resolved';
      default:
        return status;
    }
  }

  factory SupportTicket.fromJson(Map<String, dynamic> json) => SupportTicket(
        id: (json['id'] ?? '').toString(),
        subject: (json['subject'] ?? '').toString(),
        description: json['description']?.toString(),
        category: (json['category'] ?? '').toString(),
        tripId: json['tripId']?.toString(),
        status: (json['status'] ?? 'OPEN').toString(),
        createdAt: DateTime.tryParse((json['createdAt'] ?? '').toString()),
        replies: (json['replies'] is List)
            ? (json['replies'] as List).whereType<Map>().map((r) => SupportReply.fromJson(Map<String, dynamic>.from(r))).toList()
            : const [],
      );
}

/// Help topics shown when raising a request. The same list works for customers and drivers.
const List<String> supportTopicsCustomer = [
  'Problem with an order',
  'Payment or wallet',
  'Parcel damaged or missing',
  'Driver behaviour',
  'Account or sign-in',
  'Something else',
];

const List<String> supportTopicsDriver = [
  'Problem with a trip',
  'Earnings or payout',
  'Customer behaviour',
  'Vehicle or documents',
  'Account or sign-in',
  'Something else',
];

/// Talks to the support endpoints: list my requests, raise a new one, ask for a call back.
class SupportService {
  final ApiClient _apiClient;
  SupportService({required ApiClient apiClient}) : _apiClient = apiClient;

  Future<List<SupportTicket>> fetchMyTickets() async {
    final response = await _apiClient.get('/api/support/tickets');
    final data = response.data;
    if (response.isSuccess && data is Map && data['tickets'] is List) {
      return (data['tickets'] as List)
          .whereType<Map>()
          .map((t) => SupportTicket.fromJson(Map<String, dynamic>.from(t)))
          .toList();
    }
    throw ApiException.fromResponse(response.statusCode, data, 'Could not load your help requests.');
  }

  Future<SupportTicket> createTicket({
    required String topic,
    required String subject,
    String? description,
    String? tripId,
  }) async {
    final response = await _apiClient.post('/api/support/tickets/create', body: {
      'category': topic,
      'subject': subject.trim(),
      if (description != null && description.trim().isNotEmpty) 'description': description.trim(),
      if (tripId != null && tripId.isNotEmpty) 'tripId': tripId,
    });
    final data = response.data;
    if (response.isSuccess && data is Map && data['success'] == true && data['ticket'] is Map) {
      return SupportTicket.fromJson(Map<String, dynamic>.from(data['ticket'] as Map));
    }
    throw ApiException.fromResponse(response.statusCode, data, 'Could not send your request. Please try again.');
  }

  /// Returns the message to show (a new request, or the one already open).
  Future<String> requestCallBack({String? reason}) async {
    final response = await _apiClient.post('/api/support/callback-request', body: {
      if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
    });
    final data = response.data;
    if (response.isSuccess && data is Map && data['success'] == true) {
      return (data['message'] ?? 'Request sent. Our team will call you back.').toString();
    }
    throw ApiException.fromResponse(response.statusCode, data, 'Could not send your call-back request.');
  }
}
