import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../domain/auth/auth_service.dart';
import '../../common/widgets/vaayu_button.dart';
import '../../common/widgets/vaayu_card.dart';

/// Phone + OTP sign-in for customers and driver partners.
///
/// Step 1: choose Customer or Driver, enter the mobile number (and a name when
/// creating an account). Step 2: enter the code sent to that number.
class LoginScreen extends StatefulWidget {
  final AuthService authService;
  final void Function(SignInResult result) onSignedIn;
  /// True in development builds: shows where to read the code while SMS is not connected.
  final bool showDevelopmentHint;

  const LoginScreen({
    super.key,
    required this.authService,
    required this.onSignedIn,
    this.showDevelopmentHint = false,
  });

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _phoneController = TextEditingController();
  final _nameController = TextEditingController();
  final _otpController = TextEditingController();

  SignInRole _role = SignInRole.customer;
  bool _isSignUp = false;
  bool _busy = false;
  String? _error;
  OtpChallenge? _challenge;
  int _resendIn = 0;
  Timer? _resendTimer;

  @override
  void dispose() {
    _resendTimer?.cancel();
    _phoneController.dispose();
    _nameController.dispose();
    _otpController.dispose();
    super.dispose();
  }

  void _startResendTimer(int seconds) {
    _resendTimer?.cancel();
    setState(() => _resendIn = seconds);
    _resendTimer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) {
        t.cancel();
        return;
      }
      setState(() => _resendIn = _resendIn > 0 ? _resendIn - 1 : 0);
      if (_resendIn == 0) t.cancel();
    });
  }

  Future<void> _sendCode() async {
    if (_isSignUp && _nameController.text.trim().length < 2) {
      setState(() => _error = 'Enter your name to create an account.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final challenge = await widget.authService.sendOtp(
        phone: _phoneController.text,
        role: _role,
        isSignUp: _isSignUp,
        name: _isSignUp ? _nameController.text : null,
      );
      if (!mounted) return;
      setState(() {
        _challenge = challenge;
        _busy = false;
        _otpController.clear();
      });
      _startResendTimer(challenge.resendAfterSeconds);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = e.toString();
      });
    }
  }

  Future<void> _verify() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final result = await widget.authService.verifyOtp(
        phone: _phoneController.text,
        otp: _otpController.text,
        role: _role,
        isSignUp: _isSignUp,
        name: _isSignUp ? _nameController.text : null,
      );
      if (!mounted) return;
      setState(() => _busy = false);
      widget.onSignedIn(result);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = e.toString();
      });
    }
  }

  void _changeNumber() {
    _resendTimer?.cancel();
    setState(() {
      _challenge = null;
      _error = null;
      _resendIn = 0;
    });
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final textTheme = Theme.of(context).textTheme;

    return Scaffold(
      backgroundColor: colors.background,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(VaayuSpacing.lg),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text('VAAYU',
                      textAlign: TextAlign.center,
                      style: textTheme.headlineMedium?.copyWith(
                          color: colors.primary, fontWeight: FontWeight.w800, letterSpacing: 2)),
                  const SizedBox(height: VaayuSpacing.xs),
                  Text('Parcels across the city',
                      textAlign: TextAlign.center,
                      style: textTheme.bodyMedium?.copyWith(color: colors.textSecondary)),
                  const SizedBox(height: VaayuSpacing.xl),
                  VaayuCard(
                    padding: const EdgeInsets.all(VaayuSpacing.lg),
                    child: _challenge == null ? _buildPhoneStep(context) : _buildOtpStep(context),
                  ),
                  if (_error != null) ...[
                    const SizedBox(height: VaayuSpacing.md),
                    Text(_error!,
                        key: const Key('login_error'),
                        textAlign: TextAlign.center,
                        style: textTheme.bodyMedium?.copyWith(color: colors.danger)),
                  ],
                  if (widget.showDevelopmentHint) ...[
                    const SizedBox(height: VaayuSpacing.lg),
                    Text(
                      'Development build: SMS is not connected yet. Read the code from the '
                      'OTP console on the server (/otp-console, admin sign-in).',
                      textAlign: TextAlign.center,
                      style: textTheme.bodySmall?.copyWith(color: colors.textTertiary),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildPhoneStep(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final textTheme = Theme.of(context).textTheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SegmentedButton<SignInRole>(
          segments: const [
            ButtonSegment(value: SignInRole.customer, label: Text('Customer'), icon: Icon(Icons.person_outline)),
            ButtonSegment(value: SignInRole.driver, label: Text('Driver partner'), icon: Icon(Icons.two_wheeler)),
          ],
          selected: {_role},
          onSelectionChanged: _busy
              ? null
              : (s) => setState(() {
                    _role = s.first;
                    _error = null;
                  }),
        ),
        const SizedBox(height: VaayuSpacing.lg),
        Text(_isSignUp ? 'Create your account' : 'Sign in',
            style: textTheme.titleLarge?.copyWith(color: colors.textPrimary, fontWeight: FontWeight.w700)),
        const SizedBox(height: VaayuSpacing.md),
        if (_isSignUp) ...[
          TextField(
            key: const Key('login_name'),
            controller: _nameController,
            textCapitalization: TextCapitalization.words,
            decoration: const InputDecoration(labelText: 'Full name', border: OutlineInputBorder()),
          ),
          const SizedBox(height: VaayuSpacing.md),
        ],
        TextField(
          key: const Key('login_phone'),
          controller: _phoneController,
          keyboardType: TextInputType.phone,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(10)],
          decoration: const InputDecoration(
            labelText: 'Mobile number',
            prefixText: '+91 ',
            border: OutlineInputBorder(),
          ),
          onSubmitted: (_) => _busy ? null : _sendCode(),
        ),
        const SizedBox(height: VaayuSpacing.lg),
        VaayuButton(
          key: const Key('login_send_code'),
          label: 'Send code',
          isLoading: _busy,
          onPressed: _busy ? null : _sendCode,
        ),
        const SizedBox(height: VaayuSpacing.sm),
        TextButton(
          onPressed: _busy
              ? null
              : () => setState(() {
                    _isSignUp = !_isSignUp;
                    _error = null;
                  }),
          child: Text(_isSignUp ? 'Already have an account? Sign in' : 'New to VAAYU? Create an account'),
        ),
        if (_role == SignInRole.driver && _isSignUp)
          Text(
            'After signing up you will be asked to complete your KYC before you can take trips.',
            textAlign: TextAlign.center,
            style: textTheme.bodySmall?.copyWith(color: colors.textSecondary),
          ),
      ],
    );
  }

  Widget _buildOtpStep(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final textTheme = Theme.of(context).textTheme;
    final challenge = _challenge!;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('Enter the code',
            style: textTheme.titleLarge?.copyWith(color: colors.textPrimary, fontWeight: FontWeight.w700)),
        const SizedBox(height: VaayuSpacing.xs),
        Text('Sent to ${challenge.maskedPhone}', style: textTheme.bodyMedium?.copyWith(color: colors.textSecondary)),
        const SizedBox(height: VaayuSpacing.md),
        TextField(
          key: const Key('login_otp'),
          controller: _otpController,
          keyboardType: TextInputType.number,
          autofocus: true,
          textAlign: TextAlign.center,
          style: textTheme.headlineSmall?.copyWith(letterSpacing: 8),
          inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)],
          decoration: const InputDecoration(border: OutlineInputBorder(), hintText: '••••••'),
          onSubmitted: (_) => _busy ? null : _verify(),
        ),
        const SizedBox(height: VaayuSpacing.lg),
        VaayuButton(
          key: const Key('login_verify'),
          label: 'Verify and continue',
          isLoading: _busy,
          onPressed: _busy ? null : _verify,
        ),
        const SizedBox(height: VaayuSpacing.sm),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            TextButton(onPressed: _busy ? null : _changeNumber, child: const Text('Change number')),
            TextButton(
              onPressed: (_busy || _resendIn > 0) ? null : _sendCode,
              child: Text(_resendIn > 0 ? 'Resend in ${_resendIn}s' : 'Resend code'),
            ),
          ],
        ),
      ],
    );
  }
}
