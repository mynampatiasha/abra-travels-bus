import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../app/providers.dart';
import '../../l10n/customer_strings.dart';
import 'field_error.dart';
import 'sign_in_problem.dart';

/// Sign-in with the email and password of an existing customer account, under
/// the mobile number form. Closed until asked for. It creates no account.
class EmailSignIn extends ConsumerStatefulWidget {
  const EmailSignIn({super.key});

  @override
  ConsumerState<EmailSignIn> createState() => _EmailSignInState();
}

class _EmailSignInState extends ConsumerState<EmailSignIn> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _isOpen = false;
  bool _isBusy = false;
  String? _error;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final email = _email.text.trim();
    final password = _password.text;
    if (_isBusy) return;
    final l10n = AbraLocalizations.of(context);
    final wrong = l10n.text(CustomerStrings.authErrorEmailSignIn);
    if (!email.contains('@') || password.isEmpty) {
      setState(() => _error = wrong);
      return;
    }
    setState(() {
      _isBusy = true;
      _error = null;
    });
    String? error;
    try {
      final result = await ref
          .read(sessionManagerProvider)
          .signInWithPassword(
            identifier: email,
            password: password,
            onlyUserType: UserType.customer,
          );
      if (result is MfaChallenge) {
        error = l10n.text(CustomerStrings.authErrorTwoStepNotSupported);
      }
    } on AppException catch (exception) {
      final failure = exception.failure;
      error = switch (failure is ApiFailure ? failure.code : null) {
        ApiErrorCodes.invalidCredentials ||
        ApiErrorCodes.validationFailed => wrong,
        ApiErrorCodes.permissionDenied => l10n.text(
          CustomerStrings.authErrorEmailNotCustomer,
        ),
        _ => signInProblemMessage(
          l10n,
          signInProblemFor(failure, step: SignInStep.verifyCode),
        ),
      };
    }
    // Signed in: the sheet or page has already closed.
    if (!mounted) return;
    setState(() {
      _isBusy = false;
      _error = error;
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    if (!_isOpen) {
      return AbraButton(
        label: l10n.text(CustomerStrings.authEmailOption),
        variant: AbraButtonVariant.text,
        expand: true,
        onPressed: () => setState(() => _isOpen = true),
      );
    }
    final error = _error;
    return AutofillGroup(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          TextField(
            controller: _email,
            enabled: !_isBusy,
            keyboardType: TextInputType.emailAddress,
            textInputAction: TextInputAction.next,
            autocorrect: false,
            autofillHints: const <String>[AutofillHints.email],
            decoration: InputDecoration(
              labelText: l10n.text(CustomerStrings.authEmailLabel),
              prefixIcon: const Icon(Icons.email_outlined),
            ),
          ),
          const SizedBox(height: AbraSpacing.md),
          TextField(
            controller: _password,
            enabled: !_isBusy,
            obscureText: true,
            autofillHints: const <String>[AutofillHints.password],
            decoration: InputDecoration(
              labelText: l10n.text(CustomerStrings.authPasswordLabel),
              prefixIcon: const Icon(Icons.lock_outline),
              error: error == null ? null : FieldError(error),
            ),
            onSubmitted: (_) => _submit(),
          ),
          const SizedBox(height: AbraSpacing.lg),
          AbraButton(
            label: l10n.text(CustomerStrings.authEmailSignIn),
            expand: true,
            isLoading: _isBusy,
            onPressed: _submit,
          ),
        ],
      ),
    );
  }
}
