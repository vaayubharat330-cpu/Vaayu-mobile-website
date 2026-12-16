/// Models representing Driver domain entities and state transitions.
library driver_models;

class DriverOffer {
  final String orderId;
  final double pickupLat;
  final double pickupLng;
  final String pickupAddress;
  final double dropLat;
  final double dropLng;
  final String dropAddress;
  final double estimatedFare;
  final double distanceKm;
  final DateTime expiresAt;
  /// What the customer is sending, its weight limit and whether it is fragile, when given.
  final String? goodsCategory;
  final double? goodsWeightKg;
  final bool isFragile;
  /// The customer declared at booking that the parcel has no prohibited items.
  final bool goodsDeclared;

  const DriverOffer({
    required this.orderId,
    required this.pickupLat,
    required this.pickupLng,
    required this.pickupAddress,
    required this.dropLat,
    required this.dropLng,
    required this.dropAddress,
    required this.estimatedFare,
    required this.distanceKm,
    required this.expiresAt,
    this.goodsCategory,
    this.goodsWeightKg,
    this.isFragile = false,
    this.goodsDeclared = false,
  });

  /// "Electronics, up to 100 kg, fragile", or null when nothing is known.
  String? get parcelSummary {
    final parts = <String>[
      if (goodsCategory != null && goodsCategory!.trim().isNotEmpty) goodsCategory!.trim(),
      if (goodsWeightKg != null && goodsWeightKg! > 0) 'up to ${goodsWeightKg!.toStringAsFixed(0)} kg',
      if (isFragile) 'fragile',
    ];
    return parts.isEmpty ? null : parts.join(', ');
  }

  factory DriverOffer.fromJson(Map<String, dynamic> json) {
    return DriverOffer(
      orderId: json['orderId']?.toString() ?? json['id']?.toString() ?? '',
      pickupLat: _num(json['pickupLat']) ?? 0.0,
      pickupLng: _num(json['pickupLng']) ?? 0.0,
      pickupAddress: json['pickupAddress']?.toString() ?? '',
      dropLat: _num(json['dropLat']) ?? 0.0,
      dropLng: _num(json['dropLng']) ?? 0.0,
      dropAddress: json['dropAddress']?.toString() ?? '',
      // Server sends the driver's net (after commission and GST) as estimatedEarnings.
      estimatedFare: _num(json['estimatedEarnings']) ??
          _num(json['estimatedFare']) ?? 0.0,
      distanceKm: _num(json['distanceKm']) ?? 0.0,
      expiresAt: _num(json['offerExpiresInMs']) != null
          ? DateTime.now().add(Duration(milliseconds: _num(json['offerExpiresInMs'])!.toInt()))
          : _offerExpiry(json['offerExpiresAt'] ?? json['expiresAt']),
      goodsCategory: json['goodsCategory']?.toString(),
      goodsWeightKg: _num(json['goodsWeightKg']),
      isFragile: json['isFragile'] == true,
      goodsDeclared: json['goodsDeclared'] == true,
    );
  }

  /// Numbers can arrive as text (Postgres numeric columns), so accept both.
  static double? _num(dynamic v) => v is num ? v.toDouble() : (v is String ? double.tryParse(v) : null);

  /// The server sends the offer deadline as epoch milliseconds (or an ISO string).
  static DateTime _offerExpiry(dynamic raw) {
    if (raw is num) return DateTime.fromMillisecondsSinceEpoch(raw.toInt());
    if (raw is String) {
      final asInt = int.tryParse(raw);
      if (asInt != null) return DateTime.fromMillisecondsSinceEpoch(asInt);
      final parsed = DateTime.tryParse(raw);
      if (parsed != null) return parsed.toLocal();
    }
    return DateTime.now().add(const Duration(seconds: 45));
  }

  int remainingSeconds([Duration offset = Duration.zero]) {
    final now = DateTime.now().add(offset);
    final diff = expiresAt.difference(now).inSeconds;
    return diff > 0 ? diff : 0;
  }
}

class DriverProfile {
  final String id;
  final String name;
  final String phone;
  final String status;
  /// Average customer rating; null until the driver has been rated (never invented).
  final double? rating;
  final double todayEarnings;
  final int todayTrips;
  final double pocketBalance;
  final String? vehiclePlate;
  final String? vehicleId;
  /// Driver profile record id (the server addresses dispatch offers to `driver:<profileId>`).
  /// [id] is the partner (user) id.
  final String? profileId;
  /// UPI ID the driver last used for a withdrawal, to prefill the next one.
  final String? payoutUpiId;
  /// Cash the driver may still collect on cash trips before depositing (server: available_cash_limit).
  final double? availableCashLimit;
  /// Cash from cash trips the driver is holding (server: cod_cash_in_hand).
  final double? cashInHand;
  /// What the service fee is made of (server: service_fee_parts): platformFee, gst, tcs, serviceCharge.
  final Map<String, double>? serviceFeeParts;
  /// True while the driver's application is still being checked: the server refuses duty until an admin gives access.
  final bool accessPending;
  /// A Business's own vehicle: true when the owner is a business, and the hint to head back to base before the owner's next planned job.
  final bool ownedByBusiness;
  final double? goToBaseKm;
  final DateTime? goToBaseBy;
  final String? goToBaseLabel;

  const DriverProfile({
    required this.id,
    required this.name,
    required this.phone,
    required this.status,
    this.rating,
    required this.todayEarnings,
    required this.todayTrips,
    required this.pocketBalance,
    this.vehiclePlate,
    this.vehicleId,
    this.profileId,
    this.payoutUpiId,
    this.availableCashLimit,
    this.cashInHand,
    this.serviceFeeParts,
    this.accessPending = false,
    this.ownedByBusiness = false,
    this.goToBaseKm,
    this.goToBaseBy,
    this.goToBaseLabel,
  });

  factory DriverProfile.fromJson(Map<String, dynamic> json) {
    return DriverProfile(
      id: json['partner_id']?.toString() ?? json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      phone: json['phone']?.toString() ?? '',
      status: json['status']?.toString() ?? 'OFFLINE',
      rating: double.tryParse(json['rating']?.toString() ?? ''),
      todayEarnings: (json['today_earnings'] as num?)?.toDouble() ?? 0.0,
      todayTrips: (json['today_trips'] as num?)?.toInt() ?? 0,
      pocketBalance: (json['pocket_balance'] as num?)?.toDouble() ?? 0.0,
      vehiclePlate: json['vehicle_plate']?.toString() ?? json['vehicle_number']?.toString(),
      vehicleId: json['vehicle_id']?.toString(),
      profileId: json['id']?.toString() ??
          (json['profile'] is Map ? (json['profile'] as Map)['id']?.toString() : null),
      payoutUpiId: json['payout_upi_id']?.toString(),
      availableCashLimit: (json['available_cash_limit'] as num?)?.toDouble(),
      cashInHand: (json['cod_cash_in_hand'] as num?)?.toDouble(),
      serviceFeeParts: json['service_fee_parts'] is Map
          ? {for (final e in (json['service_fee_parts'] as Map).entries) e.key.toString(): (e.value is num ? (e.value as num).toDouble() : 0.0)}
          : null,
      accessPending: json['accessLocked'] == true,
      ownedByBusiness: json['own_vehicle'] is Map && (json['own_vehicle'] as Map)['ownedByBusiness'] == true,
      goToBaseKm: _baseHint(json)?['distanceKm'] is num ? (_baseHint(json)!['distanceKm'] as num).toDouble() : null,
      goToBaseBy: DateTime.tryParse('${_baseHint(json)?['by'] ?? ''}')?.toLocal(),
      goToBaseLabel: _baseHint(json)?['label']?.toString(),
    );
  }

  DriverProfile copyWith({
    String? id,
    String? name,
    String? phone,
    String? status,
    double? rating,
    double? todayEarnings,
    int? todayTrips,
    double? pocketBalance,
    String? vehiclePlate,
    String? vehicleId,
    String? profileId,
    String? payoutUpiId,
    double? availableCashLimit,
    double? cashInHand,
  }) {
    return DriverProfile(
      id: id ?? this.id,
      name: name ?? this.name,
      phone: phone ?? this.phone,
      status: status ?? this.status,
      rating: rating ?? this.rating,
      todayEarnings: todayEarnings ?? this.todayEarnings,
      todayTrips: todayTrips ?? this.todayTrips,
      pocketBalance: pocketBalance ?? this.pocketBalance,
      vehiclePlate: vehiclePlate ?? this.vehiclePlate,
      vehicleId: vehicleId ?? this.vehicleId,
      profileId: profileId ?? this.profileId,
      payoutUpiId: payoutUpiId ?? this.payoutUpiId,
      availableCashLimit: availableCashLimit ?? this.availableCashLimit,
      cashInHand: cashInHand ?? this.cashInHand,
      serviceFeeParts: serviceFeeParts,
      accessPending: accessPending,
      ownedByBusiness: ownedByBusiness,
      goToBaseKm: goToBaseKm,
      goToBaseBy: goToBaseBy,
      goToBaseLabel: goToBaseLabel,
    );
  }
}

Map? _baseHint(Map json) {
  final o = json['own_vehicle'];
  final g = o is Map ? o['goToBase'] : null;
  return g is Map ? g : null;
}
