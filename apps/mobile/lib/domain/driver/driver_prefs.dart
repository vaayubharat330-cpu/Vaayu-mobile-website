import 'dart:io' show Platform;

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Vaayu Partner app settings (Account > App settings), kept on the phone.
class DriverPrefs {
  DriverPrefs._();

  static const _storage = FlutterSecureStorage(aOptions: AndroidOptions(encryptedSharedPreferences: true));
  static bool get _inTest => Platform.environment.containsKey('FLUTTER_TEST');

  /// Dark theme on or off.
  static final ValueNotifier<bool> darkTheme = ValueNotifier<bool>(false);

  /// Language the app speaks new orders in: en, hi, te, or off.
  static final ValueNotifier<String> audioLanguage = ValueNotifier<String>('en');

  /// Language the driver wants support to talk in: en, hi or te. Sent with every request they raise.
  static final ValueNotifier<String> supportLanguage = ValueNotifier<String>('en');

  /// Sound for a new order: notification, ringtone, alarm, or silent.
  static final ValueNotifier<String> alertSound = ValueNotifier<String>('notification');

  static const audioLanguages = <String, String>{'en': 'English', 'hi': 'हिन्दी (Hindi)', 'te': 'తెలుగు (Telugu)', 'off': 'No voice'};
  static const supportLanguages = <String, String>{'en': 'English', 'hi': 'हिन्दी (Hindi)', 'te': 'తెలుగు (Telugu)'};
  static const alertSounds = <String, String>{'notification': 'Notification tone', 'ringtone': 'Ringtone', 'alarm': 'Loud alarm', 'silent': 'Silent'};

  static Future<void> load() async {
    if (_inTest) return;
    try {
      final all = await _storage.readAll();
      darkTheme.value = all['driver_dark_theme'] == '1';
      final a = all['driver_audio_language'];
      if (a != null && audioLanguages.containsKey(a)) audioLanguage.value = a;
      final s = all['driver_support_language'];
      if (s != null && supportLanguages.containsKey(s)) supportLanguage.value = s;
      final t = all['driver_alert_sound'];
      if (t != null && alertSounds.containsKey(t)) alertSound.value = t;
    } catch (_) {}
  }

  static Future<void> _save(String key, String value) async {
    if (_inTest) return;
    try {
      await _storage.write(key: key, value: value);
    } catch (_) {}
  }

  static Future<void> setDarkTheme(bool on) async { darkTheme.value = on; await _save('driver_dark_theme', on ? '1' : '0'); }
  static Future<void> setAudioLanguage(String v) async { audioLanguage.value = v; await _save('driver_audio_language', v); }
  static Future<void> setSupportLanguage(String v) async { supportLanguage.value = v; await _save('driver_support_language', v); }
  static Future<void> setAlertSound(String v) async { alertSound.value = v; await _save('driver_alert_sound', v); }
}
