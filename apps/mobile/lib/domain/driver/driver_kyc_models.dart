/// KYC checklist as the driver sees it: one row per document with a single status word and
/// plain-language reasons from the server. Built from the `kyc_summary` returned by /api/documents.
class KycDocumentItem {
  final String group;
  final String documentType;
  final String title;
  final bool required;
  final String status; // VERIFIED, IN_REVIEW, ACTION_REQUIRED, MISSING
  final List<String> messages;
  final bool verifiedByAi;
  const KycDocumentItem({
    required this.group,
    required this.documentType,
    required this.title,
    required this.required,
    required this.status,
    this.messages = const [],
    this.verifiedByAi = false,
  });

  bool get isVerified => status == 'VERIFIED';
  bool get needsAction => status == 'ACTION_REQUIRED';
  bool get isMissing => status == 'MISSING';
  bool get isInReview => status == 'IN_REVIEW';

  String get statusLabel {
    switch (status) {
      case 'VERIFIED': return 'Verified';
      case 'IN_REVIEW': return 'In review';
      case 'ACTION_REQUIRED': return 'Action needed';
      default: return 'Not uploaded';
    }
  }
}

class DriverKycChecklist {
  final List<KycDocumentItem> items;
  final bool approved;
  const DriverKycChecklist({required this.items, required this.approved});

  static const _groups = <List<Object>>[
    ['license', 'DRIVING_LICENSE', 'Driving licence', true],
    ['pan', 'PAN', 'PAN card', true],
    ['vehicle', 'VEHICLE_PHOTO', 'Vehicle photo (number plate visible)', true],
    ['selfie', 'PROFILE_PHOTO', 'Selfie (face check)', true],
  ];

  /// The order the guided flow asks in. Only `required` ones block approval today; the others are asked for
  /// and can be skipped for now.
  static const _guidedGroups = <List<Object>>[
    ['selfie', 'PROFILE_PHOTO', 'Selfie (face check)', true],
    ['aadhaar', 'AADHAAR', 'Aadhaar card', false],
    ['pan', 'PAN', 'PAN card', true],
    ['bank', 'BANK_PASSBOOK', 'Bank passbook', false],
    ['license', 'DRIVING_LICENSE', 'Driving licence', true],
    ['rc', 'RC', 'Vehicle RC', false],
    ['puc', 'PUC', 'Pollution certificate (PUC)', false],
    ['insurance', 'INSURANCE', 'Vehicle insurance', false],
    ['vehicle', 'VEHICLE_PHOTO', 'Vehicle photo (number plate visible)', true],
  ];

  static List<KycDocumentItem> guidedFromSummary(Map<String, dynamic>? summary) {
    final checklist = summary != null && summary['checklist'] is Map ? Map<String, dynamic>.from(summary['checklist'] as Map) : <String, dynamic>{};
    return [
      for (final g in _guidedGroups)
        () {
          final entry = checklist[g[0]] is Map ? Map<String, dynamic>.from(checklist[g[0]] as Map) : const <String, dynamic>{};
          final status = (entry['status'] ?? (entry['verified'] == true ? 'VERIFIED' : entry['uploaded'] == true ? 'IN_REVIEW' : 'MISSING')).toString();
          return KycDocumentItem(
            group: g[0] as String,
            documentType: g[1] as String,
            title: g[2] as String,
            required: g[3] as bool,
            status: status,
            messages: entry['messages'] is List ? (entry['messages'] as List).map((e) => e.toString()).toList() : const [],
            verifiedByAi: entry['verifiedBy'] == 'AI',
          );
        }(),
    ];
  }

  factory DriverKycChecklist.fromSummary(Map<String, dynamic>? summary) {
    final checklist = summary != null && summary['checklist'] is Map ? Map<String, dynamic>.from(summary['checklist'] as Map) : <String, dynamic>{};
    final items = <KycDocumentItem>[];
    for (final g in _groups) {
      final entry = checklist[g[0]] is Map ? Map<String, dynamic>.from(checklist[g[0]] as Map) : const <String, dynamic>{};
      final status = (entry['status'] ?? (entry['verified'] == true ? 'VERIFIED' : entry['uploaded'] == true ? 'IN_REVIEW' : 'MISSING')).toString();
      items.add(KycDocumentItem(
        group: g[0] as String,
        documentType: g[1] as String,
        title: g[2] as String,
        required: g[3] as bool,
        status: status,
        messages: entry['messages'] is List ? (entry['messages'] as List).map((e) => e.toString()).toList() : const [],
        verifiedByAi: entry['verifiedBy'] == 'AI',
      ));
    }
    return DriverKycChecklist(items: items, approved: summary?['status'] == 'APPROVED');
  }

  Iterable<KycDocumentItem> get requiredItems => items.where((i) => i.required);
  int get verifiedCount => requiredItems.where((i) => i.isVerified).length;
  int get requiredCount => requiredItems.length;

  /// Headline for the top of the screen.
  String get headline {
    if (approved) return 'You are verified';
    if (requiredItems.any((i) => i.needsAction)) return 'Action needed';
    if (requiredItems.every((i) => !i.isMissing)) return 'Documents in review';
    return 'Upload your documents';
  }

  String get subline {
    if (approved && verifiedCount < requiredCount) return 'The Vaayu team has approved you. You can go online and take trips. Upload any missing documents so your profile is complete.';
    if (approved) return 'All your documents are checked. You can go online and take trips.';
    if (requiredItems.any((i) => i.needsAction)) return 'Fix the documents marked below and upload them again.';
    if (requiredItems.every((i) => !i.isMissing)) return 'A team member is checking the last details. We will tell you as soon as you are approved.';
    return '$verifiedCount of $requiredCount required documents are verified. Upload the rest to get approved.';
  }
}
