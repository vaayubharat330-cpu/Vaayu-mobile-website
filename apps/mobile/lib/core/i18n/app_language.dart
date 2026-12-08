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
  // Texts that carry a number or a name: matched by shape, the captured parts are kept as they are.
  static final List<(RegExp, String, String)> _patterns = [
    (RegExp(r'^₹([\d.,]+) waiting for payout review$'), '₹\$1 भुगतान समीक्षा के इंतज़ार में', '₹\$1 చెల్లింపు సమీక్ష కోసం వేచి ఉంది'),
    (RegExp(r'^You can withdraw once you have ₹(\d+) or more\.$'), 'जब आपके पास ₹\$1 या अधिक हों तब आप निकाल सकते हैं।', 'మీ వద్ద ₹\$1 లేదా అంతకంటే ఎక్కువ ఉన్నప్పుడు ఉపసంహరించుకోవచ్చు.'),
    (RegExp(r'^Tip for trip (.+)$'), 'ट्रिप \$1 के लिए टिप', 'ట్రిప్ \$1 కి టిప్'),
    (RegExp(r'^Fares, last (\d+) days$'), 'किराया, पिछले \$1 दिन', 'ఛార్జీలు, గత \$1 రోజులు'),
    (RegExp(r'^(\d+) [Tt]rips?$'), '\$1 ट्रिप', '\$1 ట్రిప్‌లు'),
    (RegExp(r'^Commission and GST kept from (\d+) wallet (?:trip|trips): (.+)$'), 'वॉलेट की \$1 ट्रिप से कमीशन और जीएसटी कटा: \$2', 'వాలెట్ \$1 ట్రిప్‌ల నుండి కమీషన్ మరియు జీఎస్టీ తీసుకున్నది: \$2'),
    (RegExp(r'^Tips from customers, all yours: (.+)$'), 'ग्राहकों से टिप, पूरी आपकी: \$1', 'కస్టమర్ల నుండి టిప్‌లు, అన్నీ మీవే: \$1'),
    (RegExp(r'^Wallet (.+) · Cash (.+)$'), 'वॉलेट \$1 · नकद \$2', 'వాలెట్ \$1 · నగదు \$2'),
    (RegExp(r'^(.+) · Cash (.+) collected$'), '\$1 · नकद \$2 वसूला', '\$1 · నగదు \$2 వసూలు'),
    (RegExp(r'^(.+) · Wallet (.+) earned$'), '\$1 · वॉलेट \$2 कमाया', '\$1 · వాలెట్ \$2 సంపాదన'),
    (RegExp(r'^Last checked (\S+) · (.+)$'), 'अंतिम जाँच \$1 · \$2', 'చివరి తనిఖీ \$1 · \$2'),
    (RegExp(r'^Step (\d+) of (\d+)$'), 'चरण \$1 / \$2', 'దశ \$1 / \$2'),
    (RegExp(r'^No (.+) free near the pickup right now\. You can still book; we keep looking\.$'), 'पिकअप के पास अभी कोई \$1 खाली नहीं है। आप फिर भी बुक कर सकते हैं; हम खोजते रहेंगे।', 'పికప్ దగ్గర ప్రస్తుతం ఖాళీ \$1 లేదు. మీరు ఇప్పటికీ బుక్ చేయవచ్చు; మేము వెతుకుతూనే ఉంటాం.'),
  ];

  static String? _byPattern(String text, int column) {
    for (final p in _patterns) {
      final m = p.$1.firstMatch(text);
      if (m == null) continue;
      var out = column == 0 ? p.$2 : p.$3;
      for (var i = 1; i <= m.groupCount; i++) {
        out = out.replaceAll('\$$i', m.group(i) ?? '');
      }
      return out;
    }
    return null;
  }

  static String translate(String text) {
    switch (code.value) {
      case 'hi':
        return stringsHi[text] ?? _byPattern(text, 0) ?? text;
      case 'te':
        return stringsTe[text] ?? _byPattern(text, 1) ?? text;
      default:
        return text;
    }
  }
}

/// Short form used in widgets: `Text(tr('Where to?'))`.
String tr(String text) => AppLanguage.translate(text);
