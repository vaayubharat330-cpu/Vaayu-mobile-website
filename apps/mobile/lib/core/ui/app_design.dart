import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Which customer design the app shows: the new one (default) or the classic one, kept as it was.
/// The customer can switch in Account; the choice is saved on the phone.
class AppDesign {
  AppDesign._();

  static final ValueNotifier<bool> fresh = ValueNotifier<bool>(true);
  static const _storageKey = 'vaayu_customer_design';

  static Future<void> setFresh(bool value) async {
    fresh.value = value;
    try {
      await const FlutterSecureStorage().write(key: _storageKey, value: value ? 'fresh' : 'classic');
    } catch (_) {
      // Not saved (e.g. in tests): the choice still holds until the app closes.
    }
  }

  static Future<void> load() async {
    try {
      final saved = await const FlutterSecureStorage().read(key: _storageKey);
      if (saved == 'classic') fresh.value = false;
      if (saved == 'fresh') fresh.value = true;
    } catch (_) {
      // Keep the default.
    }
  }
}
