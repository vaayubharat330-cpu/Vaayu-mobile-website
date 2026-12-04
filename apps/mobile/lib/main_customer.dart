/// VAAYU: the customer app (personal and business). Build with `--flavor customer -t lib/main_customer.dart`.
library main_customer;

import 'package:flutter/material.dart';

import 'domain/auth/auth_service.dart';
import 'main.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const VaayuMobileApp(appRole: SignInRole.customer));
}
