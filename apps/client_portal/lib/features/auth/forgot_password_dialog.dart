import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';

import '../../app/providers.dart';
import '../../core/failure_text.dart';

/// "Forgot password?": a code is sent on WhatsApp to the phone linked to the account, and
/// with it the owner sets a new password. A reset signs the account out everywhere.
Future<bool?> showClientForgotPassword(BuildContext context) =>
    showDialog<bool>(context: context, builder: (_) => const _ForgotPasswordDialog());

class _ForgotPasswordDialog extends ConsumerStatefulWidget {
  const _ForgotPasswordDialog();

  @override
  ConsumerState<_ForgotPasswordDialog> createState() => _ForgotPasswordDialogState();
}

class _ForgotPasswordDialogState extends ConsumerState<_ForgotPasswordDialog> {
  final _phone = TextEditingController();
  final _code = TextEditingController();
  final _newPassword = TextEditingController();
  Timer? _timer;
  DateTime? _resendAt;
  String? _sentPhone;
  int _digits = 6;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted && _sentPhone != null) setState(() {});
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _phone.dispose();
    _code.dispose();
    _newPassword.dispose();
    super.dispose();
  }

  String get _number {
    final digits = _phone.text.replaceAll(RegExp(r'[^0-9]'), '');
    return digits.length == 10 ? '+91$digits' : '+$digits';
  }

  Future<void> _sendCode() async {
    if (_busy || (_resendAt?.isAfter(DateTime.now()) ?? false)) return;
    if (!RegExp(r'^\+[1-9]\d{7,14}$').hasMatch(_number)) {
      setState(() => _error = 'Enter a valid phone number, including country code.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final number = _number;
      final response = await ref
          .read(appDependenciesProvider)
          .apiClient
          .post(
            'auth/otp/send',
            authenticated: false,
            body: <String, Object?>{'phone': number, 'purpose': 'PASSWORD_RESET'},
          );
      final data = response.data as Map;
      if (mounted) {
        setState(() {
          _sentPhone = number;
          _digits = (data['codeLength'] as num?)?.toInt() ?? 6;
          _resendAt = DateTime.now().add(Duration(seconds: (data['resendAfterSeconds'] as num?)?.toInt() ?? 60));
        });
      }
    } on Object catch (error) {
      if (mounted) setState(() => _error = failureText(AbraLocalizations.of(context), error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _reset() async {
    if (_busy || _sentPhone == null) return;
    if (_newPassword.text.length < 10) {
      setState(() => _error = 'Use at least 10 characters for the new password.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(appDependenciesProvider)
          .apiClient
          .post(
            'auth/password/reset',
            authenticated: false,
            body: <String, Object?>{
              'phone': _sentPhone,
              'code': _code.text.trim(),
              'newPassword': _newPassword.text,
            },
          );
      if (mounted) Navigator.pop(context, true);
    } on Object catch (error) {
      if (mounted) setState(() => _error = failureText(AbraLocalizations.of(context), error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final seconds = (_resendAt?.difference(DateTime.now()).inSeconds ?? 0).clamp(0, 3600);
    final sent = _sentPhone != null;
    return AlertDialog(
      title: const Text('Forgot password'),
      content: SizedBox(
        width: 400,
        child: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              const Text(
                'Enter the phone number linked to your account. We send a code on WhatsApp, and with it you '
                'set a new password. You will be signed out on every device.',
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _phone,
                enabled: !_busy && !sent,
                keyboardType: TextInputType.phone,
                decoration: const InputDecoration(
                  labelText: 'Phone number',
                  hintText: '+91 9876543210',
                  prefixIcon: Icon(Icons.phone_outlined),
                ),
              ),
              const SizedBox(height: 12),
              if (!sent)
                FilledButton(onPressed: _busy ? null : _sendCode, child: const Text('Send code')),
              if (sent) ...<Widget>[
                Text('If this number is linked to an account, a $_digits-digit code was sent to $_sentPhone.'),
                const SizedBox(height: 12),
                TextField(
                  controller: _code,
                  enabled: !_busy,
                  keyboardType: TextInputType.number,
                  maxLength: _digits,
                  inputFormatters: <TextInputFormatter>[FilteringTextInputFormatter.digitsOnly],
                  decoration: const InputDecoration(labelText: 'Verification code'),
                ),
                TextField(
                  controller: _newPassword,
                  enabled: !_busy,
                  obscureText: true,
                  decoration: const InputDecoration(
                    labelText: 'New password',
                    helperText: 'Use at least 10 characters.',
                  ),
                ),
                const SizedBox(height: 12),
                FilledButton(onPressed: _busy ? null : _reset, child: const Text('Set new password')),
                TextButton(
                  onPressed: _busy || seconds > 0 ? null : _sendCode,
                  child: Text(seconds > 0 ? 'Resend in ${seconds}s' : 'Resend code'),
                ),
                TextButton(
                  onPressed: _busy
                      ? null
                      : () => setState(() {
                          _sentPhone = null;
                          _code.clear();
                        }),
                  child: const Text('Change number'),
                ),
              ],
              if (_busy)
                const Padding(padding: EdgeInsets.all(12), child: LinearProgressIndicator()),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
                ),
            ],
          ),
        ),
      ),
      actions: <Widget>[
        TextButton(onPressed: _busy ? null : () => Navigator.pop(context), child: const Text('Close')),
      ],
    );
  }
}
