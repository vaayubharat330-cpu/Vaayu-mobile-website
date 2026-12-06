import '../../core/network/api_client.dart';
import '../../core/network/api_error.dart';

/// One message in the chat between the sender and the driver of a trip.
class ChatMessage {
  final String id;
  final String senderRole;
  final String senderName;
  final String text;
  final DateTime? at;

  const ChatMessage({required this.id, required this.senderRole, required this.senderName, required this.text, this.at});

  bool isMine(String myRole) => senderRole.toUpperCase() == myRole.toUpperCase();

  static ChatMessage? fromJson(Map<String, dynamic> json) {
    final text = (json['messageText'] ?? json['text'] ?? '').toString();
    if (text.trim().isEmpty) return null;
    return ChatMessage(
      id: (json['id'] ?? '').toString(),
      senderRole: (json['senderRole'] ?? '').toString(),
      senderName: (json['senderName'] ?? '').toString(),
      text: text,
      at: DateTime.tryParse((json['timestamp'] ?? '').toString())?.toLocal(),
    );
  }
}

/// Reads and sends the messages of one trip. The server only lets the trip's own sender, receiver and driver in.
class TripChatService {
  final ApiClient _apiClient;
  TripChatService({required ApiClient apiClient}) : _apiClient = apiClient;

  Future<List<ChatMessage>> messages(String tripId) async {
    final response = await _apiClient.get('/api/chat/messages', queryParameters: {'tripId': tripId});
    final data = response.data;
    if (response.isSuccess && data is Map && data['messages'] is List) {
      return (data['messages'] as List)
          .whereType<Map>()
          .map((m) => ChatMessage.fromJson(Map<String, dynamic>.from(m)))
          .whereType<ChatMessage>()
          .toList();
    }
    throw ApiException.fromResponse(response.statusCode, data, 'Could not load the messages.');
  }

  Future<ChatMessage> send(String tripId, String text) async {
    final response = await _apiClient.post('/api/chat/send', body: {'tripId': tripId, 'messageText': text.trim()});
    final data = response.data;
    if (response.isSuccess && data is Map && data['success'] == true && data['message'] is Map) {
      final m = ChatMessage.fromJson(Map<String, dynamic>.from(data['message'] as Map));
      if (m != null) return m;
    }
    throw ApiException.fromResponse(response.statusCode, data, 'Could not send your message.');
  }
}
