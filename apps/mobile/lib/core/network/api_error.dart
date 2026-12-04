/// Reads the human-readable message and machine code out of a VAAYU error body.
///
/// The server answers errors either as `{error: "text"}` or as
/// `{error: {code, message}}`; both are handled so a screen never shows a raw map.
library api_error;

String apiErrorMessage(dynamic data, String fallback) {
  if (data is Map) {
    final err = data['error'];
    if (err is Map) {
      final message = err['message'];
      if (message is String && message.trim().isNotEmpty) return message;
    }
    if (err is String && err.trim().isNotEmpty) return err;
    final message = data['message'];
    if (data['success'] == false && message is String && message.trim().isNotEmpty) return message;
  }
  return fallback;
}

String? apiErrorCode(dynamic data) {
  if (data is Map) {
    final err = data['error'];
    if (err is Map && err['code'] != null) return err['code'].toString();
    if (data['code'] != null) return data['code'].toString();
  }
  return null;
}

/// A refused or failed API call, carrying the server's message for the user.
class ApiException implements Exception {
  final String message;
  final String? code;
  final int statusCode;

  const ApiException(this.message, {this.code, this.statusCode = 0});

  factory ApiException.fromResponse(int statusCode, dynamic data, String fallback) =>
      ApiException(apiErrorMessage(data, fallback), code: apiErrorCode(data), statusCode: statusCode);

  @override
  String toString() => message;
}
