import '../support/support_service.dart';
import 'driver_prefs.dart';

/// Support for drivers: adds the driver's chosen support language to every request they raise,
/// so the Vaayu team replies or calls back in that language.
class DriverSupportService extends SupportService {
  DriverSupportService({required super.apiClient});

  static String get languageNote => 'Preferred support language: ${DriverPrefs.supportLanguages[DriverPrefs.supportLanguage.value] ?? 'English'}';

  @override
  Future<SupportTicket> createTicket({required String topic, required String subject, String? description, String? tripId}) {
    final d = (description == null || description.trim().isEmpty) ? languageNote : '${description.trim()}\n\n$languageNote';
    return super.createTicket(topic: topic, subject: subject, description: d, tripId: tripId);
  }

  @override
  Future<String> requestCallBack({String? reason, String? tripId}) {
    final r = (reason == null || reason.trim().isEmpty) ? languageNote : '${reason.trim()} ($languageNote)';
    return super.requestCallBack(reason: r, tripId: tripId);
  }
}
