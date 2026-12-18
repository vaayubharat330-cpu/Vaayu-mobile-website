/// Vaayu Partner: the driver and fleet-owner app. Build with `--flavor driver -t lib/main_driver.dart`.
library main_driver;

import 'package:flutter/material.dart';

import 'domain/auth/auth_service.dart';
import 'core/i18n/app_language.dart';
import 'domain/driver/driver_prefs.dart';
import 'core/theme/theme_choice.dart';
import 'main.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await AppLanguage.load();
  await ThemeChoice.load();
  await DriverPrefs.load();
  runApp(const VaayuMobileApp(appRole: SignInRole.driver));
}
