import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_authentication/shared_authentication.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_models/shared_models.dart';
import '../../app/providers.dart';
import '../../core/l10n/driver_strings.dart';
import '../../routing/driver_routes.dart';

class AuthAccessDriverScreen extends ConsumerStatefulWidget {
  const AuthAccessDriverScreen({super.key});

  @override
  ConsumerState<AuthAccessDriverScreen> createState() => _AuthAccessDriverScreenState();
}

class _AuthAccessDriverScreenState extends ConsumerState<AuthAccessDriverScreen> {
  final _phoneController = TextEditingController();
  final _otpController = TextEditingController();
  final _passwordController = TextEditingController();
  /// The operator gives the driver a temporary password; the code by message is the other way in.
  final bool _usePassword = true;
  bool _showPassword = false;
  bool _otpSent = false;
  bool _isLoading = false;
  String? _errorMessage;

  @override
  void dispose() {
    _phoneController.dispose();
    _otpController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  /// The driver's words in the chosen language.
  AbraLocalizations get _l10n => AbraLocalizations.of(context);

  String _cleanPhone() {
    final raw = _phoneController.text.trim().replaceAll(RegExp(r'[\s()-]+'), '');
    if (raw.startsWith('+')) return raw;
    final digits = raw.replaceAll(RegExp(r'\D'), '');
    return '+91$digits';
  }

  Future<void> _sendOtp() async {
    final digits = _phoneController.text.trim().replaceAll(RegExp(r'\D'), '');
    if (digits.length < 10) {
      setState(() {
        _errorMessage = _l10n.text(DriverStrings.phoneInvalid);
      });
      return;
    }

    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });

    final phone = _cleanPhone();
    final client = ref.read(driverApiClientProvider);

    try {
      await client.post(
        'auth/otp/send',
        body: <String, Object?>{
          'phone': phone,
          'purpose': 'SIGN_IN',
        },
        authenticated: false,
      );

      if (!mounted) return;
      setState(() {
        _isLoading = false;
        _otpSent = true;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(_l10n.text(DriverStrings.otpSentTo, <String, Object?>{'phone': phone})),
          backgroundColor: const Color(0xFF10B981),
        ),
      );
    } on AppException catch (e) {
      if (!mounted) return;
      final msg = e.failure is ApiFailure
          ? (e.failure as ApiFailure).message
          : _l10n.text(DriverStrings.otpSendFailed);
      setState(() {
        _isLoading = false;
        _errorMessage = msg;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _isLoading = false;
        _errorMessage = _l10n.text(DriverStrings.otpSendFailed);
      });
    }
  }

  Future<void> _verifyOtp() async {
    final otp = _otpController.text.trim();
    if (otp.length < 4) {
      setState(() {
        _errorMessage = _l10n.text(DriverStrings.codeRequired);
      });
      return;
    }
    await _signIn(
      (session) => session.signInWithOtp(phone: _cleanPhone(), code: otp),
      failedText: _l10n.text(DriverStrings.codeFailed),
    );
  }

  Future<void> _signInWithPassword() async {
    final digits = _phoneController.text.trim().replaceAll(RegExp(r'\D'), '');
    final password = _passwordController.text;
    if (digits.length < 10) {
      setState(() => _errorMessage = _l10n.text(DriverStrings.phoneInvalid));
      return;
    }
    if (password.isEmpty) {
      setState(() => _errorMessage = _l10n.text(DriverStrings.passwordRequired));
      return;
    }
    await _signIn(
      (session) => session.signInWithPassword(identifier: _cleanPhone(), password: password),
      failedText: _l10n.text(DriverStrings.signInFailed),
      password: password,
    );
  }

  /// Signs in through the app's session (kept in the keystore on a phone,
  /// in the app's own HttpOnly cookie in a browser), checks that this is a
  /// driver account and, after a temporary password, asks for the driver's
  /// own. Only then does the app open.
  Future<void> _signIn(
    Future<SignInResult> Function(AuthSessionManager session) signIn, {
    required String failedText,
    String? password,
  }) async {
    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });
    final auth = ref.read(driverAuthStateProvider.notifier);
    final session = ref.read(driverSessionProvider);
    auth.holdOnSignIn = true;
    auth.justSignedIn = true;
    try {
      final result = await signIn(session);
      if (result is! AuthenticatedSession) {
        // Two-step verification is not offered to driver accounts
        await session.signOut();
        if (!mounted) return;
        setState(() {
          _isLoading = false;
          _errorMessage = failedText;
        });
        return;
      }
      if (result.user.userType != UserType.driver) {
        await session.signOut();
        if (!mounted) return;
        setState(() {
          _isLoading = false;
          _errorMessage = _l10n.text(DriverStrings.driversOnly);
        });
        return;
      }

      // A password the operator gave: the driver chooses their own before going on
      if (password != null) {
        final me = await ref.read(driverApiClientProvider).get('me');
        final meData = me.data is Map ? me.data as Map : <String, Object?>{};
        final user = meData['user'] is Map ? meData['user'] as Map : <String, Object?>{};
        if (user['mustChangePassword'] == true) {
          if (!mounted) return;
          final changed = await _askNewPassword(currentPassword: password);
          if (!changed) {
            await session.signOut();
            if (!mounted) return;
            setState(() {
              _isLoading = false;
              _errorMessage = _l10n.text(DriverStrings.chooseOwnPasswordFirst);
            });
            return;
          }
        }
      }

      if (!mounted) return;
      setState(() => _isLoading = false);
      auth.holdOnSignIn = false;
      final from = GoRouterState.of(context).uri.queryParameters['from'];
      context.go(from != null && from.startsWith('/') ? from : DriverRoutes.home);
    } on AppException catch (e) {
      if (session.state is AuthSignedIn) await session.signOut();
      if (!mounted) return;
      final failure = e.failure;
      setState(() {
        _isLoading = false;
        _errorMessage = failure is ApiFailure && failure.message.isNotEmpty
            ? failure.message
            : failedText;
      });
    } catch (_) {
      if (session.state is AuthSignedIn) await session.signOut();
      if (!mounted) return;
      setState(() {
        _isLoading = false;
        _errorMessage = failedText;
      });
    } finally {
      auth.holdOnSignIn = false;
      if (ref.read(driverAuthStateProvider) is! AuthSignedIn) auth.justSignedIn = false;
    }
  }

  /// Asks for a new password until it is saved. Returns false when the driver gives up.
  Future<bool> _askNewPassword({required String currentPassword}) async {
    final first = TextEditingController();
    final second = TextEditingController();
    String? problem;
    bool busy = false;
    final client = ref.read(driverApiClientProvider);
    final l10n = _l10n;
    final saved = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialog) => AlertDialog(
          title: Text(l10n.text(DriverStrings.choosePasswordTitle)),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                l10n.text(DriverStrings.choosePasswordBody),
                style: const TextStyle(fontSize: 13),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: first,
                obscureText: true,
                decoration: InputDecoration(labelText: l10n.text(DriverStrings.newPassword)),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: second,
                obscureText: true,
                decoration: InputDecoration(labelText: l10n.text(DriverStrings.typeItAgain)),
              ),
              if (problem != null) ...[
                const SizedBox(height: 8),
                Text(problem!, style: const TextStyle(color: Color(0xFFDC2626), fontSize: 12)),
              ],
            ],
          ),
          actions: [
            TextButton(
              onPressed: busy ? null : () => Navigator.pop(ctx, false),
              child: Text(l10n.text(AbraStrings.commonCancel)),
            ),
            FilledButton(
              onPressed: busy
                  ? null
                  : () async {
                      if (first.text.length < 10) {
                        setDialog(() => problem = l10n.text(DriverStrings.passwordTooShort));
                        return;
                      }
                      if (first.text != second.text) {
                        setDialog(() => problem = l10n.text(DriverStrings.passwordsDiffer));
                        return;
                      }
                      setDialog(() {
                        busy = true;
                        problem = null;
                      });
                      try {
                        await client.post(
                          'me/password',
                          body: <String, Object?>{
                            'currentPassword': currentPassword,
                            'newPassword': first.text,
                          },
                        );
                        if (ctx.mounted) Navigator.pop(ctx, true);
                      } on AppException catch (e) {
                        final failure = e.failure;
                        setDialog(() {
                          busy = false;
                          problem = failure is ApiFailure && failure.message.isNotEmpty
                              ? failure.message
                              : l10n.text(DriverStrings.passwordSaveFailed);
                        });
                      } catch (_) {
                        setDialog(() {
                          busy = false;
                          problem = l10n.text(DriverStrings.passwordSaveFailed);
                        });
                      }
                    },
              child: Text(l10n.text(DriverStrings.savePassword)),
            ),
          ],
        ),
      ),
    );
    first.dispose();
    second.dispose();
    return saved ?? false;
  }

  @override
  Widget build(BuildContext context) {
    final l10n = _l10n;
    return Scaffold(
      body: Container(
        width: double.infinity,
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [AbraColors.navy, AbraColors.blue],
          ),
        ),
        child: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 480),
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 32),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Align(
                      alignment: AlignmentDirectional.centerEnd,
                      child: _SignInLanguageButton(),
                    ),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        const Icon(Icons.directions_bus_rounded, color: Colors.white, size: 36),
                        const SizedBox(width: 12),
                        Flexible(
                          child: Text(
                            l10n.text(DriverStrings.brandDriver),
                            style: const TextStyle(
                              fontSize: 26,
                              fontWeight: FontWeight.w800,
                              color: Colors.white,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text(
                      l10n.text(DriverStrings.signInIntro),
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        fontSize: 14,
                        color: Color(0xFFDDF3FC),
                      ),
                    ),
                    const SizedBox(height: 24),

                    // Phone & OTP Card
                    Card(
                      elevation: 4,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(18),
                      ),
                      color: Colors.white,
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text(
                              l10n.text(DriverStrings.loginTitle),
                              style: const TextStyle(
                                fontSize: 18,
                                fontWeight: FontWeight.w700,
                                color: AbraColors.navy,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              _usePassword
                                  ? l10n.text(DriverStrings.loginWithPassword)
                                  : l10n.text(DriverStrings.loginWithCode),
                              style: TextStyle(fontSize: 13, color: Color(0xFF64748B)),
                            ),
                            const SizedBox(height: 18),

                            // Phone Field
                            TextField(
                              controller: _phoneController,
                              keyboardType: TextInputType.phone,
                              enabled: !_otpSent && !_isLoading,
                              decoration: InputDecoration(
                                labelText: l10n.text(DriverStrings.mobileNumber),
                                prefixText: '+91 ',
                                prefixIcon: const Icon(Icons.phone_android_rounded, color: Color(0xFF1677C8)),
                                border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                                enabledBorder: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(12),
                                  borderSide: const BorderSide(color: Color(0xFFCBD5E1)),
                                ),
                                focusedBorder: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(12),
                                  borderSide: const BorderSide(color: Color(0xFF1677C8), width: 2),
                                ),
                                contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                              ),
                            ),

                            if (_usePassword) ...[
                              const SizedBox(height: 16),
                              TextField(
                                controller: _passwordController,
                                obscureText: !_showPassword,
                                enabled: !_isLoading,
                                onSubmitted: (_) => _isLoading ? null : _signInWithPassword(),
                                decoration: InputDecoration(
                                  labelText: l10n.text(DriverStrings.passwordLabel),
                                  prefixIcon: const Icon(Icons.lock_outline, color: Color(0xFF1677C8)),
                                  suffixIcon: IconButton(
                                    tooltip: _showPassword
                                        ? l10n.text(DriverStrings.hidePassword)
                                        : l10n.text(DriverStrings.showPassword),
                                    icon: Icon(_showPassword ? Icons.visibility_off : Icons.visibility),
                                    onPressed: () => setState(() => _showPassword = !_showPassword),
                                  ),
                                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                                  contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                                ),
                              ),
                            ],

                            if (!_usePassword && _otpSent) ...[
                              const SizedBox(height: 16),
                              TextField(
                                controller: _otpController,
                                keyboardType: TextInputType.number,
                                enabled: !_isLoading,
                                decoration: InputDecoration(
                                  labelText: l10n.text(DriverStrings.otpCodeLabel),
                                  hintText: l10n.text(DriverStrings.otpCodeHint),
                                  prefixIcon: const Icon(Icons.lock_clock_outlined, color: Color(0xFF1677C8)),
                                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                                  enabledBorder: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(12),
                                    borderSide: const BorderSide(color: Color(0xFFCBD5E1)),
                                  ),
                                  focusedBorder: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(12),
                                    borderSide: const BorderSide(color: Color(0xFF1677C8), width: 2),
                                  ),
                                  contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                                ),
                              ),
                            ],

                            if (_errorMessage != null) ...[
                              const SizedBox(height: 12),
                              Text(
                                _errorMessage!,
                                style: const TextStyle(color: Color(0xFFDC2626), fontSize: 13),
                              ),
                            ],

                            const SizedBox(height: 20),

                            ElevatedButton(
                              style: ElevatedButton.styleFrom(
                                backgroundColor: const Color(0xFF1677C8),
                                foregroundColor: Colors.white,
                                padding: const EdgeInsets.symmetric(vertical: 14),
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                              ),
                              onPressed: _isLoading
                                  ? null
                                  : (_usePassword ? _signInWithPassword : (_otpSent ? _verifyOtp : _sendOtp)),
                              child: _isLoading
                                  ? const SizedBox(
                                      height: 20,
                                      width: 20,
                                      child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                                    )
                                  : Text(
                                      _usePassword
                                          ? l10n.text(AbraStrings.commonSignIn)
                                          : (_otpSent
                                                ? l10n.text(DriverStrings.verifyStartShift)
                                                : l10n.text(DriverStrings.sendCode)),
                                      style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
                                    ),
                            ),

                            if (!_usePassword && _otpSent) ...[
                              const SizedBox(height: 12),
                              TextButton(
                                onPressed: _isLoading
                                    ? null
                                    : () {
                                        setState(() {
                                          _otpSent = false;
                                          _otpController.clear();
                                          _errorMessage = null;
                                        });
                                      },
                                child: Text(
                                  l10n.text(DriverStrings.changeNumber),
                                  style: const TextStyle(color: Color(0xFF1677C8), fontWeight: FontWeight.w600),
                                ),
                              ),
                            ],
                            // The "Sign in with a verification code instead" link is switched off for now:
                            // drivers sign in with the password from their operator. To bring it back,
                            // remove the // from the lines below.
                            // const SizedBox(height: 8),
                            // TextButton(
                            //   onPressed: _isLoading
                            //       ? null
                            //       : () => setState(() {
                            //             _usePassword = !_usePassword;
                            //             _otpSent = false;
                            //             _errorMessage = null;
                            //           }),
                            //   child: Text(
                            //     _usePassword ? 'Sign in with a verification code instead' : 'Sign in with my password',
                            //     style: const TextStyle(color: Color(0xFF1677C8), fontWeight: FontWeight.w600),
                            //   ),
                            // ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The language, chosen before signing in. The same choice as on the Profile
/// tab, and the same 8 languages, each in its own script.
class _SignInLanguageButton extends ConsumerWidget {
  const _SignInLanguageButton();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AbraLocalizations.of(context);
    final current = ref.watch(driverLanguageProvider);
    final languages = ref.watch(driverLocaleConfigProvider).languages;
    final name = languages
        .where((language) => language.tag == current)
        .map((language) => language.nativeName)
        .firstOrNull;
    return PopupMenuButton<String>(
      key: const Key('driver-sign-in-language'),
      tooltip: l10n.text(DriverStrings.language),
      onSelected: ref.read(driverLanguageProvider.notifier).set,
      // Wide enough for the longest language name on one line.
      constraints: const BoxConstraints(minWidth: 200),
      itemBuilder: (context) => [
        for (final language in languages)
          CheckedPopupMenuItem<String>(
            key: ValueKey<String>('driver-sign-in-language-${language.tag}'),
            value: language.tag,
            checked: language.tag == current,
            child: Text(language.nativeName),
          ),
      ],
      child: Padding(
        padding: const EdgeInsets.all(8),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.language, color: Colors.white),
            const SizedBox(width: 6),
            Text(name ?? 'English', style: const TextStyle(color: Colors.white)),
          ],
        ),
      ),
    );
  }
}
