import 'geo.dart';

/// Where the driver is heading right now, from the server's /api/trips/:id/live-eta.
enum EtaPhase { searching, toPickup, atPickup, toDrop, returning, done, unknown }

EtaPhase _phase(Object? raw) => switch (raw) {
      'SEARCHING' => EtaPhase.searching,
      'PICKUP' => EtaPhase.toPickup,
      'AT_PICKUP' => EtaPhase.atPickup,
      'DELIVERY' => EtaPhase.toDrop,
      'RETURN' => EtaPhase.returning,
      'TERMINATED' => EtaPhase.done,
      _ => EtaPhase.unknown,
    };

GeoPoint? _point(Object? raw) {
  if (raw is Map && raw['lat'] is num && raw['lng'] is num) return ((raw['lat'] as num).toDouble(), (raw['lng'] as num).toDouble());
  return null;
}

List<GeoPoint> _points(Object? raw) {
  final out = <GeoPoint>[];
  if (raw is List) {
    for (final p in raw) {
      if (p is List && p.length >= 2 && p[0] is num && p[1] is num) {
        out.add(((p[0] as num).toDouble(), (p[1] as num).toDouble()));
      } else if (p is Map && p['lat'] is num && p['lng'] is num) {
        out.add(((p['lat'] as num).toDouble(), (p['lng'] as num).toDouble()));
      }
    }
  }
  return out;
}

/// A live arrival estimate. Provider-neutral: the server fills it from Google, OSRM or its own estimate.
class LiveEta {
  final EtaPhase phase;

  /// Minutes until the driver reaches [target], including expected traffic. Null while searching.
  final int? etaMinutes;

  /// When at the pickup: minutes the delivery itself should take.
  final int? deliveryEtaMinutes;
  final double? distanceKm;
  final DateTime? arrivalAt;
  final GeoPoint? target;
  final String? targetAddress;

  /// True within about 150 m of [target].
  final bool nearTarget;

  /// True when the minutes come from live traffic (Google), false when estimated from the time of day.
  final bool trafficAware;

  /// The road from the driver to [target], when the server gives one.
  final List<GeoPoint> route;
  final DateTime receivedAt;

  const LiveEta({
    required this.phase,
    required this.receivedAt,
    this.etaMinutes,
    this.deliveryEtaMinutes,
    this.distanceKm,
    this.arrivalAt,
    this.target,
    this.targetAddress,
    this.nearTarget = false,
    this.trafficAware = false,
    this.route = const [],
  });

  static LiveEta? fromJson(Map<String, dynamic> json, {DateTime? now}) {
    if (json['success'] != true) return null;
    return LiveEta(
      phase: _phase(json['phase']),
      receivedAt: now ?? DateTime.now(),
      etaMinutes: (json['etaMinutes'] as num?)?.round(),
      deliveryEtaMinutes: (json['deliveryEtaMinutes'] as num?)?.round(),
      distanceKm: (json['distanceKm'] as num?)?.toDouble(),
      arrivalAt: DateTime.tryParse((json['arrivalAt'] ?? '').toString())?.toLocal(),
      target: _point(json['target']),
      targetAddress: json['targetAddress']?.toString(),
      nearTarget: json['nearTarget'] == true,
      trafficAware: json['trafficAware'] == true,
      route: _points(json['routePoints']),
    );
  }

  /// Minutes left now, counting down between server updates so the number does not sit still.
  int? minutesLeft(DateTime now) {
    final m = etaMinutes;
    if (m == null) return null;
    final passed = now.difference(receivedAt).inSeconds / 60;
    return (m - passed).round().clamp(1, 1 << 20);
  }
}

String clockTime(DateTime t) {
  final h = t.hour % 12 == 0 ? 12 : t.hour % 12;
  final m = t.minute.toString().padLeft(2, '0');
  return '$h:$m ${t.hour < 12 ? 'AM' : 'PM'}';
}

/// One line for the customer, the way ride apps put it.
String customerEtaLine(LiveEta eta, DateTime now) {
  final left = eta.minutesLeft(now);
  final at = eta.arrivalAt == null ? '' : ' · ${clockTime(eta.arrivalAt!)}';
  return switch (eta.phase) {
    EtaPhase.searching => 'Finding the nearest driver',
    EtaPhase.toPickup => eta.nearTarget ? 'Driver is arriving now' : 'Driver arrives in ${left ?? '-'} min$at',
    EtaPhase.atPickup => eta.deliveryEtaMinutes == null ? 'Driver is at the pickup' : 'Driver is at the pickup · delivery takes about ${eta.deliveryEtaMinutes} min',
    EtaPhase.toDrop => eta.nearTarget ? 'Parcel is arriving now' : 'Parcel arrives in ${left ?? '-'} min$at',
    EtaPhase.returning => eta.nearTarget ? 'Parcel is almost back at the pickup' : 'Parcel back at the pickup in ${left ?? '-'} min$at',
    EtaPhase.done || EtaPhase.unknown => '',
  };
}

/// One line for the driver.
String driverEtaLine(LiveEta eta, DateTime now) {
  final left = eta.minutesLeft(now);
  final km = eta.distanceKm == null ? '' : ' · ${eta.distanceKm!.toStringAsFixed(eta.distanceKm! < 10 ? 1 : 0)} km';
  return switch (eta.phase) {
    EtaPhase.toPickup => eta.nearTarget ? 'You are at the pickup' : 'Pickup in ${left ?? '-'} min$km',
    EtaPhase.atPickup => eta.deliveryEtaMinutes == null ? 'At the pickup' : 'Delivery will take about ${eta.deliveryEtaMinutes} min',
    EtaPhase.toDrop => eta.nearTarget ? 'You are at the drop' : 'Drop in ${left ?? '-'} min$km',
    EtaPhase.returning => eta.nearTarget ? 'You are back at the pickup' : 'Back to pickup in ${left ?? '-'} min$km',
    _ => '',
  };
}

/// A free vehicle near the customer, as the server shares it (position to about 100 m, no driver details).
class NearbyVehicle {
  final String vehicleId;
  final GeoPoint at;
  final double heading;
  final double distanceKm;
  final int? etaMinutes;

  const NearbyVehicle({required this.vehicleId, required this.at, this.heading = 0, this.distanceKm = 0, this.etaMinutes});

  static NearbyVehicle? fromJson(Map<String, dynamic> json) {
    final lat = json['lat'], lng = json['lng'];
    if (lat is! num || lng is! num) return null;
    return NearbyVehicle(
      vehicleId: (json['vehicleId'] ?? '').toString(),
      at: (lat.toDouble(), lng.toDouble()),
      heading: (json['heading'] as num?)?.toDouble() ?? 0,
      distanceKm: (json['distanceKm'] as num?)?.toDouble() ?? 0,
      etaMinutes: (json['etaMinutes'] as num?)?.round(),
    );
  }
}

/// A place the customer saved (Home, Work...) or used recently.
class SavedPlace {
  final String? id;
  final String label;
  final String address;
  final GeoPoint at;

  const SavedPlace({this.id, required this.label, required this.address, required this.at});

  bool get isSaved => id != null;

  static SavedPlace? fromJson(Map<String, dynamic> json, {bool recent = false}) {
    final lat = json['lat'], lng = json['lng'];
    final address = (json['address'] ?? '').toString().trim();
    if (lat is! num || lng is! num || address.isEmpty) return null;
    return SavedPlace(
      id: recent ? null : json['id']?.toString(),
      label: recent ? '' : (json['label'] ?? '').toString(),
      address: address,
      at: (lat.toDouble(), lng.toDouble()),
    );
  }
}
