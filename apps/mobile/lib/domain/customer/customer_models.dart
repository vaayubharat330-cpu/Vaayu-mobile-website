/// Models representing Customer domain trip requests, estimates, and bookings.
library customer_models;

import '../../core/text/brand_text.dart';

/// An extra stop on the way: a pickup or a drop, chosen with a pin. It costs nothing by itself;
/// the price follows the whole route through every stop.
class TripStopInput {
  final bool isPickup;
  final String address;
  final double lat;
  final double lng;

  /// Mobile of the person at this stop. The stop's code goes to them; blank means the customer holds it.
  final String? contactPhone;
  const TripStopInput({required this.isPickup, required this.address, required this.lat, required this.lng, this.contactPhone});

  TripStopInput copyWith({bool? isPickup, String? contactPhone, bool clearPhone = false}) =>
      TripStopInput(isPickup: isPickup ?? this.isPickup, address: address, lat: lat, lng: lng, contactPhone: clearPhone ? null : (contactPhone ?? this.contactPhone));

  Map<String, dynamic> toJson() => {
        'type': isPickup ? 'PICKUP' : 'DROP',
        'address': address,
        'lat': lat,
        'lng': lng,
        if (contactPhone != null && contactPhone!.trim().isNotEmpty) 'contactPhone': contactPhone!.trim(),
      };

  /// Most extra stops one order can have (the server enforces the same).
  static const int max = 3;
}

class TripEstimateRequest {
  final double pickupLat;
  final double pickupLng;
  final double dropLat;
  final double dropLng;
  final String? vehicleId;
  final int helperCount;
  final int extraDropsCount;
  final bool isOutstation;
  final int waitingTimeMinutes;
  final List<TripStopInput> stops;
  /// Out through the stops and back to the pickup. The server checks the route really returns.
  final bool roundTrip;

  const TripEstimateRequest({
    required this.pickupLat,
    required this.pickupLng,
    required this.dropLat,
    required this.dropLng,
    this.vehicleId,
    this.helperCount = 0,
    this.extraDropsCount = 0,
    this.isOutstation = false,
    this.waitingTimeMinutes = 0,
    this.stops = const [],
    this.roundTrip = false,
  });

  Map<String, dynamic> toJson() {
    return {
      if (stops.isNotEmpty) 'intermediateStops': stops.map((s) => s.toJson()).toList(),
      if (roundTrip) 'roundTrip': true,
      'pickupLat': pickupLat,
      'pickupLng': pickupLng,
      'dropLat': dropLat,
      'dropLng': dropLng,
      if (vehicleId != null) 'vehicleId': vehicleId,
      'helperCount': helperCount,
      'extraDropsCount': extraDropsCount,
      'isOutstation': isOutstation,
      'waitingTimeMinutes': waitingTimeMinutes,
    };
  }
}

class FareEstimateResult {
  final bool success;
  final double? estimatedFare;
  final double? distanceKm;
  final double? durationMins;
  final String? vehicleId;
  final Map<String, dynamic>? fareBreakdown;
  final Map<String, double>? tierFares;
  /// Vehicles that cannot do this route (too long for the vehicle type), with the reason to show.
  final Map<String, String> unavailable;
  /// Unpaid cancellation fee that will be added to this booking.
  final double previousCancellationFee;
  /// Trip leaves Hyderabad and is long enough to carry the outstation charge.
  final bool isOutstation;
  final String? error;

  const FareEstimateResult({
    required this.success,
    this.estimatedFare,
    this.distanceKm,
    this.durationMins,
    this.vehicleId,
    this.fareBreakdown,
    this.tierFares,
    this.unavailable = const {},
    this.previousCancellationFee = 0,
    this.isOutstation = false,
    this.error,
  });

  factory FareEstimateResult.fromJson(Map<String, dynamic> json) {
    final selected = json['selectedEstimate'] is Map<String, dynamic>
        ? json['selectedEstimate'] as Map<String, dynamic>
        : null;
    final rawEstimates = json['estimates'] is List ? json['estimates'] as List : null;
    Map<String, double>? parsedTiers;
    final unavailable = <String, String>{};
    if (rawEstimates != null) {
      final map = <String, double>{};
      for (final item in rawEstimates) {
        if (item is Map) {
          final id = item['vehicleId']?.toString();
          if (id != null && item['serviceable'] == false) {
            unavailable[id] = item['unavailableReason']?.toString() ?? 'Not available for this trip.';
          }
          final fare = (item['totalFare'] as num?)?.toDouble() ??
              (item['estimatedFare'] as num?)?.toDouble();
          if (id != null && fare != null) {
            map[id] = fare;
          }
        }
      }
      if (map.isNotEmpty) parsedTiers = map;
    }

    final rawFare = json['estimatedFare'] ?? selected?['totalFare'];
    final rawDuration = json['durationMins'] ?? json['durationMin'] ?? selected?['durationMin'];
    final rawBreakdown = json['fareBreakdown'] ?? selected?['fareBreakdown'];

    return FareEstimateResult(
      success: json['success'] == true,
      estimatedFare: rawFare != null ? (rawFare as num).toDouble() : null,
      distanceKm: json['distanceKm'] != null ? (json['distanceKm'] as num).toDouble() : null,
      durationMins: rawDuration != null ? (rawDuration as num).toDouble() : null,
      vehicleId: (json['vehicleId'] ?? selected?['vehicleId']) as String?,
      fareBreakdown: rawBreakdown is Map<String, dynamic> ? rawBreakdown : null,
      tierFares: parsedTiers,
      unavailable: unavailable,
      previousCancellationFee: (json['previousCancellationFee'] as num?)?.toDouble() ?? 0,
      isOutstation: json['isOutstation'] == true,
      error: json['error'] as String?,
    );
  }
}

class CreateBookingRequest {
  final String idempotencyKey;
  final double pickupLat;
  final double pickupLng;
  final String pickupAddress;
  final double dropLat;
  final double dropLng;
  final String dropAddress;
  final String vehicleId;
  final String? notes;
  final int helperCount;
  final int extraDropsCount;
  final bool isOutstation;
  final List<TripStopInput> stops;

  /// Heaviest the parcel can be, from the weight the customer picked. The server
  /// refuses a vehicle that can't carry it (a bike carries 15 kg at most).
  final double? goodsWeightKg;
  final String? goodsCategory;

  /// What is in the parcel, in the customer's words. The server refuses a
  /// description that names a prohibited item.
  final String? goodsNotes;

  /// The customer ticked "no prohibited items". The server refuses `false`.
  final bool prohibitedItemsDeclared;

  /// Person receiving the parcel. When [receiverPhone] is set and differs from the
  /// sender's phone, the delivery OTP goes to that number and only that person can
  /// see it; the sender then holds only the pickup OTP.
  final String? receiverName;
  final String? receiverPhone;

  /// Who hands the parcel over, when that is not the person booking. The driver calls this person at pickup;
  /// the booking customer still holds the pickup code.
  final String? senderName;
  final String? senderPhone;

  /// Booking for later: the date (YYYY-MM-DD) and the slot text, e.g. "09:00 AM - 10:00 AM". Both null means now.
  final String? scheduledDate;
  final String? scheduledTimeSlot;
  /// Out through the stops and back to the pickup (outstation return trip).
  final bool roundTrip;

  const CreateBookingRequest({
    required this.idempotencyKey,
    required this.pickupLat,
    required this.pickupLng,
    required this.pickupAddress,
    required this.dropLat,
    required this.dropLng,
    required this.dropAddress,
    required this.vehicleId,
    this.notes,
    this.helperCount = 0,
    this.extraDropsCount = 0,
    this.isOutstation = false,
    this.stops = const [],
    this.goodsWeightKg,
    this.goodsCategory,
    this.goodsNotes,
    this.prohibitedItemsDeclared = false,
    this.receiverName,
    this.receiverPhone,
    this.senderName,
    this.senderPhone,
    this.scheduledDate,
    this.scheduledTimeSlot,
    this.roundTrip = false,
  });

  CreateBookingRequest copyWith({
    String? idempotencyKey,
    double? pickupLat,
    double? pickupLng,
    String? pickupAddress,
    double? dropLat,
    double? dropLng,
    String? dropAddress,
    String? vehicleId,
    String? notes,
    int? helperCount,
    int? extraDropsCount,
    bool? isOutstation,
    List<TripStopInput>? stops,
    double? goodsWeightKg,
    String? goodsCategory,
    String? goodsNotes,
    bool? prohibitedItemsDeclared,
    String? receiverName,
    String? receiverPhone,
    String? senderName,
    String? senderPhone,
    String? scheduledDate,
    String? scheduledTimeSlot,
    bool? roundTrip,
  }) {
    return CreateBookingRequest(
      idempotencyKey: idempotencyKey ?? this.idempotencyKey,
      pickupLat: pickupLat ?? this.pickupLat,
      pickupLng: pickupLng ?? this.pickupLng,
      pickupAddress: pickupAddress ?? this.pickupAddress,
      dropLat: dropLat ?? this.dropLat,
      dropLng: dropLng ?? this.dropLng,
      dropAddress: dropAddress ?? this.dropAddress,
      vehicleId: vehicleId ?? this.vehicleId,
      notes: notes ?? this.notes,
      helperCount: helperCount ?? this.helperCount,
      extraDropsCount: extraDropsCount ?? this.extraDropsCount,
      isOutstation: isOutstation ?? this.isOutstation,
      stops: stops ?? this.stops,
      goodsWeightKg: goodsWeightKg ?? this.goodsWeightKg,
      goodsCategory: goodsCategory ?? this.goodsCategory,
      goodsNotes: goodsNotes ?? this.goodsNotes,
      prohibitedItemsDeclared: prohibitedItemsDeclared ?? this.prohibitedItemsDeclared,
      receiverName: receiverName ?? this.receiverName,
      receiverPhone: receiverPhone ?? this.receiverPhone,
      senderName: senderName ?? this.senderName,
      senderPhone: senderPhone ?? this.senderPhone,
      scheduledDate: scheduledDate ?? this.scheduledDate,
      scheduledTimeSlot: scheduledTimeSlot ?? this.scheduledTimeSlot,
      roundTrip: roundTrip ?? this.roundTrip,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'idempotencyKey': idempotencyKey,
      'pickupLat': pickupLat,
      'pickupLng': pickupLng,
      'pickupAddress': pickupAddress,
      'dropLat': dropLat,
      'dropLng': dropLng,
      'dropAddress': dropAddress,
      'vehicleId': vehicleId,
      if (notes != null) 'notes': notes,
      'helperCount': helperCount,
      'extraDropsCount': extraDropsCount,
      'isOutstation': isOutstation,
      if (stops.isNotEmpty) 'intermediateStops': stops.map((s) => s.toJson()).toList(),
      if (roundTrip) 'roundTrip': true,
      if (goodsWeightKg != null) 'goodsWeightKg': goodsWeightKg,
      if (goodsCategory != null) 'goodsCategory': goodsCategory,
      if (goodsNotes != null && goodsNotes!.trim().isNotEmpty) 'goodsNotes': goodsNotes!.trim(),
      'prohibitedItemsDeclared': prohibitedItemsDeclared,
      if (receiverName != null && receiverName!.trim().isNotEmpty) 'receiverName': receiverName!.trim(),
      if (receiverPhone != null && receiverPhone!.trim().isNotEmpty) 'receiverPhone': receiverPhone!.trim(),
      if (senderName != null && senderName!.trim().isNotEmpty) 'senderName': senderName!.trim(),
      if (senderPhone != null && senderPhone!.trim().isNotEmpty) 'senderPhone': senderPhone!.trim(),
      if (scheduledDate != null && scheduledTimeSlot != null) ...{
        'dispatchMode': 'SCHEDULED',
        'scheduledDate': scheduledDate,
        'scheduledTimeSlot': scheduledTimeSlot,
      },
    };
  }
}

/// Normalises an Indian mobile number to its last 10 digits, or null when it is not
/// a valid mobile number (must start with 6-9). Mirrors the backend's check.
String? normalizeIndianMobile(String? raw) {
  if (raw == null) return null;
  final digits = raw.replaceAll(RegExp(r'\D'), '');
  if (digits.length < 10) return null;
  final last10 = digits.substring(digits.length - 10);
  return RegExp(r'^[6-9]\d{9}$').hasMatch(last10) ? last10 : null;
}

/// A parcel someone else booked that is addressed to the signed-in user's phone.
/// Served by `GET /api/customer/incoming-deliveries`. [deliveryOtp] is the code the
/// receiver reads to the driver at drop; the server only sends it to the receiver.
class IncomingDelivery {
  final String id;
  final String status;
  final String? senderName;
  final String? pickupAddress;
  final String? dropAddress;
  final String? goodsCategory;
  final String? vehicleName;
  final String? receiverName;
  final String? driverName;
  final String? driverPhone;
  final String? driverVehicleNumber;
  final String? deliveryOtp;
  final String? trackingToken;
  final DateTime? createdAt;

  const IncomingDelivery({
    required this.id,
    required this.status,
    this.senderName,
    this.pickupAddress,
    this.dropAddress,
    this.goodsCategory,
    this.vehicleName,
    this.receiverName,
    this.driverName,
    this.driverPhone,
    this.driverVehicleNumber,
    this.deliveryOtp,
    this.trackingToken,
    this.createdAt,
  });

  bool get isActive => !const {'DELIVERED', 'CANCELLED', 'FAILED'}.contains(status.toUpperCase());

  factory IncomingDelivery.fromJson(Map<String, dynamic> json) {
    String? str(dynamic v) => v == null || v.toString().isEmpty ? null : v.toString();
    final driver = json['driver'] is Map ? Map<String, dynamic>.from(json['driver'] as Map) : null;
    final created = str(json['createdAt']);
    return IncomingDelivery(
      id: str(json['id']) ?? '',
      status: str(json['status']) ?? 'UNKNOWN',
      senderName: str(json['senderName']),
      pickupAddress: str(json['pickupAddress']),
      dropAddress: str(json['dropAddress']),
      goodsCategory: str(json['goodsCategory']),
      vehicleName: brandTextOrNull(str(json['vehicleName'])),
      receiverName: str(json['receiverName']),
      driverName: str(driver?['name']),
      driverPhone: str(driver?['phone']),
      driverVehicleNumber: str(driver?['vehicleNumber']),
      deliveryOtp: str(json['deliveryOtp']),
      trackingToken: str(json['trackingToken']),
      createdAt: created == null ? null : DateTime.tryParse(created),
    );
  }
}

/// One of the signed-in customer's own bookings, from `GET /api/trips/history`.
class TripHistoryItem {
  final String tripId;
  final String status;
  final String? pickupAddress;
  final String? dropAddress;
  final String? vehicleName;
  final String? receiverName;
  final String? driverName;
  final double? totalFare;
  final String? paymentMethod;
  final double? distanceKm;
  final DateTime? createdAt;
  /// What the customer tipped the driver after delivery (rupees); null when no tip was sent.
  final double? tipAmount;
  /// Stars (1 to 5) the customer gave the driver; null when not rated yet.
  final int? myRating;

  const TripHistoryItem({
    required this.tripId,
    required this.status,
    this.pickupAddress,
    this.dropAddress,
    this.vehicleName,
    this.receiverName,
    this.driverName,
    this.totalFare,
    this.paymentMethod,
    this.distanceKm,
    this.createdAt,
    this.tipAmount,
    this.myRating,
  });

  /// A delivered trip with a driver can still be tipped, once.
  bool get canTip => status.toUpperCase() == 'DELIVERED' && driverName != null && tipAmount == null;

  /// A delivered trip with a driver can be rated once.
  bool get canRate => status.toUpperCase() == 'DELIVERED' && driverName != null && myRating == null;

  bool get isActive => !const {'DELIVERED', 'COMPLETED', 'CANCELLED', 'FAILED'}.contains(status.toUpperCase());

  factory TripHistoryItem.fromJson(Map<String, dynamic> json) {
    String? str(dynamic v) => v == null || v.toString().isEmpty ? null : v.toString();
    double? num_(dynamic v) => v is num ? v.toDouble() : double.tryParse(v?.toString() ?? '');
    final driver = json['driver'] is Map ? Map<String, dynamic>.from(json['driver'] as Map) : null;
    final payment = json['paymentInfo'] is Map ? Map<String, dynamic>.from(json['paymentInfo'] as Map) : null;
    final created = str(json['createdAt']);
    return TripHistoryItem(
      tripId: str(json['id']) ?? str(json['tripId']) ?? str(json['orderId']) ?? '',
      status: str(json['status']) ?? 'UNKNOWN',
      pickupAddress: str(json['pickupAddress']),
      dropAddress: str(json['dropAddress']),
      vehicleName: brandTextOrNull(str(json['vehicleName'])),
      receiverName: str(json['receiverName']),
      driverName: str(driver?['name']),
      totalFare: num_(json['totalFare']),
      paymentMethod: str(payment?['paymentMethod']) ?? str(json['paymentMethod']),
      distanceKm: num_(json['distanceKm']),
      createdAt: created == null ? null : DateTime.tryParse(created)?.toLocal(),
      tipAmount: json['tip'] is Map && num_(json['tip']['amountPaise']) != null ? num_(json['tip']['amountPaise'])! / 100 : null,
      myRating: json['customerRating'] is Map ? (num_(json['customerRating']['rating'])?.toInt()) : (json['customerRating'] is num ? (json['customerRating'] as num).toInt() : null),
    );
  }
}

/// A place returned by the server's address search (/api/geocoding/search).
class PlaceResult {
  final String title;
  final String subtitle;
  final String address;
  final double lat;
  final double lng;

  /// A Google suggestion has no coordinates until it is tapped: [resolve] fetches the exact point.
  final String? placeId;
  final Future<PlaceResult?> Function(PlaceResult)? resolver;

  const PlaceResult({
    required this.title,
    required this.subtitle,
    required this.address,
    required this.lat,
    required this.lng,
    this.placeId,
    this.resolver,
  });

  bool get needsResolve => resolver != null;

  /// This place with its coordinates (itself when it already has them). Null when Google could not give them.
  Future<PlaceResult?> resolve() async => resolver == null ? this : resolver!(this);

  static PlaceResult? fromJson(Map<String, dynamic> json, {Future<PlaceResult?> Function(PlaceResult)? resolver}) {
    final placeId = (json['placeId'] ?? '').toString();
    final suggestion = json['needsResolve'] == true && placeId.isNotEmpty && resolver != null;
    final lat = (json['lat'] as num?)?.toDouble() ?? (suggestion ? 0.0 : null);
    final lng = (json['lng'] as num?)?.toDouble() ?? (suggestion ? 0.0 : null);
    if (lat == null || lng == null) return null;
    final name = (json['name'] ?? '').toString().trim();
    final title = (json['title'] ?? '').toString().trim();
    final subtitle = (json['subtitle'] ?? '').toString().trim();
    return PlaceResult(
      title: title.isNotEmpty ? title : name,
      subtitle: subtitle,
      address: name.isNotEmpty ? name : [title, subtitle].where((s) => s.isNotEmpty).join(', '),
      lat: lat,
      lng: lng,
      placeId: placeId.isEmpty ? null : placeId,
      resolver: suggestion ? resolver : null,
    );
  }
}

/// A vehicle type the customer can book, as listed by the server (/api/vehicles).
class VehicleOption {
  final String id;
  final String name;
  final String description;
  final double capacityKg;
  final String dimensions;

  const VehicleOption({
    required this.id,
    required this.name,
    this.description = '',
    this.capacityKg = 0,
    this.dimensions = '',
  });

  static VehicleOption? fromJson(Map<String, dynamic> json) {
    final id = (json['id'] ?? '').toString();
    if (id.isEmpty) return null;
    return VehicleOption(
      id: id,
      name: brandText((json['name'] ?? id).toString()),
      description: brandText((json['description'] ?? '').toString()),
      capacityKg: (json['capacityKg'] as num?)?.toDouble() ?? 0,
      dimensions: (json['dimensions'] ?? '').toString(),
    );
  }

  /// "Up to 20 kg" style capacity line; empty when the server gave no capacity.
  String get capacityLabel => capacityKg > 0 ? 'Up to ${capacityKg.toStringAsFixed(0)} kg' : '';
}

/// While a booking waits for a driver: what to tell the customer (counts only, no driver details).
class DriverSearchStatus {
  final bool searching;
  final String message;
  final int freeDrivers;
  final int busyDrivers;
  final int giveUpInSec;
  final List<OtherVehicleOption> otherVehicleTypes;

  const DriverSearchStatus({
    required this.searching,
    required this.message,
    this.freeDrivers = 0,
    this.busyDrivers = 0,
    this.giveUpInSec = 0,
    this.otherVehicleTypes = const [],
  });

  factory DriverSearchStatus.fromJson(Map<String, dynamic> json) {
    int n(dynamic v) => v is num ? v.toInt() : int.tryParse('${v ?? ''}') ?? 0;
    final others = json['otherVehicleTypes'];
    return DriverSearchStatus(
      searching: json['searching'] == true,
      message: json['message']?.toString() ?? '',
      freeDrivers: n(json['freeDrivers']),
      busyDrivers: n(json['busyDrivers']),
      giveUpInSec: n(json['giveUpInSec']),
      otherVehicleTypes: others is List
          ? others.whereType<Map>().map((o) => OtherVehicleOption.fromJson(Map<String, dynamic>.from(o))).toList()
          : const [],
    );
  }

  /// "About 7 min more" while the search still has time left, else null.
  String? get timeLeftLabel => giveUpInSec <= 0 ? null : 'We keep looking for about ${(giveUpInSec / 60).ceil()} min more.';
}

/// Another vehicle type with a free driver near the pickup.
class OtherVehicleOption {
  final String vehicleId;
  final String name;
  final int freeDrivers;
  final double? nearestKm;
  const OtherVehicleOption({required this.vehicleId, required this.name, required this.freeDrivers, this.nearestKm});
  factory OtherVehicleOption.fromJson(Map<String, dynamic> json) => OtherVehicleOption(
        vehicleId: json['vehicleId']?.toString() ?? '',
        name: json['name']?.toString() ?? json['vehicleId']?.toString() ?? '',
        freeDrivers: json['freeDrivers'] is num ? (json['freeDrivers'] as num).toInt() : 0,
        nearestKm: json['nearestKm'] is num ? (json['nearestKm'] as num).toDouble() : null,
      );

  String get label => '$name: $freeDrivers free${nearestKm == null ? '' : ', nearest ${nearestKm!.toStringAsFixed(1)} km away'}';
}
