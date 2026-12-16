import 'dart:async';

import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import 'package:flutter/services.dart';

import '../../../core/theme/vaayu_theme.dart';
import '../../../core/theme/vaayu_tokens.dart';
import '../../../core/network/api_error.dart';
import '../../../domain/auth/auth_service.dart';
import '../../common/widgets/vaayu_brand.dart';
import '../../common/widgets/vaayu_button.dart';
import '../../common/widgets/vaayu_card.dart';
import '../../../core/ui/app_design.dart';
import '../../../core/i18n/app_language.dart';

/// Phone + OTP sign-in for customers and driver partners.
///
/// Step 1: enter the mobile number (and a name and email when creating an account).
/// While SMS is not set up the code is emailed; a number with no email on file is
/// asked for one once. Step 2: enter the code.
///
/// The customer app and the driver app each pass [fixedRole], which hides the
/// Customer / Driver choice.
class LoginScreen extends StatefulWidget {
  final AuthService authService;
  final void Function(SignInResult result) onSignedIn;
  /// True in development builds: shows where to read the code while SMS is not connected.
  final bool showDevelopmentHint;
  /// Signs in only this role and hides the role choice.
  final SignInRole? fixedRole;
  /// Driver app only: opens the new-driver application. Drivers join by application, not by sign-up.
  /// Returns the phone number used, if an application was sent.
  final Future<String?> Function(BuildContext context, String phone)? onApplyToDrive;

  const LoginScreen({
    super.key,
    required this.authService,
    required this.onSignedIn,
    this.showDevelopmentHint = false,
    this.fixedRole,
    this.onApplyToDrive,
  });

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _phoneController = TextEditingController();
  final _nameController = TextEditingController();
  final _otpController = TextEditingController();
  final _emailController = TextEditingController();

  late SignInRole _role = widget.fixedRole ?? SignInRole.customer;
  bool _isSignUp = false;
  /// Set when the server needs an email address for this number before it can send a code.
  bool _needsEmail = false;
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
    _emailController.dispose();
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

  bool get _showEmailField => _isSignUp || _needsEmail;

  String? get _typedEmail {
    final email = _emailController.text.trim();
    return _showEmailField && email.isNotEmpty ? email : null;
  }

  Future<void> _sendCode() async {
    if (_isSignUp && _nameController.text.trim().length < 2) {
      setState(() => _error = 'Enter your name to create an account.');
      return;
    }
    final email = _emailController.text.trim();
    if (_needsEmail && !RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(email)) {
      setState(() => _error = 'Enter a valid email address. We will send the sign-in code there.');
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
        email: _typedEmail,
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
        if (e is ApiException && emailNeededCodes.contains(e.code)) _needsEmail = true;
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
        email: _typedEmail,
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

    // New look (customer app): a navy welcome with the reversed logo and three short promises,
    // then the sign-in form on a white panel rising from the bottom.
    if (AppDesign.fresh.value && widget.fixedRole != null) {
      final isDriver = widget.fixedRole == SignInRole.driver;
      final top = MediaQuery.of(context).padding.top;
      Widget point(IconData icon, String text) => Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Row(children: [
              Container(
                width: 30, height: 30,
                decoration: BoxDecoration(color: const Color(0x1FFFFFFF), borderRadius: BorderRadius.circular(9)),
                child: Icon(icon, size: 17, color: const Color(0xFFFE8006)),
              ),
              const SizedBox(width: 10),
              Expanded(child: Text(tr(text), style: const TextStyle(color: Colors.white, fontSize: 14, fontWeight: FontWeight.w500))),
            ]),
          );
      return Scaffold(
        backgroundColor: const Color(0xFF082346),
        body: LayoutBuilder(builder: (context, box) => SingleChildScrollView(
          child: ConstrainedBox(
            constraints: BoxConstraints(minHeight: box.maxHeight),
            child: IntrinsicHeight(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Padding(
              padding: EdgeInsets.fromLTRB(24, top + 28, 24, 30),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const VaayuWordmark(height: 40, reversed: true),
                const SizedBox(height: 26),
                Text(tr(isDriver ? 'Drive with Vaayu. Earn on your terms.' : 'Send anything across the city'),
                    style: const TextStyle(color: Colors.white, fontFamily: 'Montserrat', fontVariations: [FontVariation('wght', 800.0)],  fontSize: 28, height: 1.15, fontWeight: FontWeight.w800)),
                const SizedBox(height: 8),
                if (isDriver) ...[
                  point(Icons.verified_user_outlined, 'Safe and verified'),
                  point(Icons.account_balance_wallet_outlined, 'Clear earnings, no surprises'),
                  point(Icons.schedule, 'Work when you want'),
                ] else ...[
                  point(Icons.two_wheeler, 'From a bike to a 17 ft truck'),
                  point(Icons.verified_user_outlined, 'Two codes keep every delivery safe'),
                  point(Icons.near_me_outlined, 'Track the driver live'),
                ],
              ]),
            ),
            Expanded(child: Container(
              padding: EdgeInsets.fromLTRB(24, 28, 24, 24 + MediaQuery.of(context).padding.bottom),
              decoration: const BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.vertical(top: Radius.circular(30)),
              ),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                _challenge == null ? _buildPhoneStep(context) : _buildOtpStep(context),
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
                    'Development build: if email is not set up on the server either, read the '
                    'code from the OTP console (/otp-console, admin sign-in).',
                    textAlign: TextAlign.center,
                    style: textTheme.bodySmall?.copyWith(color: colors.textTertiary),
                  ),
                ],
                const SizedBox(height: VaayuSpacing.lg),
                const MadeInBharath(),
              ]),
            )),
          ])),
          ),
        )),
      );
    }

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
                  const Center(child: VaayuWordmark(height: 56)),
                  const SizedBox(height: VaayuSpacing.md),
                  if (_role == SignInRole.driver && widget.fixedRole != null) ...[
                    const SizedBox(height: VaayuSpacing.xs),
                    Text('Partner',
                        textAlign: TextAlign.center,
                        style: textTheme.titleMedium?.copyWith(color: colors.secondary)),
                  ],
                  const SizedBox(height: VaayuSpacing.xs),
                  Text(_role == SignInRole.driver && widget.fixedRole != null ? 'Deliver parcels and earn' : 'Parcels across the city',
                      textAlign: TextAlign.center,
                      style: textTheme.bodyMedium?.copyWith(color: colors.textSecondary)),
                  const SizedBox(height: VaayuSpacing.xl),
                  VaayuCard(
                    padding: const EdgeInsets.all(VaayuSpacing.lg),
                    child: _challenge == null ? _buildPhoneStep(context) : _buildOtpStep(context),
                  ),
                  const SizedBox(height: VaayuSpacing.lg),
                  const MadeInBharath(),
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
                      'Development build: if email is not set up on the server either, read the '
                      'code from the OTP console (/otp-console, admin sign-in).',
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
        if (widget.fixedRole == null) ...[
        SegmentedButton<SignInRole>(
          segments: const [
            ButtonSegment(value: SignInRole.customer, label: FittedBox(fit: BoxFit.scaleDown, child: Text('Customer', maxLines: 1, softWrap: false)), icon: Icon(Icons.person_outline)),
            ButtonSegment(value: SignInRole.driver, label: FittedBox(fit: BoxFit.scaleDown, child: Text('Driver partner', maxLines: 1, softWrap: false)), icon: Icon(Icons.two_wheeler)),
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
        ],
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
          keyboardType: _isSignUp ? TextInputType.phone : TextInputType.emailAddress,
          autocorrect: false,
          inputFormatters: _isSignUp ? [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(10)] : [LengthLimitingTextInputFormatter(80)],
          decoration: InputDecoration(
            labelText: _isSignUp ? 'Mobile number' : 'Mobile number or email',
            prefixText: _isSignUp ? '+91 ' : null,
            border: const OutlineInputBorder(),
          ),
          onSubmitted: (_) => _busy ? null : _sendCode(),
        ),
        if (_showEmailField) ...[
          const SizedBox(height: VaayuSpacing.md),
          TextField(
            key: const Key('login_email'),
            controller: _emailController,
            keyboardType: TextInputType.emailAddress,
            autocorrect: false,
            decoration: InputDecoration(
              labelText: 'Email address',
              helperText: _needsEmail
                  ? 'We send your sign-in code here. You only need to enter it once.'
                  : 'Your sign-in codes are sent here.',
              border: const OutlineInputBorder(),
            ),
            onSubmitted: (_) => _busy ? null : _sendCode(),
          ),
        ],
        const SizedBox(height: VaayuSpacing.lg),
        VaayuButton(
          key: const Key('login_send_code'),
          label: 'Send code',
          isLoading: _busy,
          onPressed: _busy ? null : _sendCode,
        ),
        const SizedBox(height: VaayuSpacing.sm),
        if (_role == SignInRole.driver && widget.onApplyToDrive != null)
          TextButton(
            key: const Key('login_apply_to_drive'),
            onPressed: _busy
                ? null
                : () async {
                    final phone = await widget.onApplyToDrive!(context, _phoneController.text);
                    if (phone != null && mounted) {
                      setState(() {
                        _phoneController.text = phone;
                        _error = null;
                      });
                    }
                  },
            child: const Text('New driver? Apply to drive with Vaayu'),
          )
        else
          TextButton(
            onPressed: _busy
                ? null
                : () => setState(() {
                      _isSignUp = !_isSignUp;
                      if (_phoneController.text.contains('@')) _phoneController.clear();
                      _error = null;
                    }),
            child: Text(_isSignUp ? 'Already have an account? Sign in' : 'New to Vaayu? Create an account'),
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
        Text('Sent to ${challenge.sentTo}', key: const Key('login_sent_to'), style: textTheme.bodyMedium?.copyWith(color: colors.textSecondary)),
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
        // Wraps onto two lines on narrow screens instead of running off the edge.
        Wrap(
          alignment: WrapAlignment.spaceBetween,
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
