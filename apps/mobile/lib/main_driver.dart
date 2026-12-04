/// VAAYU Partner: the driver and fleet-owner app. Build with `--flavor driver -t lib/main_driver.dart`.
library main_driver;

import 'package:flutter/material.dart';

import 'domain/auth/auth_service.dart';
import 'main.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const VaayuMobileApp(appRole: SignInRole.driver));
}
