import 'dart:convert';

import 'package:dio/dio.dart';

import '../../core/network/api_client.dart';
import '../../core/network/api_error.dart';
import '../../core/network/idempotency_manager.dart';
import '../../core/session/auth_contracts.dart';
import '../customer/customer_models.dart';

double _num(dynamic v) => v is num ? v.toDouble() : double.tryParse('$v') ?? 0;
String? _str(dynamic v) => v == null || '$v'.isEmpty ? null : '$v';

class BusinessUnavailable implements Exception {
  final String message;
  final String? code;
  const BusinessUnavailable(this.message, {this.code});
  bool get notRegistered => code == 'PROFILE_NOT_REGISTERED';
  @override
  String toString() => message;
}

class BusinessProfile {
  final String id, businessName, category, phone;
  final String? contactName, email, gstin, city, address;
  final String verificationStatus;
  final double walletBalance;
  const BusinessProfile({required this.id, required this.businessName, required this.category, required this.phone, this.contactName, this.email, this.gstin, this.city, this.address, required this.verificationStatus, required this.walletBalance});

  bool get verified => verificationStatus.toUpperCase() == 'VERIFIED' || verificationStatus.toUpperCase() == 'APPROVED';
  bool get rejected => verificationStatus.toUpperCase() == 'REJECTED';

  factory BusinessProfile.fromJson(Map<String, dynamic> j) => BusinessProfile(
        id: j['id']?.toString() ?? '',
        businessName: j['businessName']?.toString() ?? 'My business',
        category: j['category']?.toString() ?? '',
        phone: j['phone']?.toString() ?? '',
        contactName: _str(j['contactName']),
        email: _str(j['email']),
        gstin: _str(j['gstin']),
        city: _str(j['city']),
        address: _str(j['address']),
        verificationStatus: j['verificationStatus']?.toString() ?? 'PENDING_REVIEW',
        walletBalance: _num(j['walletBalance']),
      );
}

class SlaMetrics {
  final int totalOrders, deliveredOrders, totalBreaches;
  final double? complianceRate, onTimePickupRate, onTimeDeliveryRate;
  final String tier;
  const SlaMetrics({required this.totalOrders, required this.deliveredOrders, required this.totalBreaches, this.complianceRate, this.onTimePickupRate, this.onTimeDeliveryRate, required this.tier});

  factory SlaMetrics.fromJson(Map<String, dynamic> j) => SlaMetrics(
        totalOrders: _num(j['totalOrders']).toInt(),
        deliveredOrders: _num(j['deliveredOrders']).toInt(),
        totalBreaches: _num(j['totalBreaches']).toInt(),
        complianceRate: j['slaComplianceRate'] == null ? null : _num(j['slaComplianceRate']),
        onTimePickupRate: j['onTimePickupRate'] == null ? null : _num(j['onTimePickupRate']),
        onTimeDeliveryRate: j['onTimeDeliveryRate'] == null ? null : _num(j['onTimeDeliveryRate']),
        tier: j['slaTier']?.toString() ?? 'NO_DATA',
      );
}

class BusinessOrder {
  final String id, status;
  final String? pickup, drop, vehicleName, receiverName, pickupOtp, goods;
  final DateTime? createdAt;
  final double fare;
  const BusinessOrder({required this.id, required this.status, this.pickup, this.drop, this.vehicleName, this.receiverName, this.pickupOtp, this.goods, this.createdAt, required this.fare});

  bool get open => !const ['DELIVERED', 'COMPLETED', 'CANCELLED', 'RETURNED'].contains(status.toUpperCase());
  String get shortId => id.length <= 8 ? id : id.substring(id.length - 8);

  factory BusinessOrder.fromJson(Map<String, dynamic> j) => BusinessOrder(
        id: j['id']?.toString() ?? '',
        status: j['status']?.toString() ?? 'CREATED',
        pickup: _str(j['pickupAddress']),
        drop: _str(j['dropAddress']),
        vehicleName: _str(j['vehicleName']),
        receiverName: _str(j['receiverName']),
        pickupOtp: _str(j['pickupOtp']),
        goods: _str(j['goodsCategory']),
        createdAt: DateTime.tryParse(j['createdAt']?.toString() ?? '')?.toLocal(),
        fare: _num(j['totalFare']),
      );
}

class BusinessOrders {
  final int count, completedCount;
  final double totalSpend;
  final List<BusinessOrder> orders;
  const BusinessOrders({required this.count, required this.completedCount, required this.totalSpend, required this.orders});
}

class CsvRow {
  final int rowNumber;
  final String pickupAddress, dropAddress, recipientPhone, vehicleCategory;
  final double weightKg;
  final List<String> errors;
  const CsvRow({required this.rowNumber, required this.pickupAddress, required this.dropAddress, required this.recipientPhone, required this.weightKg, required this.vehicleCategory, required this.errors});
  factory CsvRow.fromJson(Map<String, dynamic> j) => CsvRow(
        rowNumber: _num(j['rowNumber']).toInt(),
        pickupAddress: j['pickupAddress']?.toString() ?? '',
        dropAddress: j['dropAddress']?.toString() ?? '',
        recipientPhone: j['recipientPhone']?.toString() ?? '',
        weightKg: _num(j['weightKg']),
        vehicleCategory: j['vehicleCategory']?.toString() ?? 'v_ace',
        errors: (j['errors'] as List? ?? const []).map((e) => '$e').toList(),
      );
}

class CsvParseResult {
  final List<CsvRow> valid, invalid;
  const CsvParseResult(this.valid, this.invalid);
}

/// One delivery ready to book: both ends have a position on the map.
class BatchDelivery {
  final PlaceResult pickup, drop;
  final String receiverPhone;
  final String receiverName;
  final String vehicleId;
  final String goods;
  final double? weightKg;
  const BatchDelivery({required this.pickup, required this.drop, required this.receiverPhone, this.receiverName = '', this.vehicleId = 'v_ace', this.goods = 'Commercial goods', this.weightKg});

  Map<String, dynamic> toJson() => {
        'pickupAddress': pickup.address,
        'pickupLat': pickup.lat,
        'pickupLng': pickup.lng,
        'dropAddress': drop.address,
        'dropLat': drop.lat,
        'dropLng': drop.lng,
        'recipientPhone': receiverPhone,
        if (receiverName.isNotEmpty) 'recipientName': receiverName,
        'vehicleId': vehicleId,
        'itemDescription': goods,
        if (weightKg != null) 'weightKg': weightKg,
      };
}

class BatchResult {
  final int count;
  final double totalFare;
  final List<BusinessOrder> trips;
  const BatchResult(this.count, this.totalFare, this.trips);
}

class BusinessSchedule {
  final String id, type, timeOfDay, status;
  final List<String> days;
  final String? futureDate, vehicleName, pickupAddress, dropAddress, itemDescription;
  const BusinessSchedule({required this.id, required this.type, required this.timeOfDay, required this.status, required this.days, this.futureDate, this.vehicleName, this.pickupAddress, this.dropAddress, this.itemDescription});
  bool get active => status.toUpperCase() == 'ACTIVE';
  factory BusinessSchedule.fromJson(Map<String, dynamic> j) => BusinessSchedule(
        id: j['id']?.toString() ?? '',
        type: j['type']?.toString() ?? 'RECURRING',
        timeOfDay: j['timeOfDay']?.toString() ?? '08:00',
        status: j['status']?.toString() ?? 'ACTIVE',
        days: (j['daysOfWeek'] as List? ?? const []).map((e) => '$e').toList(),
        futureDate: _str(j['futureDate']),
        vehicleName: _str(j['vehicleName']),
        pickupAddress: _str(j['pickupAddress']),
        dropAddress: _str(j['dropAddress']),
        itemDescription: _str(j['itemDescription']),
      );
}

class StaffMember {
  final String id, name, phone, role, branch;
  const StaffMember({required this.id, required this.name, required this.phone, required this.role, required this.branch});
  factory StaffMember.fromJson(Map<String, dynamic> j) => StaffMember(
        id: j['id']?.toString() ?? '',
        name: j['name']?.toString() ?? '',
        phone: j['phone']?.toString() ?? '',
        role: j['role']?.toString() ?? 'STORE_MANAGER',
        branch: j['branch']?.toString() ?? 'All Branches',
      );
}

const staffRoles = <String, String>{'OWNER': 'Owner', 'STORE_MANAGER': 'Store manager', 'BILLING': 'Billing'};

class WalletEntry {
  final String id, type;
  final double amount;
  final DateTime? at;
  const WalletEntry({required this.id, required this.type, required this.amount, this.at});
  factory WalletEntry.fromJson(Map<String, dynamic> j) => WalletEntry(id: j['id']?.toString() ?? '', type: j['type']?.toString() ?? '', amount: _num(j['amount']), at: DateTime.tryParse(j['createdAt']?.toString() ?? ''));
  String get label {
    switch (type) {
      case 'TOP_UP': return 'Money added';
      case 'ORDER_PAYMENT': return 'Delivery booked';
      case 'ORDER_REFUND': return 'Cancelled delivery, money back';
      case 'EARNING': return 'Earned by your vehicle';
      case 'ADMIN_CREDIT': return 'Credit from Vaayu support';
      default: return 'Wallet entry';
    }
  }
}

class BusinessWallet {
  final double balance;
  final bool topUpAvailable;
  final List<WalletEntry> entries;
  const BusinessWallet({required this.balance, required this.topUpAvailable, required this.entries});
  factory BusinessWallet.fromJson(Map<String, dynamic> j) => BusinessWallet(
        balance: _num(j['balance']),
        topUpAvailable: j['topUpAvailable'] == true,
        entries: (j['transactions'] as List? ?? const []).whereType<Map>().map((m) => WalletEntry.fromJson(Map<String, dynamic>.from(m))).toList(),
      );
}

class OwnVehicle {
  final String id, vehicleId, registrationNumber, status, driverStatus;
  final String? gstin, baseAddress, driverName;
  final bool keepForOwnUse;
  final List<({String id, DateTime? start, DateTime? end, String? label})> schedules;
  const OwnVehicle({required this.id, required this.vehicleId, required this.registrationNumber, required this.status, this.driverStatus = 'NO_DRIVER', this.gstin, this.baseAddress, this.driverName, required this.keepForOwnUse, required this.schedules});
  bool get approved => status == 'ACTIVE';
  factory OwnVehicle.fromJson(Map<String, dynamic> j) => OwnVehicle(
        id: j['id']?.toString() ?? '',
        vehicleId: j['vehicleId']?.toString() ?? '',
        registrationNumber: j['registrationNumber']?.toString() ?? '',
        status: j['status']?.toString() ?? 'PENDING_CHECK',
        driverStatus: j['driverStatus']?.toString() ?? 'NO_DRIVER',
        gstin: _str(j['gstin']),
        baseAddress: _str(j['baseAddress']),
        driverName: j['driver'] is Map ? _str((j['driver'] as Map)['name']) : null,
        keepForOwnUse: j['keepForOwnUse'] == true,
        schedules: [
          for (final m in (j['schedules'] as List? ?? const []).whereType<Map>())
            (id: m['id']?.toString() ?? '', start: DateTime.tryParse(m['start']?.toString() ?? '')?.toLocal(), end: DateTime.tryParse(m['end']?.toString() ?? '')?.toLocal(), label: _str(m['label']))
        ],
      );
}

class GstInvoice {
  final String invoiceNo, date, orderId;
  final double taxableValue, gst, total;
  const GstInvoice({required this.invoiceNo, required this.date, required this.orderId, required this.taxableValue, required this.gst, required this.total});
}

class GstMonth {
  final String month, note;
  final int orders;
  final double taxableValue, gst, total, itcAmount;
  final bool itcEligible;
  final List<GstInvoice> invoices;
  const GstMonth({required this.month, required this.note, required this.orders, required this.taxableValue, required this.gst, required this.total, required this.itcAmount, required this.itcEligible, required this.invoices});
}

class _FixedToken implements ITokenProvider {
  final String token;
  _FixedToken(this.token);
  @override
  Future<String> getValidToken() async => token;
  @override
  Future<String> refreshToken() async => token;
}

/// Business mode of the customer app. The business owner is the same person and phone number as the
/// customer, so opening Business swaps the customer's sign-in for a business one without a second code.
class BusinessService {
  final ApiClient _customerClient;
  final Dio? _businessDio;
  ApiClient? _business;
  BusinessService({required ApiClient customerClient, Dio? businessDio, ApiClient? businessClientForTest})
      : _customerClient = customerClient,
        _businessDio = businessDio,
        _business = businessClientForTest;

  ApiClient _withToken(String token) => ApiClient(baseUrl: _customerClient.baseUrl, tokenProvider: _FixedToken(token), idempotencyManager: IdempotencyManager(), dio: _businessDio);

  Future<ApiClient> _client() async {
    final existing = _business;
    if (existing != null) return existing;
    final response = await _customerClient.post('/api/auth/switch-profile', body: {'profile': 'BUSINESS'});
    final data = response.data;
    if (response.isSuccess && data is Map && data['token'] != null) return _business = _withToken(data['token'].toString());
    final code = data is Map ? data['code']?.toString() : null;
    if (code == 'PROFILE_NOT_REGISTERED') {
      throw const BusinessUnavailable('No business is registered to this mobile number yet.', code: 'PROFILE_NOT_REGISTERED');
    }
    throw BusinessUnavailable(apiErrorMessage(data, 'Could not open Business mode. Please try again.'), code: code);
  }

  /// Registers the customer's business. The new business can be used while it is "in review".
  Future<BusinessProfile> register({
    required String phone,
    required String businessName,
    required String category,
    required String contactName,
    String? email,
    String? gstin,
    String? city,
    String? address,
  }) async {
    final response = await _customerClient.post('/api/merchant/register', body: {
      'phone': phone,
      'businessName': businessName,
      'category': category,
      'contactName': contactName,
      if (email != null && email.isNotEmpty) 'email': email,
      if (gstin != null && gstin.isNotEmpty) 'gstin': gstin.toUpperCase(),
      if (city != null && city.isNotEmpty) 'city': city,
      if (address != null && address.isNotEmpty) 'address': address,
    });
    final data = response.data;
    if (response.isSuccess && data is Map && data['success'] == true && data['merchant'] is Map) {
      if (data['token'] != null) _business = _withToken(data['token'].toString());
      return BusinessProfile.fromJson(Map<String, dynamic>.from(data['merchant'] as Map));
    }
    throw BusinessUnavailable(apiErrorMessage(data, 'Could not register your business. Please try again.'));
  }

  Future<Map<String, dynamic>> _getOk(String path, {Map<String, dynamic>? query}) async {
    final client = await _client();
    final response = await client.get(path, queryParameters: query);
    final data = response.data;
    if (response.isSuccess && data is Map && data['success'] != false) return Map<String, dynamic>.from(data);
    throw BusinessUnavailable(apiErrorMessage(data, 'Something went wrong. Please try again.'));
  }

  Future<Map<String, dynamic>> _postOk(String path, Map<String, dynamic> body, {String? idempotencyKey}) async {
    final client = await _client();
    final response = await client.post(path, body: body, idempotencyKey: idempotencyKey);
    final data = response.data;
    if (response.isSuccess && data is Map && data['success'] != false) return Map<String, dynamic>.from(data);
    throw BusinessUnavailable(apiErrorMessage(data, 'Something went wrong. Please try again.'));
  }

  Future<BusinessProfile> profile() async {
    final d = await _getOk('/api/merchant/profile');
    return BusinessProfile.fromJson(Map<String, dynamic>.from(d['merchant'] as Map));
  }

  Future<SlaMetrics> sla() async => SlaMetrics.fromJson(Map<String, dynamic>.from((await _getOk('/api/merchant/sla-metrics'))['metrics'] as Map));

  /// [month] is "YYYY-MM", or null for everything.
  Future<BusinessOrders> orders({String? month}) async {
    final d = await _getOk('/api/merchant/orders', query: {if (month != null) 'month': month});
    final list = (d['orders'] as List? ?? const []).whereType<Map>().map((m) => BusinessOrder.fromJson(Map<String, dynamic>.from(m))).toList()
      ..sort((a, b) => (b.createdAt ?? DateTime(2000)).compareTo(a.createdAt ?? DateTime(2000)));
    return BusinessOrders(count: _num(d['count']).toInt(), completedCount: _num(d['completedCount']).toInt(), totalSpend: _num(d['totalSpend']), orders: list);
  }

  /// The month's orders as CSV text, for sending to an accountant.
  Future<String> exportOrdersCsv({String? month}) async {
    final client = await _client();
    final response = await client.get('/api/merchant/export/orders', queryParameters: {if (month != null) 'month': month});
    final data = response.data;
    if (response.isSuccess && data is String) return data;
    if (response.isSuccess && data is List<int>) return utf8.decode(data);
    throw BusinessUnavailable(apiErrorMessage(data, 'Could not prepare the export. Please try again.'));
  }

  Future<CsvParseResult> parseCsv(String csv) async {
    final d = await _postOk('/api/merchant/parse-csv', {'csvContent': csv});
    List<CsvRow> rows(String k) => (d[k] as List? ?? const []).whereType<Map>().map((m) => CsvRow.fromJson(Map<String, dynamic>.from(m))).toList();
    return CsvParseResult(rows('validRows'), rows('invalidRows'));
  }

  /// Books every delivery in one go. [idempotencyKey] makes a retry after a dropped connection safe.
  Future<BatchResult> bookBatch(List<BatchDelivery> deliveries, {required String idempotencyKey, String? poReference}) async {
    final d = await _postOk('/api/merchant/batch-booking', {
      'idempotencyKey': idempotencyKey,
      if (poReference != null && poReference.isNotEmpty) 'poReference': poReference,
      'bookings': deliveries.map((e) => e.toJson()).toList(),
    }, idempotencyKey: idempotencyKey);
    final trips = (d['trips'] as List? ?? const []).whereType<Map>().map((m) => BusinessOrder.fromJson(Map<String, dynamic>.from(m))).toList();
    return BatchResult(_num(d['count']).toInt(), _num(d['totalFare']), trips);
  }

  Future<List<BusinessSchedule>> schedules() async =>
      ((await _getOk('/api/merchant/schedules'))['schedules'] as List? ?? const []).whereType<Map>().map((m) => BusinessSchedule.fromJson(Map<String, dynamic>.from(m))).toList();

  Future<BusinessSchedule> createSchedule({
    required String type,
    required String timeOfDay,
    required List<String> days,
    String? futureDate,
    required String vehicleId,
    required String vehicleName,
    required PlaceResult pickup,
    required PlaceResult drop,
    required String itemDescription,
  }) async {
    final d = await _postOk('/api/merchant/schedules', {
      'type': type,
      'timeOfDay': timeOfDay,
      'daysOfWeek': days,
      if (futureDate != null) 'futureDate': futureDate,
      'vehicleType': vehicleId,
      'vehicleName': vehicleName,
      'pickupAddress': pickup.address,
      'pickupLat': pickup.lat,
      'pickupLng': pickup.lng,
      'dropAddress': drop.address,
      'dropLat': drop.lat,
      'dropLng': drop.lng,
      'itemDescription': itemDescription,
    });
    return BusinessSchedule.fromJson(Map<String, dynamic>.from(d['schedule'] as Map));
  }

  Future<void> cancelSchedule(String id) async => _postOk('/api/merchant/schedules/cancel', {'schedule_id': id});

  Future<List<StaffMember>> staff() async =>
      ((await _getOk('/api/merchant/staff'))['staff'] as List? ?? const []).whereType<Map>().map((m) => StaffMember.fromJson(Map<String, dynamic>.from(m))).toList();

  Future<StaffMember> addStaff({required String name, required String phone, required String role, String? branch}) async {
    final d = await _postOk('/api/merchant/staff', {'name': name, 'phone': phone, 'role': role, if (branch != null && branch.isNotEmpty) 'branch': branch});
    return StaffMember.fromJson(Map<String, dynamic>.from(d['staff'] as Map));
  }

  Future<BusinessWallet> wallet() async => BusinessWallet.fromJson(await _getOk('/api/merchant/wallet'));

  /// Adds money to the Business wallet. The same [idempotencyKey] never adds twice.
  Future<double> topUp(double amount, String idempotencyKey) async =>
      _num((await _postOk('/api/merchant/wallet/top-up', {'amount': amount, 'idempotencyKey': idempotencyKey}))['balance']);

  Future<List<OwnVehicle>> vehicles() async =>
      ((await _getOk('/api/merchant/vehicles'))['vehicles'] as List? ?? const []).whereType<Map>().map((m) => OwnVehicle.fromJson(Map<String, dynamic>.from(m))).toList();

  Future<void> addVehicle({required String registrationNumber, required String vehicleId, String? gstin, String? baseAddress, String? driverName, String? driverPhone}) async {
    await _postOk('/api/merchant/vehicles', {
      'registrationNumber': registrationNumber,
      'vehicleId': vehicleId,
      if (gstin != null && gstin.trim().isNotEmpty) 'gstin': gstin.trim(),
      if (baseAddress != null && baseAddress.trim().isNotEmpty) 'baseAddress': baseAddress.trim(),
      'driver': {'name': driverName ?? '', 'phone': driverPhone ?? ''},
    });
  }

  Future<void> setKeepForOwnUse(String vehicleId, bool keep) async => _postOk('/api/merchant/vehicles/own-use', {'vehicleId': vehicleId, 'keepForOwnUse': keep});

  Future<void> planVehicleJob(String vehicleId, DateTime start, DateTime end, String label) async =>
      _postOk('/api/merchant/vehicles/schedule', {'vehicleId': vehicleId, 'start': start.toUtc().toIso8601String(), 'end': end.toUtc().toIso8601String(), 'label': label});

  Future<void> removeVehicleJob(String scheduleId) async => _postOk('/api/merchant/vehicles/schedule/remove', {'scheduleId': scheduleId});

  /// GST files for one month ("YYYY-MM").
  Future<GstMonth> gst(String month) async {
    final d = await _getOk('/api/merchant/gst/summary', query: {'month': month});
    final sm = Map<String, dynamic>.from(d['summary'] as Map);
    return GstMonth(
      month: month,
      note: sm['note']?.toString() ?? '',
      orders: _num(sm['orders']).toInt(),
      taxableValue: _num(sm['taxableValue']),
      gst: _num(sm['gst']),
      total: _num(sm['total']),
      itcAmount: _num(sm['itcAmount']),
      itcEligible: sm['itcEligible'] == true,
      invoices: [
        for (final m in (d['invoices'] as List? ?? const []).whereType<Map>())
          GstInvoice(invoiceNo: m['invoiceNo']?.toString() ?? '', date: m['date']?.toString() ?? '', orderId: m['orderId']?.toString() ?? '', taxableValue: _num(m['taxableValue']), gst: _num(m['gst']), total: _num(m['total']))
      ],
    );
  }

  /// The month's GST file as CSV text, to copy or share.
  Future<String> exportGstCsv(String month) async {
    final client = await _client();
    final response = await client.get('/api/merchant/gst/export', queryParameters: {'month': month});
    final data = response.data;
    if (response.isSuccess && data is String) return data;
    if (response.isSuccess && data is List<int>) return utf8.decode(data);
    throw BusinessUnavailable(apiErrorMessage(data, 'Could not prepare the GST file. Please try again.'));
  }
}
