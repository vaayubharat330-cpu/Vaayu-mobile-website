import 'dart:io' show Platform;

import 'package:flutter_ringtone_player/flutter_ringtone_player.dart';
import 'package:flutter_tts/flutter_tts.dart';

import 'driver_prefs.dart';

/// Plays the chosen order sound and reads the new order out in the chosen audio language.
class OrderAlert {
  OrderAlert._();
  static final FlutterRingtonePlayer _player = FlutterRingtonePlayer();
  static FlutterTts? _tts;
  static String? _lastOrderId;

  static const _locale = {'en': 'en-IN', 'hi': 'hi-IN', 'te': 'te-IN'};

  static String sentence(String language, num fare) {
    final f = fare.round();
    switch (language) {
      case 'hi': return 'नया डिलीवरी ऑर्डर. किराया $f रुपये.';
      case 'te': return 'కొత్త డెలివరీ ఆర్డర్. ఛార్జీ $f రూపాయలు.';
      default: return 'New delivery order. Fare $f rupees.';
    }
  }

  /// Once per order. [preview] plays the sound even if the same order was already announced.
  static Future<void> play({required String orderId, required num fare, bool preview = false}) async {
    if (Platform.environment.containsKey('FLUTTER_TEST')) return;
    if (!preview && _lastOrderId == orderId) return;
    _lastOrderId = orderId;
    await playSound(DriverPrefs.alertSound.value);
    final lang = DriverPrefs.audioLanguage.value;
    if (lang == 'off') return;
    try {
      await Future<void>.delayed(const Duration(milliseconds: 900));
      final tts = _tts ??= FlutterTts();
      await tts.setLanguage(_locale[lang] ?? 'en-IN');
      await tts.setSpeechRate(0.45);
      await tts.speak(sentence(lang, fare));
    } catch (_) {}
  }

  static Future<void> playSound(String sound) async {
    if (Platform.environment.containsKey('FLUTTER_TEST')) return;
    try {
      switch (sound) {
        case 'ringtone': await _player.playRingtone(looping: false, volume: 1.0); break;
        case 'alarm': await _player.playAlarm(looping: false, volume: 1.0, asAlarm: true); break;
        case 'silent': break;
        default: await _player.playNotification(volume: 1.0);
      }
    } catch (_) {}
  }

  static Future<void> previewVoice(String lang) async {
    if (Platform.environment.containsKey('FLUTTER_TEST') || lang == 'off') return;
    try {
      final tts = _tts ??= FlutterTts();
      await tts.setLanguage(_locale[lang] ?? 'en-IN');
      await tts.setSpeechRate(0.45);
      await tts.speak(sentence(lang, 195));
    } catch (_) {}
  }
}
