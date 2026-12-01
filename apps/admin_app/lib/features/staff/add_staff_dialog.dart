import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:share_plus/share_plus.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../core/browser_files.dart';
import '../../core/failure_text.dart';
import 'staff_admin_manage_screen.dart';

/// The server's password rule for every login (password-policy.ts).
const int staffPasswordMinLength = 10;

/// Add staff: the account is made at once with the password the admin types
/// (no invitation email). After it is made the dialog shows a summary with
/// WhatsApp, Share… and Copy so the admin can hand the details over.
Future<void> showAddStaffDialog(
  BuildContext context, {
  required List<StaffRole> roles,
}) {
  return showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (_) => AddStaffDialog(roles: roles),
  );
}

/// A strong random password: [length] characters with at least one upper
/// case letter, lower case letter, number and symbol. Look-alike characters
/// (O/0, l/1/I) are left out so it can be read off a phone.
String generateStaffPassword({int length = 12, Random? random}) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#\$%&*?-_=+';
  const all = upper + lower + digits + symbols;
  final rng = random ?? Random.secure();
  String pick(String from) => from[rng.nextInt(from.length)];
  final chars = <String>[
    pick(upper),
    pick(lower),
    pick(digits),
    pick(symbols),
    for (var i = 4; i < length; i++) pick(all),
  ]..shuffle(rng);
  return chars.join();
}

/// The welcome message the admin sends. Holds no sign-in link.
String staffWelcomeMessage({
  required String name,
  required String email,
  required String password,
  required String role,
  required bool askToChangePassword,
}) {
  final firstName = name.trim().split(RegExp(r'\s+')).first;
  final lines = <String>[
    'Hi $firstName, welcome to Abra Travels! 🎉',
    'Your staff account is ready.',
    '',
    'Email: $email',
    'Password: $password',
    'Role: $role',
    if (askToChangePassword) ...<String>[
      '',
      'Please change your password after your first login.',
    ],
  ];
  return lines.join('\n');
}

class AddStaffDialog extends ConsumerStatefulWidget {
  const AddStaffDialog({required this.roles, super.key});

  final List<StaffRole> roles;

  @override
  ConsumerState<AddStaffDialog> createState() => _AddStaffDialogState();
}

class _AddStaffDialogState extends ConsumerState<AddStaffDialog> {
  final _formKey = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _countryCode = TextEditingController(text: '+91');
  final _phone = TextEditingController();
  final _password = TextEditingController();

  late String _role = widget.roles.any((r) => r.key == 'SUPPORT')
      ? 'SUPPORT'
      : (widget.roles.isNotEmpty ? widget.roles.first.key : 'SUPPORT');
  bool _askToChangePassword = true;
  bool _showPassword = false;
  bool _submitting = false;
  String? _error;

  /// Set once the account is made: the dialog then shows the summary.
  StaffMember? _created;
  String? _createdPassword;
  bool _showCreatedPassword = false;

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _countryCode.dispose();
    _phone.dispose();
    _password.dispose();
    super.dispose();
  }

  // ----- Validation -------------------------------------------------------

  static final _emailPattern = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]{2,}$');

  String get _countryDigits => _countryCode.text.replaceAll(RegExp(r'\D'), '');

  String? _validatePhone(String? value) {
    final digits = (value ?? '').trim();
    if (digits.isEmpty) return 'Phone number is required';
    if (!RegExp(r'^\d+$').hasMatch(digits)) return 'Digits only';
    final cc = _countryDigits;
    if (cc.isEmpty || cc.length > 3 || cc.startsWith('0')) {
      return 'Enter a valid country code';
    }
    if (cc == '91') {
      if (digits.length != 10) return 'Enter a 10-digit mobile number';
      if (!RegExp(r'^[6-9]').hasMatch(digits)) {
        return 'Indian mobile numbers start with 6, 7, 8 or 9';
      }
      return null;
    }
    final total = cc.length + digits.length;
    if (total < 8 || total > 15) return 'Enter a valid phone number';
    return null;
  }

  String get _fullPhone => '+$_countryDigits${_phone.text.trim()}';

  // ----- Actions ----------------------------------------------------------

  void _generatePassword() {
    setState(() {
      _password.text = generateStaffPassword();
      _showPassword = true;
    });
  }

  Future<void> _copyPassword() async {
    if (_password.text.isEmpty) return;
    await AbraShare.copy(context, _password.text, confirmation: 'Password copied');
  }

  Future<void> _create() async {
    if (_submitting) return;
    setState(() => _error = null);
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() => _submitting = true);
    final password = _password.text;
    try {
      final created = await ref.read(staffApiProvider).create(
            name: _name.text.trim(),
            email: _email.text.trim().toLowerCase(),
            phone: _fullPhone,
            role: _role,
            password: password,
            mustChangePassword: _askToChangePassword,
          );
      if (!mounted) return;
      setState(() {
        _created = created;
        _createdPassword = password;
        _submitting = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _submitting = false;
        _error = failureText(AbraLocalizations.of(context), e);
      });
    }
  }

  String get _message {
    final created = _created!;
    return staffWelcomeMessage(
      name: created.name,
      email: created.email,
      password: _createdPassword!,
      role: created.roleLabel,
      askToChangePassword: _askToChangePassword,
    );
  }

  Future<void> _shareWhatsApp() => AbraShare.whatsApp(
        context,
        message: _message,
        phone: _created!.phone ?? _fullPhone,
      );

  /// The system share sheet; a browser without one copies the message.
  Future<void> _shareSystem() async {
    final message = _message;
    if (kIsWeb && !browserCanShare(message)) {
      await AbraShare.copy(
        context,
        message,
        confirmation: 'Sharing is not available here. Message copied.',
      );
      return;
    }
    try {
      await Share.share(message, subject: 'Your Abra Travels staff account');
    } catch (_) {
      if (!mounted) return;
      await AbraShare.copy(
        context,
        message,
        confirmation: 'Could not open sharing. Message copied.',
      );
    }
  }

  Future<void> _copyMessage() =>
      AbraShare.copy(context, _message, confirmation: 'Copied');

  // ----- Build ------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    return _created == null ? _buildForm(context) : _buildSuccess(context);
  }

  Widget _buildForm(BuildContext context) {
    return AlertDialog(
      title: const Text('Add staff'),
      content: SizedBox(
        width: 460,
        child: Form(
          key: _formKey,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                TextFormField(
                  key: const Key('add-staff-name'),
                  controller: _name,
                  enabled: !_submitting,
                  textCapitalization: TextCapitalization.words,
                  decoration: const InputDecoration(
                    labelText: 'Full name',
                    border: OutlineInputBorder(),
                  ),
                  validator: (v) {
                    final name = (v ?? '').trim();
                    if (name.isEmpty) return 'Full name is required';
                    if (name.length < 2) return 'Enter the full name';
                    return null;
                  },
                ),
                const SizedBox(height: 12),
                TextFormField(
                  key: const Key('add-staff-email'),
                  controller: _email,
                  enabled: !_submitting,
                  keyboardType: TextInputType.emailAddress,
                  autofillHints: const [AutofillHints.email],
                  decoration: const InputDecoration(
                    labelText: 'Email',
                    helperText: 'This is their login ID',
                    border: OutlineInputBorder(),
                  ),
                  validator: (v) {
                    final email = (v ?? '').trim();
                    if (email.isEmpty) return 'Email is required';
                    if (!_emailPattern.hasMatch(email)) {
                      return 'Enter a valid email';
                    }
                    return null;
                  },
                ),
                const SizedBox(height: 12),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    SizedBox(
                      width: 84,
                      child: TextFormField(
                        key: const Key('add-staff-country-code'),
                        controller: _countryCode,
                        enabled: !_submitting,
                        keyboardType: TextInputType.phone,
                        inputFormatters: [
                          FilteringTextInputFormatter.allow(RegExp(r'[+\d]')),
                          LengthLimitingTextInputFormatter(4),
                        ],
                        decoration: const InputDecoration(
                          labelText: 'Code',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextFormField(
                        key: const Key('add-staff-phone'),
                        controller: _phone,
                        enabled: !_submitting,
                        keyboardType: TextInputType.phone,
                        inputFormatters: [
                          FilteringTextInputFormatter.digitsOnly,
                          LengthLimitingTextInputFormatter(14),
                        ],
                        decoration: const InputDecoration(
                          labelText: 'Phone / WhatsApp number',
                          border: OutlineInputBorder(),
                        ),
                        validator: _validatePhone,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  key: ValueKey('add_role_$_role'),
                  initialValue: _role,
                  decoration: const InputDecoration(
                    labelText: 'Role',
                    border: OutlineInputBorder(),
                  ),
                  items: widget.roles
                      .map((r) => DropdownMenuItem(value: r.key, child: Text(r.name)))
                      .toList(),
                  onChanged: _submitting
                      ? null
                      : (v) => setState(() => _role = v ?? _role),
                ),
                const SizedBox(height: 12),
                TextFormField(
                  key: const Key('add-staff-password'),
                  controller: _password,
                  enabled: !_submitting,
                  obscureText: !_showPassword,
                  autofillHints: const [AutofillHints.newPassword],
                  decoration: InputDecoration(
                    labelText: 'Password',
                    helperText: 'At least $staffPasswordMinLength characters',
                    border: const OutlineInputBorder(),
                    suffixIcon: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        IconButton(
                          tooltip: _showPassword ? 'Hide password' : 'Show password',
                          icon: Icon(
                            _showPassword
                                ? Icons.visibility_off_outlined
                                : Icons.visibility_outlined,
                            size: 20,
                          ),
                          onPressed: () =>
                              setState(() => _showPassword = !_showPassword),
                        ),
                        IconButton(
                          tooltip: 'Copy password',
                          icon: const Icon(Icons.content_copy_rounded, size: 18),
                          onPressed: _copyPassword,
                        ),
                      ],
                    ),
                  ),
                  validator: (v) {
                    final password = v ?? '';
                    if (password.isEmpty) return 'Password is required';
                    if (password.length < staffPasswordMinLength) {
                      return 'Use at least $staffPasswordMinLength characters';
                    }
                    return null;
                  },
                ),
                Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton.icon(
                    key: const Key('add-staff-generate'),
                    onPressed: _submitting ? null : _generatePassword,
                    icon: const Icon(Icons.autorenew_rounded, size: 18),
                    label: const Text('Generate'),
                    style: TextButton.styleFrom(foregroundColor: AbraColors.blue),
                  ),
                ),
                CheckboxListTile(
                  key: const Key('add-staff-must-change'),
                  value: _askToChangePassword,
                  onChanged: _submitting
                      ? null
                      : (v) => setState(() => _askToChangePassword = v ?? true),
                  title: const Text('Ask to change password on first login'),
                  controlAffinity: ListTileControlAffinity.leading,
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                ),
                if (_error != null) ...[
                  const SizedBox(height: 8),
                  Container(
                    key: const Key('add-staff-error'),
                    width: double.infinity,
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: Colors.red.shade50,
                      borderRadius: BorderRadius.circular(6),
                      border: Border.all(color: Colors.red.shade200),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(Icons.error_outline, color: Colors.red.shade700, size: 18),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            _error!,
                            style: TextStyle(fontSize: 12, color: Colors.red.shade900),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _submitting ? null : () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        ElevatedButton(
          key: const Key('add-staff-create'),
          onPressed: _submitting ? null : _create,
          style: ElevatedButton.styleFrom(
            backgroundColor: AbraColors.blue,
            foregroundColor: Colors.white,
          ),
          child: _submitting
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                )
              : const Text('Create staff'),
        ),
      ],
    );
  }

  Widget _buildSuccess(BuildContext context) {
    final created = _created!;
    final password = _createdPassword!;
    final labelStyle = TextStyle(fontSize: 12, color: Colors.grey.shade600);
    const valueStyle = TextStyle(fontWeight: FontWeight.w600);

    Widget row(String label, Widget value) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              SizedBox(width: 90, child: Text(label, style: labelStyle)),
              Expanded(child: value),
            ],
          ),
        );

    return AlertDialog(
      title: const Row(
        children: [
          Icon(Icons.check_circle, color: Colors.green),
          SizedBox(width: 8),
          Text('Staff created'),
        ],
      ),
      content: SizedBox(
        width: 460,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              decoration: BoxDecoration(
                color: Colors.grey.shade50,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: Colors.grey.shade300),
              ),
              child: Column(
                children: [
                  row('Name', SelectableText(created.name, style: valueStyle)),
                  row('Email', SelectableText(created.email, style: valueStyle)),
                  row('Role', Text(created.roleLabel, style: valueStyle)),
                  row(
                    'Password',
                    Row(
                      children: [
                        Expanded(
                          child: SelectableText(
                            _showCreatedPassword ? password : '•' * password.length,
                            key: const Key('add-staff-created-password'),
                            style: valueStyle.copyWith(fontFamily: 'monospace'),
                          ),
                        ),
                        IconButton(
                          tooltip: _showCreatedPassword ? 'Hide password' : 'Show password',
                          icon: Icon(
                            _showCreatedPassword
                                ? Icons.visibility_off_outlined
                                : Icons.visibility_outlined,
                            size: 20,
                          ),
                          onPressed: () => setState(
                            () => _showCreatedPassword = !_showCreatedPassword,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 10),
            Text(
              'Share the login details with them. This password is not shown again.',
              style: labelStyle,
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                OutlinedButton.icon(
                  key: const Key('add-staff-whatsapp'),
                  onPressed: _shareWhatsApp,
                  icon: const Icon(Icons.chat_rounded, size: 18),
                  label: const Text('Share on WhatsApp'),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: const Color(0xFF128C7E),
                  ),
                ),
                OutlinedButton.icon(
                  key: const Key('add-staff-share'),
                  onPressed: _shareSystem,
                  icon: const Icon(Icons.share_outlined, size: 18),
                  label: const Text('Share…'),
                ),
                OutlinedButton.icon(
                  key: const Key('add-staff-copy'),
                  onPressed: _copyMessage,
                  icon: const Icon(Icons.content_copy_rounded, size: 18),
                  label: const Text('Copy message'),
                ),
              ],
            ),
          ],
        ),
      ),
      actions: [
        ElevatedButton(
          key: const Key('add-staff-done'),
          onPressed: () => Navigator.of(context).pop(),
          style: ElevatedButton.styleFrom(
            backgroundColor: AbraColors.blue,
            foregroundColor: Colors.white,
          ),
          child: const Text('Done'),
        ),
      ],
    );
  }
}
