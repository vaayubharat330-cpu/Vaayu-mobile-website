import 'dart:io' show Platform;

import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Light, dark or automatic (follows the phone). Chosen in Account, kept on the phone.
class ThemeChoice {
  ThemeChoice._();

  static const _key = 'theme_mode';
  static const _storage = FlutterSecureStorage(aOptions: AndroidOptions(encryptedSharedPreferences: true));
  static bool get _inTest => Platform.environment.containsKey('FLUTTER_TEST');

  static final ValueNotifier<ThemeMode> mode = ValueNotifier<ThemeMode>(ThemeMode.system);

  static String _name(ThemeMode m) => m == ThemeMode.light ? 'light' : (m == ThemeMode.dark ? 'dark' : 'auto');

  /// Reads the saved choice. Call once before the app starts.
  static Future<void> load() async {
    if (_inTest) return;
    try {
      final v = await _storage.read(key: _key);
      if (v == 'light') mode.value = ThemeMode.light;
      if (v == 'dark') mode.value = ThemeMode.dark;
    } catch (_) {}
  }

  static Future<void> set(ThemeMode m) async {
    mode.value = m;
    if (_inTest) return;
    try {
      await _storage.write(key: _key, value: _name(m));
    } catch (_) {}
  }
}
