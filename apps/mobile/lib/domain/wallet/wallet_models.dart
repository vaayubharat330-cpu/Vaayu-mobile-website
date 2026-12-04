/// In-app wallet models. Money comes from the server's double-entry ledger; the app
/// never computes a balance itself.
library wallet_models;

double _toDouble(dynamic v) => v is num ? v.toDouble() : double.tryParse(v?.toString() ?? '') ?? 0.0;

class WalletTransaction {
  final String entryId;
  final String? type;
  final String? tripId;
  final String? description;
  /// Signed amount in rupees: positive adds to this wallet, negative takes from it.
  final double amount;
  final DateTime? createdAt;

  const WalletTransaction({
    required this.entryId,
    required this.amount,
    this.type,
    this.tripId,
    this.description,
    this.createdAt,
  });

  bool get isCredit => amount > 0;

  /// Plain-language label for the ledger entry type.
  String get label {
    switch (type) {
      case 'CUSTOMER_TOPUP':
      case 'TOP_UP':
        return 'Money added';
      case 'TRIP_ESCROW':
        return 'Trip fare held';
      case 'TRIP_REFUND':
        return 'Trip fare refunded';
      case 'ESCROW_EXPIRY':
        return 'Trip fare released';
      case 'TRIP_ADJUSTMENT':
        return 'Trip adjustment';
      case 'GOODWILL_CREDIT':
        return 'Credit from VAAYU support';
      case 'TRIP_SETTLEMENT':
        return 'Trip earnings';
      case 'DRIVER_PAYOUT':
      case 'PAYOUT_REQUEST':
        return 'Withdrawal requested';
      case 'DRIVER_PAYOUT_REVERSED':
        return 'Withdrawal returned';
      default:
        return (description != null && description!.isNotEmpty) ? description! : 'Wallet entry';
    }
  }

  factory WalletTransaction.fromJson(Map<String, dynamic> json) => WalletTransaction(
        entryId: json['entryId']?.toString() ?? '',
        type: json['type']?.toString(),
        tripId: json['tripId']?.toString(),
        description: json['description']?.toString(),
        amount: json['amount'] != null ? _toDouble(json['amount']) : _toDouble(json['amountPaise']) / 100,
        createdAt: DateTime.tryParse(json['createdAt']?.toString() ?? '')?.toLocal(),
      );
}

List<WalletTransaction> _transactions(dynamic raw) => raw is List
    ? raw.whereType<Map>().map((m) => WalletTransaction.fromJson(Map<String, dynamic>.from(m))).toList()
    : const <WalletTransaction>[];

class CustomerWallet {
  final double balance;
  /// SIMULATED until a payment provider is connected; LIVE afterwards.
  final String gateway;
  final bool topUpAvailable;
  final double topUpMin;
  final double topUpMax;
  final double walletMax;
  final List<WalletTransaction> transactions;

  const CustomerWallet({
    required this.balance,
    required this.gateway,
    required this.topUpAvailable,
    required this.topUpMin,
    required this.topUpMax,
    required this.walletMax,
    required this.transactions,
  });

  bool get isTestMoney => gateway == 'SIMULATED';

  factory CustomerWallet.fromJson(Map<String, dynamic> json) {
    final limits = json['limits'] is Map ? Map<String, dynamic>.from(json['limits'] as Map) : const <String, dynamic>{};
    return CustomerWallet(
      balance: _toDouble(json['balance']),
      gateway: json['gateway']?.toString() ?? 'SIMULATED',
      topUpAvailable: json['topUpAvailable'] == true,
      topUpMin: limits['topUpMin'] != null ? _toDouble(limits['topUpMin']) : 10,
      topUpMax: limits['topUpMax'] != null ? _toDouble(limits['topUpMax']) : 10000,
      walletMax: limits['walletMax'] != null ? _toDouble(limits['walletMax']) : 50000,
      transactions: _transactions(json['transactions']),
    );
  }
}

class DriverPayout {
  final String id;
  final double amount;
  final String status; // PENDING, PAID, REJECTED
  final String? upiId;
  final String? transactionId;
  final String? notes;
  final DateTime? createdAt;

  const DriverPayout({
    required this.id,
    required this.amount,
    required this.status,
    this.upiId,
    this.transactionId,
    this.notes,
    this.createdAt,
  });

  factory DriverPayout.fromJson(Map<String, dynamic> json) => DriverPayout(
        id: json['id']?.toString() ?? '',
        amount: _toDouble(json['amount']),
        status: (json['status']?.toString() ?? 'PENDING').toUpperCase(),
        upiId: json['upiId']?.toString() ?? json['upi_id']?.toString(),
        transactionId: json['transactionId']?.toString(),
        notes: json['adminNotes']?.toString() ?? json['notes']?.toString(),
        createdAt: DateTime.tryParse((json['createdAt'] ?? json['requestedAt'] ?? json['date'])?.toString() ?? '')?.toLocal(),
      );
}

class DriverWallet {
  final double withdrawable;
  final double heldForPayout;
  final String gateway;
  final double payoutMin;
  final double payoutMax;
  final String? note;
  final List<WalletTransaction> transactions;
  final List<DriverPayout> payouts;

  const DriverWallet({
    required this.withdrawable,
    required this.heldForPayout,
    required this.gateway,
    required this.payoutMin,
    required this.payoutMax,
    required this.transactions,
    required this.payouts,
    this.note,
  });

  bool get isTestMoney => gateway == 'SIMULATED';

  factory DriverWallet.fromJson(Map<String, dynamic> json) {
    final limits = json['limits'] is Map ? Map<String, dynamic>.from(json['limits'] as Map) : const <String, dynamic>{};
    final rawPayouts = json['payouts'];
    return DriverWallet(
      withdrawable: _toDouble(json['withdrawable']),
      heldForPayout: _toDouble(json['heldForPayout']),
      gateway: json['gateway']?.toString() ?? 'SIMULATED',
      payoutMin: limits['payoutMin'] != null ? _toDouble(limits['payoutMin']) : 100,
      payoutMax: limits['payoutMax'] != null ? _toDouble(limits['payoutMax']) : 50000,
      note: json['note']?.toString(),
      transactions: _transactions(json['transactions']),
      payouts: rawPayouts is List
          ? rawPayouts.whereType<Map>().map((m) => DriverPayout.fromJson(Map<String, dynamic>.from(m))).toList()
          : const <DriverPayout>[],
    );
  }
}
