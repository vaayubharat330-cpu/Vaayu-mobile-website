/// Phone + OTP sign-in for customers and driver partners.
///
/// Flow: [sendOtp] asks the server to send a code (by SMS, or by email while SMS
/// is not set up), then [verifyOtp] exchanges the code for a signed session,
/// which is stored by [SessionManager].
library auth_service;

import '../../core/models/auth_session.dart';
import '../../core/network/api_client.dart';
import '../../core/network/api_error.dart';
import '../../core/session/session_manager.dart';

enum SignInRole { customer, driver }

extension SignInRoleWire on SignInRole {
  /// The value the server expects in `appType`.
  String get appType => this == SignInRole.driver ? 'DRIVER' : 'CUSTOMER';
}

class OtpChallenge {
  final String challengeId;
  final String maskedPhone;
  /// Where the code went when it was emailed (for example `s****@gmail.com`), otherwise null.
  final String? maskedEmail;
  final int resendAfterSeconds;

  const OtpChallenge({required this.challengeId, required this.maskedPhone, this.maskedEmail, required this.resendAfterSeconds});

  /// What to show after "Sent to".
  String get sentTo => maskedEmail ?? maskedPhone;
}

/// Server codes that mean the sign-in needs an email address before a code can be sent.
const emailNeededCodes = {'EMAIL_REQUIRED', 'INVALID_EMAIL'};

class SignInResult {
  final AuthSession session;
  /// Driver profile record id, present when a driver signs in.
  final String? driverProfileId;

  const SignInResult({required this.session, this.driverProfileId});
}

class AuthService {
  final ApiClient _apiClient;
  final SessionManager _sessionManager;

  AuthService({required ApiClient apiClient, required SessionManager sessionManager})
      : _apiClient = apiClient,
        _sessionManager = sessionManager;

  /// Keeps the last 10 digits of an Indian mobile number, or returns null if invalid.
  static String? cleanPhone(String input) {
    final digits = input.replaceAll(RegExp(r'\D'), '');
    if (digits.length < 10) return null;
    final ten = digits.substring(digits.length - 10);
    return RegExp(r'^[6-9]\d{9}$').hasMatch(ten) ? ten : null;
  }

  static final _emailShape = RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]{2,}$');

  /// Sign-in takes a mobile number or the email on the account; sign-up always needs the mobile number.
  /// Returns the request fields that identify the account, or throws a plain message.
  static Map<String, String> loginIdentity(String input, {required bool isSignUp}) {
    final typed = input.trim();
    if (!isSignUp && typed.contains('@')) {
      if (!_emailShape.hasMatch(typed)) throw const ApiException('Enter a valid email address, or your mobile number.');
      return {'identifier': typed.toLowerCase()};
    }
    final clean = cleanPhone(typed);
    if (clean == null) {
      throw ApiException(isSignUp ? 'Enter a valid 10-digit mobile number.' : 'Enter your mobile number or the email on your account.');
    }
    return {'phone': clean};
  }

  Future<OtpChallenge> sendOtp({
    required String phone,
    required SignInRole role,
    bool isSignUp = false,
    String? name,
    String? email,
  }) async {
    final identity = loginIdentity(phone, isSignUp: isSignUp);
    final clean = identity['phone'] ?? '';
    final response = await _apiClient.post('/api/auth/send-otp', body: {
      ...identity,
      'appType': role.appType,
      'isSignUp': isSignUp,
      if (name != null && name.trim().isNotEmpty) 'name': name.trim(),
      if (email != null && email.trim().isNotEmpty) 'email': email.trim(),
    });
    final data = response.data;
    if (!response.isSuccess || data is! Map || data['success'] != true) {
      throw ApiException.fromResponse(response.statusCode, data, 'Could not send the code. Please try again.');
    }
    return OtpChallenge(
      challengeId: data['challengeId']?.toString() ?? '',
      maskedPhone: data['maskedPhone']?.toString() ?? clean,
      maskedEmail: data['maskedEmail']?.toString(),
      resendAfterSeconds: (data['resendAfterSeconds'] as num?)?.toInt() ?? 30,
    );
  }

  Future<SignInResult> verifyOtp({
    required String phone,
    required String otp,
    required SignInRole role,
    bool isSignUp = false,
    String? name,
    String? email,
  }) async {
    final identity = loginIdentity(phone, isSignUp: isSignUp);
    final code = otp.trim();
    if (!RegExp(r'^\d{4,6}$').hasMatch(code)) throw const ApiException('Enter the code you received.');
    final response = await _apiClient.post('/api/auth/verify-otp', body: {
      ...identity,
      'otp': code,
      'appType': role.appType,
      'isSignUp': isSignUp,
      if (name != null && name.trim().isNotEmpty) 'name': name.trim(),
      if (email != null && email.trim().isNotEmpty) 'email': email.trim(),
    });
    final data = response.data;
    if (!response.isSuccess || data is! Map || data['token'] == null) {
      throw ApiException.fromResponse(response.statusCode, data, 'That code did not work. Please try again.');
    }
    final user = data['user'] is Map ? Map<String, dynamic>.from(data['user'] as Map) : <String, dynamic>{};
    final session = AuthSession.fromJwt(data['token'].toString(), additionalProfile: user);
    final expectedRole = role.appType;
    if (session.role != expectedRole) {
      throw ApiException(expectedRole == 'DRIVER'
          ? 'This number is not registered as a VAAYU driver partner.'
          : 'This number belongs to a ${session.role.toLowerCase()} account. Use the matching app.');
    }
    await _sessionManager.establishSession(session);
    return SignInResult(session: session, driverProfileId: data['driverProfileId']?.toString());
  }

  Future<void> signOut() => _sessionManager.clearSession();
}
