import '../../core/network/api_client.dart';

/// A driver's referral code and how many friends have applied with it.
class ReferralInfo {
  final String code;
  final int applied;
  final int approved;
  /// What the reward is, once Vaayu has set it. Null until then.
  final String? rewardText;
  const ReferralInfo({required this.code, required this.applied, required this.approved, this.rewardText});

  factory ReferralInfo.fromJson(Map<String, dynamic> j) => ReferralInfo(
        code: '${j['code'] ?? ''}',
        applied: (j['applied'] as num?)?.toInt() ?? 0,
        approved: (j['approved'] as num?)?.toInt() ?? 0,
        rewardText: j['rewardText'] is String && (j['rewardText'] as String).isNotEmpty ? j['rewardText'] as String : null,
      );

  String get shareText => 'Drive with Vaayu Partner and earn on every delivery. When you apply, enter my code $code.';
}

class ReferralService {
  final ApiClient _api;
  ReferralService({required ApiClient apiClient}) : _api = apiClient;

  Future<ReferralInfo> load() async {
    final response = await _api.get('/api/driver/referral');
    final data = response.data;
    if (response.isSuccess && data is Map && data['success'] == true && '${data['code'] ?? ''}'.isNotEmpty) {
      return ReferralInfo.fromJson(Map<String, dynamic>.from(data));
    }
    throw Exception('Could not load your referral code. Please try again.');
  }
}
