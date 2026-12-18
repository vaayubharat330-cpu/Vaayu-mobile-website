/// Vaayu: the customer app (personal and business). Build with `--flavor customer -t lib/main_customer.dart`.
library main_customer;

import 'core/ui/app_design.dart';
import 'package:flutter/material.dart';

import 'domain/auth/auth_service.dart';
import 'core/i18n/app_language.dart';
import 'core/theme/theme_choice.dart';
import 'main.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await AppLanguage.load();
  await ThemeChoice.load();
  await AppDesign.load();
  runApp(const VaayuMobileApp(appRole: SignInRole.customer));
}
