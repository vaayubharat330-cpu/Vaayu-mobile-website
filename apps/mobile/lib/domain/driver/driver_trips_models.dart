/// A driver's recent trips and earnings, as returned by GET /api/driver/earnings.
/// Wallet trips show what was credited after commission and GST; cash trips show the cash collected.
double _num(dynamic v) => v is num ? v.toDouble() : double.tryParse(v?.toString() ?? '') ?? 0.0;

class DriverTripRow {
  final String tripId;
  final DateTime? completedAt;
  final String? pickupAddress;
  final String? dropAddress;
  final double fare;
  final bool isCash;
  /// What the driver earned from this trip; null while a wallet payout is still being credited.
  final double? earned;
  final double cashCollected;
  final bool rated;
  /// A tip the customer added after delivery; the driver gets all of it.
  final double tip;
  /// Stars (1 to 5) the customer gave this driver for the trip; null when not rated.
  final int? customerRating;

  const DriverTripRow({
    required this.tripId,
    required this.completedAt,
    required this.pickupAddress,
    required this.dropAddress,
    required this.fare,
    required this.isCash,
    required this.earned,
    required this.cashCollected,
    this.rated = false,
    this.tip = 0,
    this.customerRating,
  });

  factory DriverTripRow.fromJson(Map<String, dynamic> j) => DriverTripRow(
        tripId: j['tripId']?.toString() ?? '',
        completedAt: DateTime.tryParse(j['completedAt']?.toString() ?? '')?.toLocal(),
        pickupAddress: j['pickupAddress']?.toString(),
        dropAddress: j['dropAddress']?.toString(),
        fare: _num(j['fare']),
        isCash: (j['paymentMethod']?.toString() ?? 'CASH') != 'WALLET',
        earned: j['earned'] == null ? null : _num(j['earned']),
        cashCollected: _num(j['cashCollected']),
        rated: j['rated'] == true,
        tip: _num(j['tip']),
        customerRating: j['customerRating'] is num ? (j['customerRating'] as num).toInt() : null,
      );

  /// What Vaayu kept from a wallet trip (commission and GST): the fare minus what was credited.
  /// Null for cash trips (the driver keeps the cash) and while the credit is still on its way.
  double? get deduction {
    final e = earned;
    if (isCash || e == null) return null;
    final d = fare - e;
    return d < 0 ? 0 : d;
  }

  /// Short reference the driver can quote to support.
  String get shortId => tripId.length <= 6 ? tripId : tripId.substring(tripId.length - 6);

  /// "Cash ₹188" or "Wallet ₹120 earned" / "Wallet, crediting".
  String get moneyLabel {
    if (isCash) return 'Cash ₹${cashCollected.toStringAsFixed(0)} collected';
    if (earned == null) return 'Wallet payment, crediting soon';
    return 'Wallet ₹${earned!.toStringAsFixed(0)} earned';
  }
}

class DriverEarningsDay {
  final String date;
  final bool isToday;
  final int trips;
  final double walletEarnings;
  final double cashCollected;
  final double total;
  const DriverEarningsDay({required this.date, required this.isToday, required this.trips, required this.walletEarnings, required this.cashCollected, required this.total});

  factory DriverEarningsDay.fromJson(Map<String, dynamic> j) => DriverEarningsDay(
        date: j['date']?.toString() ?? '',
        isToday: j['isToday'] == true,
        trips: (j['trips'] as num?)?.toInt() ?? 0,
        walletEarnings: _num(j['walletEarnings']),
        cashCollected: _num(j['cashCollected']),
        total: _num(j['total']),
      );
}

class DriverEarningsSummary {
  final int days;
  final int todayTrips;
  final double todayTotal;
  final int periodTrips;
  final double periodWallet;
  final double periodCash;
  final double periodTotal;
  final List<DriverEarningsDay> dayRows;
  final List<DriverTripRow> trips;
  final String note;

  /// Commission and GST kept from the wallet trips in this period.
  double get periodDeductions => trips.fold(0.0, (sum, t) => sum + (t.deduction ?? 0));

  /// Tips from customers on the trips listed.
  double get periodTips => trips.fold(0.0, (sum, t) => sum + t.tip);

  /// How many wallet trips that figure covers.
  int get deductionTrips => trips.where((t) => t.deduction != null).length;

  const DriverEarningsSummary({
    required this.days,
    required this.todayTrips,
    required this.todayTotal,
    required this.periodTrips,
    required this.periodWallet,
    required this.periodCash,
    required this.periodTotal,
    required this.dayRows,
    required this.trips,
    required this.note,
  });

  factory DriverEarningsSummary.fromJson(Map<String, dynamic> j, {int days = 7}) {
    final today = j['today'] is Map ? Map<String, dynamic>.from(j['today'] as Map) : const <String, dynamic>{};
    final period = j['period'] is Map ? Map<String, dynamic>.from(j['period'] as Map) : const <String, dynamic>{};
    return DriverEarningsSummary(
      days: days,
      todayTrips: (today['trips'] as num?)?.toInt() ?? 0,
      todayTotal: _num(today['total']),
      periodTrips: (period['trips'] as num?)?.toInt() ?? 0,
      periodWallet: _num(period['walletEarnings']),
      periodCash: _num(period['cashCollected']),
      periodTotal: _num(period['total']),
      dayRows: (j['days'] is List ? j['days'] as List : const []).whereType<Map>().map((e) => DriverEarningsDay.fromJson(Map<String, dynamic>.from(e))).toList(),
      trips: (j['trips'] is List ? j['trips'] as List : const []).whereType<Map>().map((e) => DriverTripRow.fromJson(Map<String, dynamic>.from(e))).toList(),
      note: j['note']?.toString() ?? '',
    );
  }
}
