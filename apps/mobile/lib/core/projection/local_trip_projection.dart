/// Immutable Read-Only Projection of Server Trip State
/// INVARIANT: This is strictly a local view model projection of backend truth.
/// It NEVER executes dispatch scoring, ledger calculations, or state transitions locally.
///
/// OTP visibility is decided by the server per viewer:
/// - [pickupOtp] reaches only the sender (booking customer or owning merchant).
/// - [deliveryOtp] reaches only the receiver, or the sender when they are also the receiver.
/// The app shows whatever the server sent and never derives either code.
import '../text/brand_text.dart';

const Object _unset = Object();

/// An extra pickup or drop on the way. Done when the driver has confirmed it at the place.
class TripStop {
  final String id;
  final bool isPickup;
  final String address;
  final double lat;
  final double lng;
  final bool done;

  /// The code the person at this stop gives the driver. Only the booking customer's copy has it.
  final String? code;
  final String? contactPhone;
  const TripStop({required this.id, required this.isPickup, required this.address, required this.lat, required this.lng, this.done = false, this.code, this.contactPhone});

  Map<String, dynamic> toJson() => {'id': id, 'type': isPickup ? 'PICKUP' : 'DROP', 'address': address, 'lat': lat, 'lng': lng, 'status': done ? 'DONE' : 'PENDING', if (code != null) 'stopOtp': code, if (contactPhone != null) 'contactPhone': contactPhone};

  static List<TripStop> listFrom(dynamic raw) {
    if (raw is! List) return const [];
    return [
      for (final e in raw)
        if (e is Map && e['lat'] is num && e['lng'] is num)
          TripStop(
            id: '${e['id'] ?? ''}',
            isPickup: '${e['type']}'.toUpperCase() == 'PICKUP',
            address: '${e['address'] ?? ''}',
            lat: (e['lat'] as num).toDouble(),
            lng: (e['lng'] as num).toDouble(),
            done: '${e['status']}'.toUpperCase() == 'DONE',
            code: e['stopOtp'] is String && (e['stopOtp'] as String).isNotEmpty && e['stopOtp'] != '****' ? e['stopOtp'] as String : null,
            contactPhone: e['contactPhone'] is String && (e['contactPhone'] as String).isNotEmpty ? e['contactPhone'] as String : null,
          ),
    ];
  }
}

class LocalTripProjection {
  final String tripId;
  final String status;
  final int version; // Monotonic server version
  final String? customerId;
  final String? customerName;
  final String? customerPhone;
  /// Vehicle type booked, e.g. "Vaayu Ace (Tata Ace 7ft)".
  final String? vehicleName;
  /// Heaviest the parcel can be, as the customer chose it.
  final double? goodsWeightKg;
  final String? goodsCategory;
  /// Driver's net pay for a delivered order (fare minus commission and GST), from the server.
  final double? driverEarnings;
  final String? vehicleId;
  /// When the driver marked arrival at pickup / drop (starts the free loading time).
  final DateTime? arrivedPickupAt;
  final DateTime? arrivedDropAt;
  final String? driverId;
  final String? driverName;
  final String? driverPhone;
  final double? driverRating; // null until the driver has real ratings
  final String? driverVehicleNumber;
  final double? driverLat;
  final double? driverLng;
  final double pickupLat;
  final double pickupLng;
  final double dropLat;
  final double dropLng;
  final String? pickupAddress;
  final String? dropAddress;
  final String? receiverName;
  final String? receiverPhone;
  /// Extra stops on the way, in the order the driver visits them.
  final List<TripStop> stops;
  final int? etaMinutes;
  final double totalFare;
  final String? pickupOtp;
  final String? deliveryOtp;
  final String? podPhotoUrl;
  /// Why the order was cancelled (by the customer, Vaayu staff, or because no driver was available).
  final String? cancelReason;
  /// Fee charged to the customer for cancelling (added to their next booking); 0 when free.
  final double? cancellationFeeRupees;
  /// Set when the receiver was not there and the parcel is going (or went) back to the
  /// sender: reasonLabel, returnCharge, collectFromSender, addedToNextBooking, message, returnedAt.
  final Map<String, dynamic>? returnToSender;
  /// What the customer's cancellation cost, when the customer cancelled after the free window.
  final Map<String, dynamic>? cancellation;
  /// The customer's own rating of the driver (1 to 5) once given, and the tip sent, in rupees.
  final int? customerRating;
  final double? tipRupees;
  /// Secret that opens the public live-tracking page. Only the booking customer's copy has it.
  final String? trackingToken;
  final DateTime updatedAt;
  final bool isOptimistic;

  const LocalTripProjection({
    required this.tripId,
    required this.status,
    required this.version,
    this.customerId,
    this.customerName,
    this.customerPhone,
    this.vehicleName,
    this.goodsWeightKg,
    this.goodsCategory,
    this.driverEarnings,
    this.vehicleId,
    this.arrivedPickupAt,
    this.arrivedDropAt,
    this.driverId,
    this.driverName,
    this.driverPhone,
    this.driverRating,
    this.driverVehicleNumber,
    this.driverLat,
    this.driverLng,
    required this.pickupLat,
    required this.pickupLng,
    required this.dropLat,
    required this.dropLng,
    this.pickupAddress,
    this.dropAddress,
    this.receiverName,
    this.receiverPhone,
    this.stops = const [],
    this.etaMinutes,
    required this.totalFare,
    this.pickupOtp,
    this.deliveryOtp,
    this.podPhotoUrl,
    this.cancelReason,
    this.cancellationFeeRupees,
    this.returnToSender,
    this.cancellation,
    this.customerRating,
    this.tipRupees,
    this.trackingToken,
    required this.updatedAt,
    this.isOptimistic = false,
  });

  bool get isReturning => status.toUpperCase() == 'RETURNING_TO_SENDER';
  bool get wasReturned => status.toUpperCase() == 'FAILED' && (returnToSender?['returnedAt'] ?? '').toString().isNotEmpty;
  double get returnCollectFromSender => _num(returnToSender?['collectFromSender']);
  double get returnCharge => _num(returnToSender?['returnCharge']);
  String? get returnMessage => returnToSender?['message']?.toString();
  String? get returnReason => returnToSender?['reasonLabel']?.toString();
  double get cancelFeeRupees => _num(cancellation?['feeRupees']);
  /// The driver's 80% share of the cancellation fee.
  double get cancelDriverShareRupees => (cancelFeeRupees * 0.8).roundToDouble();
  /// The server sends {rating, tags, comment, ...}; the app's own saved copy keeps just the number.
  static int? _ratingOf(Object? v) {
    final n = v is Map ? v['rating'] : v;
    return n is num ? n.toInt() : null;
  }

  /// The server sends tip: {amountPaise}; the app's own saved copy keeps tipRupees.
  static double? _tipOf(Map<String, dynamic> json) {
    final tip = json['tip'];
    if (tip is Map && tip['amountPaise'] is num && (tip['amountPaise'] as num) > 0) return (tip['amountPaise'] as num) / 100;
    final own = json['tipRupees'];
    return own is num && own > 0 ? own.toDouble() : null;
  }
  static double _num(Object? v) => v is num ? v.toDouble() : double.tryParse(v?.toString() ?? '') ?? 0;

  /// Monotonic Update Invariant:
  /// incomingVersion > currentVersion -> Apply
  /// incomingVersion <= currentVersion -> Discard
  bool shouldApplyUpdate(int incomingVersion) {
    return incomingVersion > version;
  }

  /// True once the goods have been handed to the driver; the pickup code is spent.
  bool get isPickupDone => const {
        'PICKUP_CONFIRMED',
        'PICKED_UP',
        'IN_TRANSIT',
        'DRIVER_AT_DROPOFF',
        'DELIVERED',
      }.contains(status.toUpperCase());

  /// Copy with updated fields for optimistic UI decorators.
  ///
  /// Nullable fields use a private sentinel so callers can explicitly clear
  /// driver coordinates/ETA instead of null meaning "leave unchanged".
  LocalTripProjection copyWith({
    String? status,
    int? version,
    Object? driverLat = _unset,
    Object? driverLng = _unset,
    Object? etaMinutes = _unset,
    int? customerRating,
    double? tipRupees,
    String? trackingToken,
    bool? isOptimistic,
    DateTime? updatedAt,
  }) {
    return LocalTripProjection(
      tripId: tripId,
      status: status ?? this.status,
      version: version ?? this.version,
      customerId: customerId,
      customerName: customerName,
      customerPhone: customerPhone,
      vehicleName: vehicleName,
      goodsWeightKg: goodsWeightKg,
      goodsCategory: goodsCategory,
      driverEarnings: driverEarnings,
      vehicleId: vehicleId,
      arrivedPickupAt: arrivedPickupAt,
      arrivedDropAt: arrivedDropAt,
      driverId: driverId,
      driverName: driverName,
      driverPhone: driverPhone,
      driverRating: driverRating,
      driverVehicleNumber: driverVehicleNumber,
      driverLat: identical(driverLat, _unset) ? this.driverLat : driverLat as double?,
      driverLng: identical(driverLng, _unset) ? this.driverLng : driverLng as double?,
      pickupLat: pickupLat,
      pickupLng: pickupLng,
      dropLat: dropLat,
      dropLng: dropLng,
      pickupAddress: pickupAddress,
      dropAddress: dropAddress,
      receiverName: receiverName,
      receiverPhone: receiverPhone,
      stops: stops,
      etaMinutes: identical(etaMinutes, _unset) ? this.etaMinutes : etaMinutes as int?,
      totalFare: totalFare,
      pickupOtp: pickupOtp,
      deliveryOtp: deliveryOtp,
      podPhotoUrl: podPhotoUrl,
      cancelReason: cancelReason,
      cancellationFeeRupees: cancellationFeeRupees,
      returnToSender: returnToSender,
      cancellation: cancellation,
      customerRating: customerRating ?? this.customerRating,
      tipRupees: tipRupees ?? this.tipRupees,
      trackingToken: trackingToken ?? this.trackingToken,
      updatedAt: updatedAt ?? this.updatedAt,
      isOptimistic: isOptimistic ?? this.isOptimistic,
    );
  }

  Map<String, dynamic> toJson() => {
        'tripId': tripId,
        'status': status,
        'version': version,
        'customerId': customerId,
        'customerName': customerName,
        'customerPhone': customerPhone,
        'vehicleName': vehicleName,
        'goodsWeightKg': goodsWeightKg,
        'goodsCategory': goodsCategory,
        'driverEarnings': driverEarnings,
        'vehicleId': vehicleId,
        'arrivedPickupAt': arrivedPickupAt?.toIso8601String(),
        'arrivedDropAt': arrivedDropAt?.toIso8601String(),
        'driverId': driverId,
        'driverName': driverName,
        'driverPhone': driverPhone,
        'driverRating': driverRating,
        'driverVehicleNumber': driverVehicleNumber,
        'driverLat': driverLat,
        'driverLng': driverLng,
        'pickupLat': pickupLat,
        'pickupLng': pickupLng,
        'dropLat': dropLat,
        'dropLng': dropLng,
        'pickupAddress': pickupAddress,
        'dropAddress': dropAddress,
        'receiverName': receiverName,
        'receiverPhone': receiverPhone,
        'intermediateStops': stops.map((x) => x.toJson()).toList(),
        'etaMinutes': etaMinutes,
        'totalFare': totalFare,
        'pickupOtp': pickupOtp,
        'deliveryOtp': deliveryOtp,
        'podPhotoUrl': podPhotoUrl,
        'cancelReason': cancelReason,
        'cancellationFeeRupees': cancellationFeeRupees,
        'returnToSender': returnToSender,
        'cancellation': cancellation,
        'customerRating': customerRating,
        'tipRupees': tipRupees,
        'trackingToken': trackingToken,
        'updatedAt': updatedAt.toIso8601String(),
        'isOptimistic': isOptimistic,
      };

  /// Reads both the app's own persisted shape ([toJson]) and a raw server trip
  /// (`id`/`orderId`, nested `driver`, no `updatedAt` on fresh trips).
  factory LocalTripProjection.fromJson(Map<String, dynamic> json) {
    if (json['tripId'] is! String || json['updatedAt'] is! String || json['driver'] is Map) {
      return LocalTripProjection.fromServerTrip(json);
    }
    return LocalTripProjection(
      tripId: json['tripId'] as String,
      status: json['status'] as String,
      version: (json['version'] as num?)?.toInt() ?? 1,
      customerId: json['customerId'] as String?,
      customerName: json['customerName'] as String?,
      customerPhone: json['customerPhone'] as String?,
      vehicleName: brandTextOrNull(json['vehicleName'] as String?),
      goodsWeightKg: (json['goodsWeightKg'] as num?)?.toDouble(),
      goodsCategory: json['goodsCategory'] as String?,
      driverEarnings: (json['driverEarnings'] as num?)?.toDouble(),
      vehicleId: json['vehicleId'] as String?,
      arrivedPickupAt: DateTime.tryParse((json['arrivedPickupAt'] ?? '').toString()),
      arrivedDropAt: DateTime.tryParse((json['arrivedDropAt'] ?? '').toString()),
      driverId: json['driverId'] as String?,
      driverName: json['driverName'] as String?,
      driverPhone: json['driverPhone'] as String?,
      driverRating: (json['driverRating'] as num?)?.toDouble(),
      driverVehicleNumber: json['driverVehicleNumber'] as String?,
      driverLat: (json['driverLat'] as num?)?.toDouble(),
      driverLng: (json['driverLng'] as num?)?.toDouble(),
      pickupLat: (json['pickupLat'] as num).toDouble(),
      pickupLng: (json['pickupLng'] as num).toDouble(),
      dropLat: (json['dropLat'] as num).toDouble(),
      dropLng: (json['dropLng'] as num).toDouble(),
      pickupAddress: json['pickupAddress'] as String?,
      dropAddress: json['dropAddress'] as String?,
      receiverName: json['receiverName'] as String?,
      receiverPhone: json['receiverPhone'] as String?,
      stops: TripStop.listFrom(json['intermediateStops']),
      etaMinutes: (json['etaMinutes'] as num?)?.toInt(),
      totalFare: (json['totalFare'] as num).toDouble(),
      pickupOtp: json['pickupOtp'] as String?,
      deliveryOtp: json['deliveryOtp'] as String?,
      podPhotoUrl: json['podPhotoUrl'] as String?,
      cancelReason: json['cancelReason'] as String?,
      cancellationFeeRupees: (json['cancellationFeeRupees'] as num?)?.toDouble(),
      returnToSender: json['returnToSender'] is Map ? Map<String, dynamic>.from(json['returnToSender'] as Map) : null,
      cancellation: json['cancellation'] is Map ? Map<String, dynamic>.from(json['cancellation'] as Map) : null,
      customerRating: (json['customerRating'] as num?)?.toInt(),
      tipRupees: (json['tipRupees'] as num?)?.toDouble(),
      trackingToken: json['trackingToken'] is String && (json['trackingToken'] as String).isNotEmpty ? json['trackingToken'] as String : null,
      updatedAt: DateTime.parse(json['updatedAt'] as String),
      isOptimistic: json['isOptimistic'] as bool? ?? false,
    );
  }

  /// Builds a projection from a backend trip object as returned by
  /// `POST /api/trips/create` (`trip`), `GET /api/trips/:id` (`trip`) and trip events.
  /// Missing coordinates fall back to [fallback] (e.g. the booking request) rather than
  /// inventing values.
  factory LocalTripProjection.fromServerTrip(
    Map<String, dynamic> json, {
    LocalTripProjection? fallback,
    int? etaMinutes,
  }) {
    final driver = json['driver'] is Map ? Map<String, dynamic>.from(json['driver'] as Map) : null;
    final milestones = json['milestones'] is Map ? Map<String, dynamic>.from(json['milestones'] as Map) : null;
    final proof = json['proofOfDelivery'] is Map
        ? Map<String, dynamic>.from(json['proofOfDelivery'] as Map)
        : null;

    String? str(dynamic v) => v == null ? null : (v.toString().isEmpty ? null : v.toString());
    double? dbl(dynamic v) => v is num ? v.toDouble() : (v is String ? double.tryParse(v) : null);

    final id = str(json['tripId']) ?? str(json['orderId']) ?? str(json['id']) ?? fallback?.tripId ?? '';
    final updated = str(json['updatedAt']) ?? str(json['createdAt']);

    return LocalTripProjection(
      tripId: id,
      status: str(json['status']) ?? str(json['toState']) ?? fallback?.status ?? 'UNKNOWN',
      version: (json['version'] as num?)?.toInt() ?? fallback?.version ?? 1,
      customerId: str(json['customerId']) ?? fallback?.customerId,
      customerName: str(json['customerName']) ?? str(json['senderName']) ?? fallback?.customerName,
      customerPhone: str(json['customerPhone']) ?? str(json['senderPhone']) ?? fallback?.customerPhone,
      vehicleName: brandTextOrNull(str(json['vehicleName'])) ?? fallback?.vehicleName,
      goodsWeightKg: dbl(json['goodsWeightKg']) ?? fallback?.goodsWeightKg,
      goodsCategory: str(json['goodsCategory']) ?? fallback?.goodsCategory,
      driverEarnings: dbl(json['driverEarnings']) ?? fallback?.driverEarnings,
      vehicleId: str(json['vehicleId']) ?? fallback?.vehicleId,
      arrivedPickupAt: DateTime.tryParse(str(milestones?['DRIVER_AT_PICKUP']) ?? '') ?? fallback?.arrivedPickupAt,
      arrivedDropAt: DateTime.tryParse(str(milestones?['DRIVER_AT_DROPOFF']) ?? '') ?? fallback?.arrivedDropAt,
      driverId: str(driver?['id']) ?? str(driver?['userId']) ?? str(json['driverId']),
      driverName: str(driver?['name']) ?? str(json['driverName']),
      driverPhone: str(driver?['phone']) ?? str(json['driverPhone']),
      driverRating: dbl(driver?['rating']),
      driverVehicleNumber: str(driver?['vehicleNumber']),
      driverLat: dbl(driver?['currentLat']) ?? dbl(json['driverLat']),
      driverLng: dbl(driver?['currentLng']) ?? dbl(json['driverLng']),
      pickupLat: dbl(json['pickupLat']) ?? fallback?.pickupLat ?? 0.0,
      pickupLng: dbl(json['pickupLng']) ?? fallback?.pickupLng ?? 0.0,
      dropLat: dbl(json['dropLat']) ?? fallback?.dropLat ?? 0.0,
      dropLng: dbl(json['dropLng']) ?? fallback?.dropLng ?? 0.0,
      pickupAddress: str(json['pickupAddress']) ?? fallback?.pickupAddress,
      dropAddress: str(json['dropAddress']) ?? fallback?.dropAddress,
      receiverName: str(json['receiverName']) ?? fallback?.receiverName,
      receiverPhone: str(json['receiverPhone']) ?? fallback?.receiverPhone,
      stops: json.containsKey('intermediateStops') ? TripStop.listFrom(json['intermediateStops']) : (fallback?.stops ?? const []),
      etaMinutes: etaMinutes ?? (json['etaMinutes'] as num?)?.toInt(),
      totalFare: dbl(json['totalFare']) ?? fallback?.totalFare ?? 0.0,
      pickupOtp: str(json['pickupOtp']),
      deliveryOtp: str(json['deliveryOtp']),
      podPhotoUrl: str(proof?['podPhotoUrl']) ?? str(json['podPhotoUrl']),
      cancelReason: str(json['cancellationReason']) ?? str(json['cancelReason']) ?? fallback?.cancelReason,
      cancellationFeeRupees: (json['cancellation'] is Map ? dbl((json['cancellation'] as Map)['feeRupees']) : null) ?? fallback?.cancellationFeeRupees,
      returnToSender: json['returnToSender'] is Map ? Map<String, dynamic>.from(json['returnToSender'] as Map) : fallback?.returnToSender,
      cancellation: json['cancellation'] is Map ? Map<String, dynamic>.from(json['cancellation'] as Map) : fallback?.cancellation,
      customerRating: _ratingOf(json['customerRating']) ?? fallback?.customerRating,
      tipRupees: _tipOf(json) ?? fallback?.tipRupees,
      trackingToken: (json['trackingToken'] is String && (json['trackingToken'] as String).isNotEmpty ? json['trackingToken'] as String : null) ?? fallback?.trackingToken,
      updatedAt: (updated != null ? DateTime.tryParse(updated) : null) ?? DateTime.now(),
    );
  }
}
