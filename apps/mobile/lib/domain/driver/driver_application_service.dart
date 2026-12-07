/// New-driver application: the same server steps as the web driver page.
/// 1. send a code to the phone (POST /api/auth/send-otp, appType DRIVER)
/// 2. verify it for registration (POST /api/driver/register/verify-phone) -> verificationId, no login
/// 3. upload each required photo (POST /api/driver/register/document)
/// 4. file the application (POST /api/driver/register); an admin approves it before the driver can sign in.
library driver_application_service;

import '../../core/network/api_client.dart';
import '../../core/network/api_error.dart';

/// Photos the server requires, in the order the app asks for them.
const driverApplicationPhotos = <String, String>{
  'vehicle_photo': 'Vehicle photo (number plate visible)',
  'rc_front': 'RC card (front)',
  'license_front': 'Driving licence (front)',
  'driver_selfie': 'Your selfie',
};

class DriverApplication {
  String name = '';
  String phone = '';
  String email = '';
  String city = 'Hyderabad';
  String vehicleId = '';
  String licenseNumber = '';
  /// Code of the driver who suggested Vaayu (optional).
  String referralCode = '';
  String vehicleNumber = '';
  bool ownVehicle = true;
  String rcOwnerName = '';
  bool ownerConsent = false;

  /// docKey -> data URI of the compressed JPEG.
  final Map<String, String> photos = {};

  List<String> get missingPhotos => driverApplicationPhotos.keys.where((k) => !photos.containsKey(k)).toList();
}

class ApplicationStatus {
  final String status; // NONE, PENDING, APPROVED, REJECTED
  final String? reason;
  final String? applicationId;
  const ApplicationStatus(this.status, {this.reason, this.applicationId});
}

class DriverApplicationService {
  final ApiClient _api;
  DriverApplicationService(this._api);

  static String? cleanPhone(String input) {
    final digits = input.replaceAll(RegExp(r'\D'), '');
    final ten = digits.length > 10 ? digits.substring(digits.length - 10) : digits;
    return RegExp(r'^[6-9]\d{9}$').hasMatch(ten) ? ten : null;
  }

  static bool validVehicleNumber(String input) =>
      RegExp(r'^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$').hasMatch(input.replaceAll(RegExp(r'\s'), '').toUpperCase());

  /// Sends the verification code. Returns where it went (masked email or phone).
  Future<String> sendCode(DriverApplication app) async {
    final response = await _api.post('/api/auth/send-otp', body: {
      'phone': app.phone,
      'appType': 'DRIVER',
      'isSignUp': true,
      'name': app.name,
      if (app.email.trim().isNotEmpty) 'email': app.email.trim(),
    });
    final data = response.data;
    if (!response.isSuccess || data is! Map || data['success'] != true) {
      throw ApiException.fromResponse(response.statusCode, data, 'Could not send the verification code.');
    }
    return (data['maskedEmail'] ?? data['maskedPhone'] ?? '+91 ${app.phone}').toString();
  }

  /// Verifies the code for registration and returns the verificationId (valid for a short time).
  Future<String> verifyPhone(String phone, String code) async {
    final response = await _api.post('/api/driver/register/verify-phone', body: {'phone': phone, 'otp': code.trim()});
    final data = response.data;
    if (!response.isSuccess || data is! Map || data['success'] != true || data['verificationId'] == null) {
      throw ApiException.fromResponse(response.statusCode, data, 'That code did not work. Please try again.');
    }
    return data['verificationId'].toString();
  }

  Future<void> uploadPhoto(String phone, String verificationId, String docKey, String dataUri) async {
    final response = await _api.post('/api/driver/register/document', body: {
      'phone': phone,
      'verificationId': verificationId,
      'docKey': docKey,
      'image': dataUri,
    });
    final data = response.data;
    if (!response.isSuccess || data is! Map || data['success'] != true) {
      throw ApiException.fromResponse(response.statusCode, data, 'A photo could not be sent. Try again.');
    }
  }

  /// Files the application and returns its reference.
  Future<String> submit(DriverApplication app, String verificationId) async {
    final response = await _api.post('/api/driver/register', body: {
      'name': app.name,
      'phone': app.phone,
      if (app.email.trim().isNotEmpty) 'email': app.email.trim(),
      'city': app.city,
      'vehicleId': app.vehicleId,
      'licenseNumber': app.licenseNumber.trim().toUpperCase(),
      'vehicleNumber': app.vehicleNumber.replaceAll(RegExp(r'\s'), '').toUpperCase(),
      if (app.referralCode.trim().isNotEmpty) 'referralCode': app.referralCode.trim().toUpperCase(),
      'ownershipType': app.ownVehicle ? 'SELF' : 'THIRD_PARTY',
      'rcOwnerName': app.ownVehicle ? app.name : app.rcOwnerName,
      'ownerConsent': app.ownVehicle ? true : app.ownerConsent,
      'verificationId': verificationId,
    });
    final data = response.data;
    if (!response.isSuccess || data is! Map || data['success'] != true) {
      throw ApiException.fromResponse(response.statusCode, data, 'The application could not be submitted.');
    }
    final application = data['application'];
    return application is Map && application['id'] != null ? application['id'].toString() : '';
  }

  Future<ApplicationStatus> status(String phone) async {
    final response = await _api.get('/api/driver/application-status', queryParameters: {'phone': phone});
    final data = response.data;
    if (!response.isSuccess || data is! Map) {
      throw ApiException.fromResponse(response.statusCode, data, 'Could not check the application right now.');
    }
    return ApplicationStatus(
      (data['status'] ?? 'NONE').toString().toUpperCase(),
      reason: data['reason']?.toString(),
    );
  }
}
