import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_notifications/shared_notifications.dart';
import 'package:shared_authentication/shared_authentication.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';
import 'package:shared_validation/shared_validation.dart';

import '../../../app/providers.dart';
import '../../../l10n/customer_strings.dart';
import '../../../routing/app_routes.dart';
import '../email_sign_in.dart';
import '../field_error.dart';
import '../otp_code_boxes.dart';
import '../otp_sign_in_controller.dart';
import '../seconds_ticker.dart';
import '../sign_in_problem.dart';

/// The server's answer when the Google or Apple account belongs to a staff or
/// operator sign-in, in the customer's language; other messages stay as sent.
String _socialError(AbraLocalizations l10n, String message) =>
    message == 'Use the sign-in page for your existing account.'
    ? l10n.text(CustomerStrings.socialSignInOtherAccount)
    : message;

/// The two steps of sign-in.
enum SignInStepView { phone, code }

/// Sign-in with a mobile number and a one-time code, as one flow with two
/// steps. Used inside the sign-in sheet (the gate) and on the `/login` page
/// (links). The steps are not routes: Back on the code step returns to the
/// number, Back on the number step leaves the flow.
///
/// [builder] lays the current step out (a sheet scaffold or a page);
/// [onBackToPhone] is handed to it for its back button.
class SignInFlow extends ConsumerStatefulWidget {
  const SignInFlow({required this.builder, super.key});

  final Widget Function(
    BuildContext context,
    SignInStepView step,
    Widget content,
    VoidCallback onBackToPhone,
  )
  builder;

  @override
  ConsumerState<SignInFlow> createState() => _SignInFlowState();
}

class _SignInFlowState extends ConsumerState<SignInFlow> {
  SignInStepView _step = SignInStepView.phone;

  void _toPhone() {
    ref.read(otpSignInControllerProvider.notifier).changeNumber();
    setState(() => _step = SignInStepView.phone);
  }

  @override
  Widget build(BuildContext context) {
    final content = switch (_step) {
      SignInStepView.phone => PhoneStep(
        key: const ValueKey<String>('sign-in-phone'),
        onCodeSent: () => setState(() => _step = SignInStepView.code),
      ),
      SignInStepView.code => CodeStep(
        key: const ValueKey<String>('sign-in-code'),
        onChangeNumber: _toPhone,
      ),
    };
    return PopScope(
      // Back on the code step goes to the number step, not out of sign-in.
      canPop: _step == SignInStepView.phone,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _toPhone();
      },
      child: widget.builder(
        context,
        _step,
        AnimatedSwitcher(
          duration: AbraMotion.isReduced(context)
              ? Duration.zero
              : AbraDurations.normal,
          child: content,
        ),
        _toPhone,
      ),
    );
  }
}

/// First step: the mobile number. The backend sends a one-time code
/// (WhatsApp first, SMS as fallback). An account is created on first
/// sign-in, so there is no separate sign-up.
class PhoneStep extends ConsumerStatefulWidget {
  const PhoneStep({required this.onCodeSent, super.key});

  final VoidCallback onCodeSent;

  @override
  ConsumerState<PhoneStep> createState() => _PhoneStepState();
}

class _PhoneStepState extends ConsumerState<PhoneStep>
    with SecondsTicker<PhoneStep> {
  late final TextEditingController _phone;
  // Agreeing is the person's own act: the box starts empty
  bool _socialTerms = false;
  static const SignInCountry _country = SignInCountry.india;

  @override
  void initState() {
    super.initState();
    // Coming back from the code step keeps the number that was used.
    final phone = ref.read(otpSignInControllerProvider).phone;
    _phone = TextEditingController(
      text: phone != null && phone.startsWith(_country.dialCode)
          ? phone.substring(_country.dialCode.length)
          : '',
    );
  }

  @override
  void dispose() {
    _phone.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final outcome = await ref
        .read(otpSignInControllerProvider.notifier)
        .requestCode(_phone.text, country: _country);
    if (!mounted || outcome != SendCodeOutcome.codeSent) return;
    widget.onCodeSent();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final textTheme = Theme.of(context).textTheme;
    final signIn = ref.watch(otpSignInControllerProvider);
    final sessionEnded =
        ref.watch(authStateProvider) ==
        const AuthSignedOut(SignedOutReason.sessionExpired);
    final waitSeconds = OtpSignInState.secondsUntil(
      signIn.blockedUntil,
      ref.read(signInClockProvider)(),
    );
    final problem = signIn.problem;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          title: const _AgreeLabel(),
          value: _socialTerms,
          onChanged: signIn.isBusy
              ? null
              : (value) => setState(() => _socialTerms = value ?? false),
          controlAffinity: ListTileControlAffinity.leading,
        ),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: 48,
              height: 48,
              child: GoogleSignInButton(
                firebaseOptions: AbraFirebaseConfig.options,
                iconOnly: true,
                showTerms: false,
                termsAccepted: _socialTerms,
                enabled: !signIn.isBusy,
                provider: SocialSignInProvider.google,
                errorTitle: l10n.text(CustomerStrings.socialSignInFailedTitle),
                okLabel: l10n.text(AbraStrings.commonOk),
                translateError: (message) => _socialError(l10n, message),
                exchange: (token, password) async {
                  final manager = ref.read(sessionManagerProvider);
                  await manager.signInWithGoogle(
                    token,
                    audience: 'CUSTOMER',
                    linkPassword: password,
                  );
                },
              ),
            ),
            const SizedBox(width: 16),
            SizedBox(
              width: 48,
              height: 48,
              child: GoogleSignInButton(
                firebaseOptions: AbraFirebaseConfig.options,
                iconOnly: true,
                showTerms: false,
                termsAccepted: _socialTerms,
                enabled: !signIn.isBusy,
                provider: SocialSignInProvider.apple,
                errorTitle: l10n.text(CustomerStrings.socialSignInFailedTitle),
                okLabel: l10n.text(AbraStrings.commonOk),
                translateError: (message) => _socialError(l10n, message),
                exchange: (token, password) async {
                  final manager = ref.read(sessionManagerProvider);
                  await manager.signInWithApple(
                    token,
                    audience: 'CUSTOMER',
                    linkPassword: password,
                  );
                },
              ),
            ),
          ],
        ),
        const SizedBox(height: AbraSpacing.lg),
        if (sessionEnded) ...<Widget>[
          SignInNotice(l10n.text(CustomerStrings.authSessionEndedNotice)),
          const SizedBox(height: AbraSpacing.lg),
        ],
        Semantics(
          header: true,
          child: Text(
            l10n.text(CustomerStrings.authLoginHeading),
            style: textTheme.titleLarge,
          ),
        ),
        const SizedBox(height: AbraSpacing.xs),
        Text(
          l10n.text(CustomerStrings.authLoginSubtitle),
          style: textTheme.bodyMedium?.copyWith(
            color: AbraColors.textSecondary,
          ),
        ),
        const SizedBox(height: AbraSpacing.xl),
        TextField(
          controller: _phone,
          enabled: !signIn.isSending,
          keyboardType: TextInputType.phone,
          textInputAction: TextInputAction.done,
          autofillHints: const <String>[AutofillHints.telephoneNumberNational],
          inputFormatters: <TextInputFormatter>[
            FilteringTextInputFormatter.allow(RegExp(r'[0-9+ ()-]')),
            LengthLimitingTextInputFormatter(20),
          ],
          decoration: InputDecoration(
            labelText: l10n.text(CustomerStrings.authPhoneLabel),
            prefixText: '${_country.dialCode} ',
            prefixIcon: Icon(
              Icons.phone_outlined,
              semanticLabel: l10n.text(
                CustomerStrings.authPhoneCountryCode,
                <String, Object?>{'dialCode': _country.dialCode},
              ),
            ),
            error: problem == null
                ? null
                : FieldError(signInProblemMessage(l10n, problem)),
          ),
          onChanged: (_) =>
              ref.read(otpSignInControllerProvider.notifier).clearProblem(),
          onSubmitted: (_) => waitSeconds > 0 ? null : _submit(),
        ),
        if (waitSeconds > 0) ...<Widget>[
          const SizedBox(height: AbraSpacing.sm),
          Text(
            l10n.text(AbraStrings.commonRetryInSeconds, <String, Object?>{
              'count': waitSeconds,
            }),
            style: textTheme.bodySmall?.copyWith(
              color: AbraColors.textSecondary,
            ),
          ),
        ],
        const SizedBox(height: AbraSpacing.xl),
        AbraButton(
          label: l10n.text(CustomerStrings.authGetOtp),
          variant: AbraButtonVariant.callToAction,
          expand: true,
          isLoading: signIn.isSending,
          // Disabled while the server asked to wait; it enforces the limit
          // itself as well.
          onPressed: waitSeconds > 0 ? null : _submit,
        ),
        const SizedBox(height: AbraSpacing.sm),
        const EmailSignIn(),
        const SizedBox(height: AbraSpacing.lg),
        const _TermsLinks(),
      ],
    );
  }
}

/// Second step: the one-time code. The code is typed here and sent to the
/// backend; it is never stored, logged or kept after sending.
class CodeStep extends ConsumerStatefulWidget {
  const CodeStep({required this.onChangeNumber, super.key});

  final VoidCallback onChangeNumber;

  @override
  ConsumerState<CodeStep> createState() => _CodeStepState();
}

class _CodeStepState extends ConsumerState<CodeStep>
    with SecondsTicker<CodeStep> {
  final GlobalKey<OtpCodeBoxesState> _otpBoxesKey =
      GlobalKey<OtpCodeBoxesState>();
  String _codeValue = '';

  OtpSignInController get _controller =>
      ref.read(otpSignInControllerProvider.notifier);

  Future<void> _verify([String? overrideCode]) async {
    final code = overrideCode ?? _codeValue;
    if (code.isEmpty) return;
    final signedIn = await _controller.verify(code);
    if (!mounted || signedIn) return;
    _codeValue = '';
    _otpBoxesKey.currentState?.clear();
  }

  Future<void> _resend() async {
    _codeValue = '';
    _otpBoxesKey.currentState?.clear();
    await _controller.resend();
  }

  String _formatCountdown(int seconds) {
    final mins = (seconds ~/ 60).toString().padLeft(2, '0');
    final secs = (seconds % 60).toString().padLeft(2, '0');
    return '$mins:$secs';
  }

  String _sentMessage(AbraLocalizations l10n, OtpDispatch dispatch, String to) {
    final key = switch (dispatch.channel) {
      OtpDeliveryChannel.whatsApp => CustomerStrings.authOtpSentWhatsApp,
      OtpDeliveryChannel.sms => CustomerStrings.authOtpSentSms,
      OtpDeliveryChannel.unknown => CustomerStrings.authOtpSent,
    };
    return l10n.text(key, <String, Object?>{
      'length': dispatch.codeLength,
      'phone': PhoneNumbers.mask(to),
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final textTheme = Theme.of(context).textTheme;
    final signIn = ref.watch(otpSignInControllerProvider);
    final phone = signIn.phone;
    final dispatch = signIn.dispatch;
    if (phone == null || dispatch == null) {
      // Signed in a moment ago (the state was reset): the flow is closing.
      return const AbraLoadingView();
    }

    final now = ref.read(signInClockProvider)();
    final resendSeconds = OtpSignInState.secondsUntil(
      signIn.resendAvailableAt,
      now,
    );
    final isExpired = OtpSignInState.secondsUntil(signIn.expiresAt, now) == 0;
    final problem =
        signIn.problem ?? (isExpired ? SignInProblem.codeExpired : null);
    final isComplete = _codeValue.length == dispatch.codeLength;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Semantics(
          header: true,
          child: Text(
            l10n.text(CustomerStrings.authOtpHeading),
            style: textTheme.titleLarge,
          ),
        ),
        const SizedBox(height: AbraSpacing.xs),
        Text(
          _sentMessage(l10n, dispatch, phone),
          style: textTheme.bodyMedium?.copyWith(
            color: AbraColors.textSecondary,
          ),
        ),
        const SizedBox(height: AbraSpacing.xl),
        OtpCodeBoxes(
          key: _otpBoxesKey,
          length: dispatch.codeLength,
          enabled: !signIn.isVerifying,
          hasError: problem != null,
          onChanged: (value) {
            _controller.clearProblem();
            setState(() => _codeValue = value);
          },
          onCompleted: (value) {
            if (!isExpired) _verify(value);
          },
        ),
        if (problem != null) ...<Widget>[
          const SizedBox(height: AbraSpacing.sm),
          FieldError(signInProblemMessage(l10n, problem)),
        ],
        if (signIn.resentNotice) ...<Widget>[
          const SizedBox(height: AbraSpacing.sm),
          Semantics(
            liveRegion: true,
            child: Text(
              l10n.text(CustomerStrings.authOtpResent),
              style: textTheme.bodySmall?.copyWith(color: AbraColors.tealDark),
            ),
          ),
        ],
        const SizedBox(height: AbraSpacing.xl),
        AbraButton(
          label: l10n.text(CustomerStrings.authOtpVerify),
          variant: AbraButtonVariant.callToAction,
          expand: true,
          isLoading: signIn.isVerifying,
          onPressed: isComplete && !isExpired ? _verify : null,
        ),
        const SizedBox(height: AbraSpacing.lg),
        if (resendSeconds > 0)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: AbraSpacing.md),
            child: Text(
              l10n.text(
                CustomerStrings.authOtpResendCountdown,
                <String, Object?>{'time': _formatCountdown(resendSeconds)},
              ),
              textAlign: TextAlign.center,
              style: textTheme.bodyMedium?.copyWith(
                color: AbraColors.textSecondary,
              ),
            ),
          )
        else
          AbraButton(
            label: l10n.text(CustomerStrings.authOtpResend),
            variant: AbraButtonVariant.secondary,
            expand: true,
            isLoading: signIn.isSending,
            onPressed: signIn.isVerifying ? null : _resend,
          ),
        const SizedBox(height: AbraSpacing.sm),
        AbraButton(
          label: l10n.text(CustomerStrings.authOtpChangeNumber),
          variant: AbraButtonVariant.text,
          expand: true,
          onPressed: signIn.isBusy ? null : widget.onChangeNumber,
        ),
        const SizedBox(height: AbraSpacing.lg),
        const _TermsLinks(),
      ],
    );
  }
}

/// "By continuing you agree to …" with links to the terms and the privacy
/// policy. The pages open above the sign-in sheet; Back returns to it.
class _TermsLinks extends StatelessWidget {
  const _TermsLinks();

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final textTheme = Theme.of(context).textTheme;
    return Column(
      children: <Widget>[
        Text(
          l10n.text(CustomerStrings.authTermsNote),
          textAlign: TextAlign.center,
          style: textTheme.bodySmall?.copyWith(color: AbraColors.textSecondary),
        ),
        Wrap(
          alignment: WrapAlignment.center,
          children: <Widget>[
            TextButton(
              onPressed: () => context.push(AppRoutes.terms),
              child: Text(l10n.text(CustomerStrings.infoTermsTitle)),
            ),
            TextButton(
              onPressed: () => context.push(AppRoutes.privacy),
              child: Text(l10n.text(CustomerStrings.infoPrivacyTitle)),
            ),
          ],
        ),
      ],
    );
  }
}

/// An information line above the sign-in form (for example "Your session
/// has ended").
class SignInNotice extends StatelessWidget {
  const SignInNotice(this.message, {super.key});

  final String message;

  @override
  Widget build(BuildContext context) {
    final tone = AbraStatusColors.from(context).info;
    return Semantics(
      liveRegion: true,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: tone.container,
          borderRadius: AbraRadius.medium,
        ),
        child: Padding(
          padding: const EdgeInsets.all(AbraSpacing.md),
          child: Row(
            children: <Widget>[
              ExcludeSemantics(
                child: Icon(Icons.info_outline, color: tone.foreground),
              ),
              const SizedBox(width: AbraSpacing.sm),
              Expanded(
                child: Text(
                  message,
                  style: Theme.of(
                    context,
                  ).textTheme.bodyMedium?.copyWith(color: tone.foreground),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// "I agree to the Terms & Conditions and Privacy Policy", where each name opens that page above the
/// sign-in sheet (Back returns to it), so a customer can read before agreeing.
class _AgreeLabel extends StatefulWidget {
  const _AgreeLabel();

  @override
  State<_AgreeLabel> createState() => _AgreeLabelState();
}

class _AgreeLabelState extends State<_AgreeLabel> {
  late final TapGestureRecognizer _terms = TapGestureRecognizer()
    ..onTap = () => context.push(AppRoutes.terms);
  late final TapGestureRecognizer _privacy = TapGestureRecognizer()
    ..onTap = () => context.push(AppRoutes.privacy);

  @override
  void dispose() {
    _terms.dispose();
    _privacy.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final base = Theme.of(context).textTheme.bodyMedium;
    final link = base?.copyWith(
      color: AbraColors.blue,
      decoration: TextDecoration.underline,
      fontWeight: FontWeight.w600,
    );
    return Text.rich(
      TextSpan(
        style: base,
        children: <InlineSpan>[
          TextSpan(text: l10n.text(CustomerStrings.authAgreeBefore)),
          TextSpan(
            text: l10n.text(CustomerStrings.infoTermsTitle),
            style: link,
            recognizer: _terms,
          ),
          TextSpan(text: l10n.text(CustomerStrings.authAgreeAnd)),
          TextSpan(
            text: l10n.text(CustomerStrings.infoPrivacyTitle),
            style: link,
            recognizer: _privacy,
          ),
        ],
      ),
    );
  }
}
