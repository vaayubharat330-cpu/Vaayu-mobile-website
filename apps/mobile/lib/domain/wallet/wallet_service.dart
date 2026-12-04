/// Wallet calls: customer balance and top-up, driver earnings and withdrawal.
///
/// Until a payment provider is connected the server runs a simulated gateway:
/// top-ups add test money and approved withdrawals are marked paid without a
/// real bank transfer. Every money call carries an idempotency key so a retry
/// (double tap, lost response) is applied once.
library wallet_service;

import '../../core/network/api_client.dart';
import '../../core/network/api_error.dart';
import '../../core/network/idempotency_manager.dart';
import 'wallet_models.dart';

class WalletService {
  final ApiClient _apiClient;
  final IdempotencyManager _idempotencyManager;

  WalletService({required ApiClient apiClient, IdempotencyManager? idempotencyManager})
      : _apiClient = apiClient,
        _idempotencyManager = idempotencyManager ?? IdempotencyManager();

  /// A fresh key for one money action. Reuse the same key when retrying that action.
  String newIdempotencyKey(String prefix) => '${prefix}_${_idempotencyManager.generateUuidV4()}';

  Future<CustomerWallet> fetchCustomerWallet({int limit = 30}) async {
    final response = await _apiClient.get('/api/customer/wallet', queryParameters: {'limit': limit});
    final data = response.data;
    if (response.isSuccess && data is Map && data['wallet'] is Map) {
      return CustomerWallet.fromJson(Map<String, dynamic>.from(data['wallet'] as Map));
    }
    throw ApiException.fromResponse(response.statusCode, data, 'Could not load your wallet.');
  }

  /// Adds money to the customer wallet. Returns the new balance in rupees.
  Future<double> topUp({required double amount, required String idempotencyKey}) async {
    final response = await _apiClient.post(
      '/api/customer/wallet/top-up',
      body: {'amount': amount, 'idempotencyKey': idempotencyKey},
      idempotencyKey: idempotencyKey,
    );
    final data = response.data;
    if (response.isSuccess && data is Map && data['success'] == true) {
      final balance = data['balance'];
      return balance is num ? balance.toDouble() : double.tryParse(balance?.toString() ?? '') ?? 0.0;
    }
    throw ApiException.fromResponse(response.statusCode, data, 'Could not add money. Please try again.');
  }

  Future<DriverWallet> fetchDriverWallet({int limit = 30}) async {
    final response = await _apiClient.get('/api/driver/wallet', queryParameters: {'limit': limit});
    final data = response.data;
    if (response.isSuccess && data is Map && data['wallet'] is Map) {
      return DriverWallet.fromJson(Map<String, dynamic>.from(data['wallet'] as Map));
    }
    throw ApiException.fromResponse(response.statusCode, data, 'Could not load your earnings.');
  }

  /// Asks for a withdrawal to a UPI ID. The amount is held until operations approves it.
  Future<DriverPayout> requestPayout({
    required double amount,
    required String upiId,
    required String idempotencyKey,
  }) async {
    final response = await _apiClient.post(
      '/api/driver/wallet/withdraw',
      body: {'amount': amount, 'upiId': upiId.trim(), 'idempotencyKey': idempotencyKey},
      idempotencyKey: idempotencyKey,
    );
    final data = response.data;
    if (response.isSuccess && data is Map && data['payout'] is Map) {
      return DriverPayout.fromJson(Map<String, dynamic>.from(data['payout'] as Map));
    }
    throw ApiException.fromResponse(response.statusCode, data, 'Could not request the withdrawal.');
  }
}
