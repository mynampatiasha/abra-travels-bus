// The "Verify bank account" window, used by Payout and fees and the operator page.
//
// It shows what to compare (the account as the operator typed it, masked; the IFSC; the
// operator's bank proof file, openable; the company, display and owner names) and the
// automatic check (Razorpay penny drop) when the server can run one, or says plainly that none
// ran. Verify needs the tick "I checked the proof and the details match", a note, a bank proof
// and, when the automatic check is available, its confirmation; Failed needs a reason the
// operator reads. Both ask for a confirmation before saving. The server enforces the same rules.
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../core/browser_files.dart';
import '../../core/failure_text.dart';
import '../../l10n/admin_strings.dart';

/// How the window talks to the API (the app's client, or a fake in tests).
class BankVerifyApi {
  const BankVerifyApi({required this.get, required this.post, required this.bytes});

  /// GET, returning the `data` of the answer.
  final Future<Object?> Function(String path) get;

  /// POST with a JSON body, returning the `data` of the answer.
  final Future<Object?> Function(String path, Map<String, Object?> body) post;

  /// The bytes of a file (`files/<id>/content`).
  final Future<Uint8List> Function(String path) bytes;
}

/// Opens the window. Returns 'VERIFIED' or 'FAILED' when a result was saved, null when closed.
Future<String?> showBankVerifyDialog(
  BuildContext context, {
  required String operatorId,
  required BankVerifyApi api,
  void Function(Uint8List bytes, String mimeType)? openFile,
}) => showDialog<String>(
  context: context,
  builder: (_) => BankVerifyDialog(
    operatorId: operatorId,
    api: api,
    openFile: openFile ?? openFileInBrowser,
  ),
);

class BankVerifyDialog extends StatefulWidget {
  const BankVerifyDialog({
    required this.operatorId,
    required this.api,
    required this.openFile,
    super.key,
  });

  final String operatorId;
  final BankVerifyApi api;
  final void Function(Uint8List bytes, String mimeType) openFile;

  @override
  State<BankVerifyDialog> createState() => _BankVerifyDialogState();
}

class _BankVerifyDialogState extends State<BankVerifyDialog> {
  Map<String, Object?>? _check;
  String? _loadFailure;
  String? _failure;
  var _busy = false;
  var _outcome = 'VERIFIED';
  var _proofChecked = false;
  final _note = TextEditingController();

  String get _path => 'admin/operators/${widget.operatorId}/bank';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final data = await widget.api.get('$_path/check');
      if (!mounted) return;
      setState(() {
        _check = Map<String, Object?>.from(data! as Map);
        _loadFailure = null;
      });
    } on Object catch (error) {
      if (!mounted) return;
      setState(() => _loadFailure = failureText(AbraLocalizations.of(context), error));
    }
  }

  Map<String, Object?> _map(Object? value) =>
      value is Map ? Map<String, Object?>.from(value) : const <String, Object?>{};

  List<Map<String, Object?>> get _proofs => (_check?['proofFiles'] as List? ?? const <Object?>[])
      .whereType<Map<Object?, Object?>>()
      .map((m) => Map<String, Object?>.from(m))
      .toList();

  Map<String, Object?> get _automatic => _map(_check?['automaticCheck']);
  bool get _automaticAvailable => _automatic['available'] == true;
  String? get _automaticStatus => _map(_automatic['result'])['status'] as String?;

  /// What still stops "Verified" (null: it may be saved).
  String? _verifyBlocker(AbraLocalizations l10n) {
    if (_proofs.isEmpty) return l10n.text(AdminStrings.bvdProofNone);
    if (_automaticAvailable && _automaticStatus != 'ACTIVE') {
      return switch (_automaticStatus) {
        'PENDING' => l10n.text(AdminStrings.bvdAutoPending),
        'INVALID' => l10n.text(AdminStrings.bvdAutoInvalid),
        'FAILED' => l10n.text(AdminStrings.bvdAutoFailed),
        _ => l10n.text(AdminStrings.bvdAutoRequired),
      };
    }
    return null;
  }

  bool _canSave(AbraLocalizations l10n) {
    if (_busy || _check == null) return false;
    final note = _note.text.trim();
    if (note.length < 3) return false;
    if (_outcome == 'FAILED') return true;
    return _proofChecked && _verifyBlocker(l10n) == null;
  }

  Future<void> _runAutomatic() async {
    setState(() {
      _busy = true;
      _failure = null;
    });
    try {
      final data = await widget.api.post('$_path/check', const <String, Object?>{});
      if (!mounted) return;
      setState(() => _check = Map<String, Object?>.from(data! as Map));
    } on Object catch (error) {
      if (!mounted) return;
      setState(() => _failure = failureText(AbraLocalizations.of(context), error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _openProof(Map<String, Object?> file) async {
    try {
      final bytes = await widget.api.bytes('files/${file['id']}/content');
      widget.openFile(bytes, '${file['mimeType']}');
    } on Object catch (error) {
      if (!mounted) return;
      setState(() => _failure = failureText(AbraLocalizations.of(context), error));
    }
  }

  Future<void> _save() async {
    final l10n = AbraLocalizations.of(context);
    final note = _note.text.trim();
    final last4 = '${_map(_check?['bank'])['accountLast4'] ?? ''}';
    final verified = _outcome == 'VERIFIED';
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(
          l10n.text(
            verified ? AdminStrings.bvdConfirmVerifyTitle : AdminStrings.bvdConfirmFailTitle,
          ),
        ),
        content: Text(
          verified
              ? l10n.text(AdminStrings.bvdConfirmVerifyBody, <String, Object?>{'last4': last4})
              : l10n.text(AdminStrings.bvdConfirmFailBody, <String, Object?>{'reason': note}),
        ),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(l10n.text(AbraStrings.commonCancel)),
          ),
          FilledButton(
            key: const Key('bankVerifyConfirm'),
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(l10n.text(AdminStrings.bvdConfirm)),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() {
      _busy = true;
      _failure = null;
    });
    try {
      await widget.api.post('$_path/verify', <String, Object?>{
        'outcome': _outcome,
        'note': note,
        if (verified) 'proofChecked': _proofChecked,
      });
      if (mounted) Navigator.of(context).pop(_outcome);
    } on Object catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _failure = failureText(l10n, error);
      });
    }
  }

  Widget _section(String title) => Padding(
    padding: const EdgeInsets.only(top: AbraSpacing.md, bottom: AbraSpacing.xs),
    child: Text(title, style: Theme.of(context).textTheme.titleSmall),
  );

  Widget _line(String label, String value, {Key? key}) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 2),
    child: Wrap(
      spacing: AbraSpacing.sm,
      children: <Widget>[
        Text('$label:', style: const TextStyle(color: AbraColors.textSecondary)),
        SelectableText(value, key: key, style: const TextStyle(fontWeight: FontWeight.w600)),
      ],
    ),
  );

  Widget _notice(String text, {Color color = AbraColors.orangeDark, Key? key}) => Container(
    key: key,
    width: double.infinity,
    margin: const EdgeInsets.only(top: AbraSpacing.xs),
    padding: const EdgeInsets.all(AbraSpacing.sm),
    decoration: BoxDecoration(
      border: Border.all(color: color),
      borderRadius: BorderRadius.circular(8),
    ),
    child: Text(text, style: TextStyle(color: color)),
  );

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final check = _check;
    final notGiven = l10n.text(AdminStrings.bvdNotGiven);
    final title = l10n.text(AdminStrings.opdVerifyTitle, <String, Object?>{
      'name': check?['operatorName'] ?? '',
    });

    final Widget body;
    if (_loadFailure != null) {
      body = Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Text(_loadFailure!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          TextButton(onPressed: _load, child: Text(l10n.text(AbraStrings.commonRetry))),
        ],
      );
    } else if (check == null) {
      body = const Padding(
        padding: EdgeInsets.all(AbraSpacing.lg),
        child: Center(child: CircularProgressIndicator()),
      );
    } else {
      final bank = _map(check['bank']);
      final result = _map(_automatic['result']);
      final blocker = _verifyBlocker(l10n);
      body = Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (_failure != null)
            Semantics(
              liveRegion: true,
              child: Text(_failure!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
            ),
          _section(l10n.text(AdminStrings.bvdAccountSection)),
          _line(l10n.text(AdminStrings.opdBankHolder), '${bank['holderName'] ?? notGiven}'),
          _line(
            l10n.text(AdminStrings.opdBankAccount),
            '${bank['maskedAccountNumber'] ?? notGiven}',
            key: const Key('bankVerifyAccount'),
          ),
          _line(l10n.text(AdminStrings.opdBankIfsc), '${bank['ifsc'] ?? notGiven}'),
          Text(
            l10n.text(AdminStrings.bvdIfscCodes, <String, Object?>{
              'bank': bank['ifscBankCode'] ?? '',
              'branch': bank['ifscBranchCode'] ?? '',
            }),
            style: const TextStyle(color: AbraColors.textSecondary),
          ),
          if (bank['bankNameTyped'] != null)
            Text(
              l10n.text(AdminStrings.bvdBankNameTyped, <String, Object?>{
                'name': bank['bankNameTyped'],
              }),
            ),
          Text(
            l10n.text(AdminStrings.bvdIfscNoLookup),
            style: const TextStyle(color: AbraColors.textSecondary, fontSize: 12),
          ),
          _section(l10n.text(AdminStrings.bvdCompareSection)),
          _line(l10n.text(AdminStrings.bvdOperatorName), '${check['operatorName'] ?? notGiven}'),
          _line(l10n.text(AdminStrings.bvdCompanyName), '${check['companyName'] ?? notGiven}'),
          _line(l10n.text(AdminStrings.bvdOwnerName), '${check['ownerName'] ?? notGiven}'),
          _section(l10n.text(AdminStrings.bvdProofSection)),
          if (_proofs.isEmpty)
            _notice(l10n.text(AdminStrings.bvdProofNone), key: const Key('bankVerifyNoProof'))
          else
            for (final file in _proofs)
              Row(
                children: <Widget>[
                  const Icon(Icons.description_outlined, size: 18),
                  const SizedBox(width: AbraSpacing.xs),
                  Expanded(child: Text('${file['name']}')),
                  TextButton(
                    key: Key('bankVerifyOpen_${file['id']}'),
                    onPressed: () => _openProof(file),
                    child: Text(l10n.text(AdminStrings.bvdProofOpen)),
                  ),
                ],
              ),
          _section(l10n.text(AdminStrings.bvdAutoSection)),
          if (!_automaticAvailable)
            _notice(
              l10n.text(
                _automatic['reason'] == 'DEVELOPMENT_GATEWAY'
                    ? AdminStrings.bvdAutoDevelopment
                    : AdminStrings.bvdAutoNotConfigured,
              ),
              color: AbraColors.textSecondary,
              key: const Key('bankVerifyNoAutomatic'),
            )
          else ...<Widget>[
            if (result.isNotEmpty)
              _notice(
                switch (result['status']) {
                  'ACTIVE' => l10n.text(AdminStrings.bvdAutoActive, <String, Object?>{
                    'name': result['registeredName'] ?? notGiven,
                  }),
                  'INVALID' => l10n.text(AdminStrings.bvdAutoInvalid),
                  'FAILED' => l10n.text(AdminStrings.bvdAutoFailed),
                  _ => l10n.text(AdminStrings.bvdAutoPending),
                },
                color: result['status'] == 'ACTIVE' ? AbraColors.teal : AbraColors.orangeDark,
                key: const Key('bankVerifyAutomaticResult'),
              ),
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: OutlinedButton.icon(
                key: const Key('bankVerifyRunAutomatic'),
                onPressed: _busy || result['status'] == 'ACTIVE' ? null : _runAutomatic,
                icon: const Icon(Icons.account_balance_outlined, size: 18),
                label: Text(
                  l10n.text(
                    result['status'] == 'PENDING'
                        ? AdminStrings.bvdAutoAgain
                        : AdminStrings.bvdAutoRun,
                  ),
                ),
              ),
            ),
          ],
          const SizedBox(height: AbraSpacing.md),
          SegmentedButton<String>(
            key: const Key('bankVerifyOutcome'),
            showSelectedIcon: false,
            segments: <ButtonSegment<String>>[
              ButtonSegment<String>(
                value: 'VERIFIED',
                label: Text(l10n.text(AdminStrings.opdVerifyPassed)),
              ),
              ButtonSegment<String>(
                value: 'FAILED',
                label: Text(l10n.text(AdminStrings.opdVerifyFailedOption)),
              ),
            ],
            selected: <String>{_outcome},
            onSelectionChanged: _busy ? null : (v) => setState(() => _outcome = v.first),
          ),
          if (_outcome == 'VERIFIED') ...<Widget>[
            if (blocker != null && _proofs.isNotEmpty)
              _notice(blocker, key: const Key('bankVerifyBlocker')),
            CheckboxListTile(
              key: const Key('bankVerifyProofChecked'),
              contentPadding: EdgeInsets.zero,
              controlAffinity: ListTileControlAffinity.leading,
              value: _proofChecked,
              onChanged: _busy || _proofs.isEmpty
                  ? null
                  : (v) => setState(() => _proofChecked = v ?? false),
              title: Text(l10n.text(AdminStrings.bvdProofChecked)),
            ),
          ],
          TextField(
            key: const Key('bankVerifyNote'),
            controller: _note,
            enabled: !_busy,
            maxLines: 3,
            maxLength: 300,
            decoration: InputDecoration(
              labelText: l10n.text(
                _outcome == 'VERIFIED' ? AdminStrings.bvdCheckedNote : AdminStrings.bvdFailReason,
              ),
            ),
            onChanged: (_) => setState(() {}),
          ),
        ],
      );
    }

    return AlertDialog(
      title: Text(title),
      content: SizedBox(
        width: 520,
        // Its own Material so the tick row paints its ink inside the scroll view
        child: Material(
          type: MaterialType.transparency,
          child: SingleChildScrollView(child: body),
        ),
      ),
      actions: <Widget>[
        TextButton(
          onPressed: _busy ? null : () => Navigator.of(context).pop(),
          child: Text(l10n.text(AbraStrings.commonCancel)),
        ),
        FilledButton(
          key: const Key('bankVerifySave'),
          onPressed: _canSave(l10n) ? _save : null,
          child: Text(l10n.text(AdminStrings.opdVerifySave)),
        ),
      ],
    );
  }
}
