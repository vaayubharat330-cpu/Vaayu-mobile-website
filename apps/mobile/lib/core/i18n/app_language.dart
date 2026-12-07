import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'strings_hi.dart';
import 'strings_te.dart';

/// The language the app shows text in. English is the default; Hindi and Telugu are translated
/// for the main booking, trip and delivery screens. Anything not yet translated shows in English,
/// so a screen is never blank.
class AppLanguage {
  AppLanguage._();

  static const supported = <String, String>{
    'en': 'English',
    'hi': 'हिन्दी (Hindi)',
    'te': 'తెలుగు (Telugu)',
  };

  /// The chosen language code. The app rebuilds when it changes.
  static final ValueNotifier<String> code = ValueNotifier<String>('en');

  static const _storageKey = 'vaayu_app_language';

  /// Chooses the language and remembers it on this phone.
  static Future<void> set(String value) async {
    if (!supported.containsKey(value)) return;
    code.value = value;
    try {
      await const FlutterSecureStorage().write(key: _storageKey, value: value);
    } catch (_) {
      // Remembering the choice is a convenience; the app still switches language now.
    }
  }

  /// Reads the language saved on this phone, if any. Call once before the app starts.
  static Future<void> load() async {
    try {
      final saved = await const FlutterSecureStorage().read(key: _storageKey);
      if (saved != null && supported.containsKey(saved)) code.value = saved;
    } catch (_) {
      // Unreadable storage: stay in English.
    }
  }

  /// [text] in the chosen language, or [text] itself when there is no translation.
  static String translate(String text) {
    switch (code.value) {
      case 'hi':
        return stringsHi[text] ?? text;
      case 'te':
        return stringsTe[text] ?? text;
      default:
        return text;
    }
  }
}

/// Short form used in widgets: `Text(tr('Where to?'))`.
String tr(String text) => AppLanguage.translate(text);
