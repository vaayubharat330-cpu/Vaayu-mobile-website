import 'package:geolocator/geolocator.dart';
import '../../core/network/api_client.dart';
import '../customer/customer_models.dart';

/// A road route between two points, as the server works it out (/api/routing/calculate).
class RouteLine {
  /// Points along the road, in order, as (lat, lng) pairs.
  final List<(double, double)> points;
  final double distanceKm;
  final double durationMin;

  /// True when the server could not reach a road-routing provider and gave a straight-line estimate.
  final bool estimated;

  const RouteLine({required this.points, required this.distanceKm, required this.durationMin, this.estimated = false});

  static RouteLine? fromJson(Map<String, dynamic> json) {
    final raw = json['polyline'] ?? json['routePoints'];
    final points = <(double, double)>[];
    if (raw is List) {
      for (final p in raw) {
        if (p is List && p.length >= 2 && p[0] is num && p[1] is num) {
          points.add(((p[0] as num).toDouble(), (p[1] as num).toDouble()));
        } else if (p is Map && p['lat'] is num && p['lng'] is num) {
          points.add(((p['lat'] as num).toDouble(), (p['lng'] as num).toDouble()));
        }
      }
    }
    final km = (json['distanceKm'] as num?)?.toDouble();
    final min = (json['durationMin'] as num?)?.toDouble() ?? (json['durationMinutes'] as num?)?.toDouble();
    if (km == null || min == null) return null;
    return RouteLine(
      points: points,
      distanceKm: km,
      durationMin: min,
      estimated: json['isDegraded'] == true || json['routeQuality'] == 'ESTIMATED',
    );
  }
}

/// Why the phone's own location could not be read.
class LocationUnavailable implements Exception {
  final String message;
  const LocationUnavailable(this.message);
  @override
  String toString() => message;
}

/// Road routes, pin-to-address lookups and the phone's own position, shared by both apps.
class MapService {
  final ApiClient _apiClient;
  MapService({required ApiClient apiClient}) : _apiClient = apiClient;

  /// The road route from one point to another. Null if the server has no route.
  Future<RouteLine?> route(double fromLat, double fromLng, double toLat, double toLng, {String? vehicleId}) async {
    final response = await _apiClient.post('/api/routing/calculate', body: {
      'pickupLat': fromLat,
      'pickupLng': fromLng,
      'dropLat': toLat,
      'dropLng': toLng,
      if (vehicleId != null) 'vehicleId': vehicleId,
    });
    if (response.isSuccess && response.data is Map) {
      return RouteLine.fromJson(Map<String, dynamic>.from(response.data as Map));
    }
    return null;
  }

  /// The address at a point on the map. Null if the server cannot name it.
  Future<PlaceResult?> addressAt(double lat, double lng) async {
    final response = await _apiClient.get('/api/geocoding/reverse', queryParameters: {'lat': lat.toString(), 'lng': lng.toString()});
    if (response.isSuccess && response.data is Map) {
      final m = Map<String, dynamic>.from(response.data as Map);
      final address = (m['address'] ?? '').toString().trim();
      final title = (m['title'] ?? '').toString().trim();
      final subtitle = (m['subtitle'] ?? '').toString().trim();
      if (address.isEmpty && title.isEmpty) return null;
      return PlaceResult(
        title: title.isNotEmpty ? title : address,
        subtitle: subtitle,
        address: address.isNotEmpty ? address : [title, subtitle].where((s) => s.isNotEmpty).join(', '),
        lat: lat,
        lng: lng,
      );
    }
    return null;
  }

  /// The phone's current position. Asks for permission if needed; throws [LocationUnavailable] with a reason.
  static Future<(double, double)> myPosition() async {
    if (!await Geolocator.isLocationServiceEnabled()) {
      throw const LocationUnavailable('Location is turned off on this phone. Turn it on, or pick the place on the map.');
    }
    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) permission = await Geolocator.requestPermission();
    if (permission == LocationPermission.denied || permission == LocationPermission.deniedForever) {
      throw const LocationUnavailable('VAAYU is not allowed to read your location. Allow it in settings, or pick the place on the map.');
    }
    final pos = await Geolocator.getPositionStream(locationSettings: const LocationSettings(accuracy: LocationAccuracy.high))
        .first
        .timeout(const Duration(seconds: 15), onTimeout: () => throw const LocationUnavailable('Could not get a GPS fix. Step outside or pick the place on the map.'));
    return (pos.latitude, pos.longitude);
  }
}
