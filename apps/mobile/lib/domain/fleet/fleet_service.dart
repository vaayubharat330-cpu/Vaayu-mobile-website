import 'package:dio/dio.dart';

import '../../core/network/api_client.dart';
import '../../core/network/api_error.dart';
import '../../core/network/idempotency_manager.dart';
import '../../core/session/auth_contracts.dart';

/// Vehicle choices a fleet owner can give a driver. The ids are the server's vehicle ids.
const fleetVehicleChoices = <String, String>{
  'v_2w': 'VAAYU Express 2W',
  'v_3w': 'VAAYU Auto Cargo',
  'v_ace': 'VAAYU Ace',
  'v_pickup_8ft': 'VAAYU Pickup 8ft',
  'v_pickup_9ft': 'VAAYU Pickup 9ft',
  'v_14ft': 'VAAYU 14ft Truck',
};

double _num(dynamic v) => v is num ? v.toDouble() : double.tryParse('$v') ?? 0;

class FleetSummary {
  final int totalVehicles, totalDrivers, onlineDrivers, totalTrips;
  final int? declaredFleetSize;
  final double earningsToday;
  final String? city;
  const FleetSummary({required this.totalVehicles, required this.totalDrivers, required this.onlineDrivers, required this.totalTrips, this.declaredFleetSize, required this.earningsToday, this.city});

  factory FleetSummary.fromJson(Map<String, dynamic> j) => FleetSummary(
        totalVehicles: _num(j['totalVehicles']).toInt(),
        totalDrivers: _num(j['totalDrivers']).toInt(),
        onlineDrivers: _num(j['onlineDrivers']).toInt(),
        totalTrips: _num(j['totalTrips']).toInt(),
        declaredFleetSize: j['declaredFleetSize'] == null ? null : _num(j['declaredFleetSize']).toInt(),
        earningsToday: _num(j['earningsToday']),
        city: j['city']?.toString(),
      );
}

class FleetDriver {
  final String id, name, phone, status;
  final String? vehicleId, vehicleName, vehicleNumber, kycStatus;
  final double todayEarnings;
  const FleetDriver({required this.id, required this.name, required this.phone, required this.status, this.vehicleId, this.vehicleName, this.vehicleNumber, this.kycStatus, required this.todayEarnings});

  bool get isOnline => status.toUpperCase() == 'ONLINE';
  bool get kycApproved => const ['APPROVED', 'VERIFIED'].contains((kycStatus ?? '').toUpperCase());

  factory FleetDriver.fromJson(Map<String, dynamic> j) => FleetDriver(
        id: j['id']?.toString() ?? '',
        name: j['name']?.toString() ?? 'Driver',
        phone: j['phone']?.toString() ?? '',
        status: j['status']?.toString() ?? 'OFFLINE',
        vehicleId: j['vehicleId']?.toString(),
        vehicleName: j['vehicleName']?.toString(),
        vehicleNumber: j['vehicleNumber']?.toString(),
        kycStatus: j['kycStatus']?.toString(),
        todayEarnings: _num(j['todayEarnings']),
      );
}

class FleetOverview {
  final String companyName;
  final bool verified;
  final FleetSummary summary;
  final List<FleetDriver> drivers;
  const FleetOverview({required this.companyName, required this.verified, required this.summary, required this.drivers});
}

/// The fleet owner is the same person and phone number as the driver, so opening My Fleet swaps the driver's
/// sign-in for a fleet one without a second code.
class FleetUnavailable implements Exception {
  final String message;
  final bool notRegistered;
  const FleetUnavailable(this.message, {this.notRegistered = false});
  @override
  String toString() => message;
}

class _FixedToken implements ITokenProvider {
  final String token;
  _FixedToken(this.token);
  @override
  Future<String> getValidToken() async => token;
  @override
  Future<String> refreshToken() async => token;
}

class FleetService {
  final ApiClient _driverClient;
  ApiClient? _fleetClient;
  final Dio? _fleetDio;
  /// [fleetDio] lets tests answer the fleet calls without a network.
  FleetService({required ApiClient driverClient, Dio? fleetDio}) : _driverClient = driverClient, _fleetDio = fleetDio;

  Future<ApiClient> _client() async {
    final existing = _fleetClient;
    if (existing != null) return existing;
    final response = await _driverClient.post('/api/auth/switch-profile', body: {'profile': 'FLEET'});
    final data = response.data;
    if (response.isSuccess && data is Map && data['token'] != null) {
      return _fleetClient = ApiClient(baseUrl: _driverClient.baseUrl, tokenProvider: _FixedToken(data['token'].toString()), idempotencyManager: IdempotencyManager(), dio: _fleetDio);
    }
    final code = data is Map ? data['code']?.toString() : null;
    if (code == 'PROFILE_NOT_REGISTERED') {
      throw const FleetUnavailable('No fleet is registered to this mobile number yet.', notRegistered: true);
    }
    throw FleetUnavailable(apiErrorMessage(data, 'Could not open your fleet. Please try again.'));
  }

  /// Registers a fleet for this driver's mobile number. The new fleet works while "in review".
  Future<void> register({required String companyName, required int fleetSize, String? city}) async {
    final response = await _driverClient.post('/api/auth/register-fleet', body: {'companyName': companyName, 'fleetSize': fleetSize, if (city != null && city.isNotEmpty) 'city': city});
    final data = response.data;
    if (response.isSuccess && data is Map && data['token'] != null) {
      _fleetClient = ApiClient(baseUrl: _driverClient.baseUrl, tokenProvider: _FixedToken(data['token'].toString()), idempotencyManager: IdempotencyManager(), dio: _fleetDio);
      return;
    }
    throw FleetUnavailable(apiErrorMessage(data, 'Could not register your fleet. Please try again.'));
  }

  Future<FleetOverview> load() async {
    final client = await _client();
    final results = await Future.wait([client.get('/api/fleet/profile'), client.get('/api/fleet/summary'), client.get('/api/fleet/drivers')]);
    for (final r in results) {
      final d = r.data;
      if (d is Map && d['error'] is Map && (d['error'] as Map)['code'] == 'FLEET_NOT_APPROVED') {
        throw FleetUnavailable((d['error'] as Map)['message']?.toString() ?? 'Your fleet is waiting for approval.');
      }
      if (!r.isSuccess || d is! Map || d['success'] != true) {
        throw FleetUnavailable(apiErrorMessage(d, 'Could not load your fleet. Please try again.'));
      }
    }
    final owner = Map<String, dynamic>.from((results[0].data as Map)['fleetOwner'] as Map);
    final summary = Map<String, dynamic>.from((results[1].data as Map)['summary'] as Map);
    final drivers = ((results[2].data as Map)['drivers'] as List? ?? const []).whereType<Map>().map((m) => FleetDriver.fromJson(Map<String, dynamic>.from(m))).toList();
    return FleetOverview(
      companyName: owner['companyName']?.toString() ?? 'My fleet',
      verified: (owner['verificationStatus']?.toString().toUpperCase() ?? '') == 'VERIFIED',
      summary: FleetSummary.fromJson(summary),
      drivers: drivers,
    );
  }

  /// Adds a driver to this fleet. They sign in with their own number and upload documents; VAAYU approves them.
  Future<String> addDriver({required String name, required String phone, required String vehicleId, String? vehicleNumber, String? licenseNumber}) async {
    final client = await _client();
    final response = await client.post('/api/fleet/add-driver', body: {
      'name': name.trim(),
      'phone': phone,
      'vehicle_id': vehicleId,
      if (vehicleNumber != null && vehicleNumber.trim().isNotEmpty) 'vehicle_number': vehicleNumber.trim(),
      if (licenseNumber != null && licenseNumber.trim().isNotEmpty) 'license_number': licenseNumber.trim(),
    });
    final data = response.data;
    if (response.isSuccess && data is Map && data['success'] == true) return data['message']?.toString() ?? 'Driver added.';
    throw FleetUnavailable(apiErrorMessage(data, 'Could not add the driver. Please try again.'));
  }

  Future<String> assignVehicle({required String driverId, required String vehicleId}) async {
    final client = await _client();
    final response = await client.post('/api/fleet/assign-driver', body: {'driver_id': driverId, 'vehicle_id': vehicleId});
    final data = response.data;
    if (response.isSuccess && data is Map && data['success'] == true) return data['message']?.toString() ?? 'Vehicle assignment saved.';
    throw FleetUnavailable(apiErrorMessage(data, 'Vehicle assignment failed. Please try again.'));
  }
}
