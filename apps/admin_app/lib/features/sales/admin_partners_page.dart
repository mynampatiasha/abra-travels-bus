import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';
import '../dashboard/insights_api.dart' show problemText, rupeesText;
import 'partners_api.dart';

/// Partners (api-architecture.md: /admin/partners): travel agents and companies that book through
/// the signed partner API. Their prepaid wallet, API keys (the secret is shown once), webhooks and
/// the calls of the last 24 hours. Changes need partners.update (adding needs partners.create);
/// the server checks again and audits every change.
class AdminPartnersPage extends ConsumerStatefulWidget {
  const AdminPartnersPage({super.key});

  @override
  ConsumerState<AdminPartnersPage> createState() => _AdminPartnersPageState();
}

String _s(Object? v) => v == null ? '' : '$v';
int _i(Object? v) => v is num ? v.toInt() : 0;

class _AdminPartnersPageState extends ConsumerState<AdminPartnersPage> {
  late Future<List<JsonMap>> _future = ref.read(partnersApiProvider).partners();
  String? _selected;
  int _detailVersion = 0;

  bool _can(String key) => ref.read(accessProvider).can(key);

  void _reload() => setState(() {
    _future = ref.read(partnersApiProvider).partners();
    _detailVersion++;
  });

  void _say(String text) => ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(text)));

  Future<void> _run(Future<void> Function() call, String done) async {
    try {
      await call();
      if (mounted) _say(done);
      _reload();
    } on Object catch (error) {
      if (mounted) _say(problemText(error));
    }
  }

  Future<void> _add() async {
    final body = await showDialog<JsonMap>(
      context: context,
      builder: (_) => const _PartnerDialog(),
    );
    if (body == null) return;
    await _run(() async {
      final created = await ref.read(partnersApiProvider).create(body);
      _selected = _s(created['id']);
    }, 'Partner added.');
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(AbraSpacing.xl),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              const Expanded(
                child: Text(
                  'Partners',
                  style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700),
                ),
              ),
              if (_can(PermissionKeys.partnersCreate))
                FilledButton.icon(
                  key: const Key('add-partner'),
                  onPressed: _add,
                  icon: const Icon(Icons.add),
                  label: const Text('Add partner'),
                ),
            ],
          ),
          const Text(
            'Agents and companies that book seats through the partner API, paid from their prepaid wallet.',
            style: TextStyle(color: AbraColors.textSecondary),
          ),
          const SizedBox(height: AbraSpacing.lg),
          Expanded(
            child: FutureBuilder<List<JsonMap>>(
              future: _future,
              builder: (context, snapshot) {
                if (snapshot.hasError) {
                  return Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        Text(problemText(snapshot.error!)),
                        TextButton(
                          onPressed: _reload,
                          child: const Text('Try again'),
                        ),
                      ],
                    ),
                  );
                }
                if (!snapshot.hasData) {
                  return const Center(child: CircularProgressIndicator());
                }
                final rows = snapshot.data!;
                if (rows.isEmpty) {
                  return const Center(child: Text('No partners yet.'));
                }
                final selected = rows
                    .where((r) => _s(r['id']) == _selected)
                    .firstOrNull;
                return Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    SizedBox(
                      width: 380,
                      child: ListView(
                        children: <Widget>[
                          for (final row in rows)
                            Material(
                              color: _s(row['id']) == _selected
                                  ? AbraColors.lightBlue
                                  : Colors.transparent,
                              child: ListTile(
                                key: Key('partner-${row['id']}'),
                                title: Text(_s(row['companyName'])),
                                subtitle: Text(
                                  '${row['status'] == 'ACTIVE' ? 'Active' : 'Suspended'} · '
                                  'Wallet ${rupeesText(_i(row['walletBalancePaise']))} · '
                                  '${_i(row['activeKeys'])} keys · ${_i(row['bookings'])} bookings',
                                ),
                                onTap: () =>
                                    setState(() => _selected = _s(row['id'])),
                              ),
                            ),
                        ],
                      ),
                    ),
                    const VerticalDivider(),
                    Expanded(
                      child: selected == null
                          ? const Center(
                              child: Text(
                                'Choose a partner to see the wallet, keys and webhooks.',
                              ),
                            )
                          : _PartnerDetail(
                              key: ValueKey(
                                '${selected['id']}-$_detailVersion',
                              ),
                              partner: selected,
                              canEdit: _can(PermissionKeys.partnersUpdate),
                              run: _run,
                            ),
                    ),
                  ],
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

class _PartnerDetail extends ConsumerStatefulWidget {
  const _PartnerDetail({
    required this.partner,
    required this.canEdit,
    required this.run,
    super.key,
  });

  final JsonMap partner;
  final bool canEdit;
  final Future<void> Function(Future<void> Function() call, String done) run;

  @override
  ConsumerState<_PartnerDetail> createState() => _PartnerDetailState();
}

class _PartnerDetailState extends ConsumerState<_PartnerDetail> {
  late final String id = _s(widget.partner['id']);
  late final Future<List<Object>> _data = () {
    final api = ref.read(partnersApiProvider);
    return Future.wait<Object>(<Future<Object>>[
      api.keys(id),
      api.webhooks(id),
      api.deliveries(id),
      api.wallet(id),
      api.monitoring(id),
    ]);
  }();

  PartnersApi get _api => ref.read(partnersApiProvider);

  Future<String?> _ask(String title, String label, {String? hint}) =>
      showDialog<String>(
        context: context,
        builder: (_) => _TextDialog(title: title, label: label, hint: hint),
      );

  Future<void> _showSecret(
    String title,
    JsonMap issued,
    String field,
  ) => showDialog<void>(
    context: context,
    builder: (dialogContext) => AlertDialog(
      title: Text(title),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          const Text(
            'Copy it now and give it to the partner safely. It is not shown again.',
          ),
          const SizedBox(height: 12),
          if (issued['keyId'] != null)
            SelectableText('Key id: ${issued['keyId']}'),
          SelectableText(_s(issued[field]), key: const Key('secret')),
        ],
      ),
      actions: <Widget>[
        TextButton(
          onPressed: () =>
              Clipboard.setData(ClipboardData(text: _s(issued[field]))),
          child: const Text('Copy secret'),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(dialogContext),
          child: const Text('Done'),
        ),
      ],
    ),
  );

  Future<void> _credit() async {
    final rupees = await _ask('Add money to the wallet', 'Amount in rupees');
    if (rupees == null) return;
    final amount = double.tryParse(rupees.trim());
    if (amount == null || amount <= 0) return;
    final reference = await _ask(
      'Bank transfer reference',
      'UTR or reference',
      hint: 'Required for the audit trail',
    );
    if (reference == null || reference.trim().length < 3) return;
    await widget.run(
      () => _api.credit(id, (amount * 100).round(), reference.trim()),
      'Money added to the wallet.',
    );
  }

  Future<void> _issue() async {
    final name = await _ask(
      'New API key',
      'Name of the key',
      hint: 'For example "Booking server"',
    );
    if (name == null || name.trim().length < 2 || !mounted) return;
    final scopes = await showDialog<List<String>>(
      context: context,
      builder: (_) =>
          const _PickDialog(title: 'What may this key do?', options: apiScopes),
    );
    if (scopes == null || scopes.isEmpty) return;
    JsonMap? issued;
    await widget.run(
      () async => issued = await _api.issueKey(id, name.trim(), scopes),
      'API key made.',
    );
    if (issued != null && mounted) {
      await _showSecret('API key made', issued!, 'secret');
    }
  }

  Future<void> _rotate(String keyId) async {
    JsonMap? issued;
    await widget.run(
      () async => issued = await _api.rotateKey(keyId),
      'Key rotated. The old one works for 24 more hours.',
    );
    if (issued != null && mounted) {
      await _showSecret('New secret', issued!, 'secret');
    }
  }

  Future<void> _revoke(String keyId) async {
    final reason = await _ask('Revoke this key', 'Reason');
    if (reason == null || reason.trim().length < 3) return;
    await widget.run(
      () => _api.revokeKey(keyId, reason.trim()),
      'Key revoked. It stops working now.',
    );
  }

  Future<void> _addWebhook() async {
    final url = await _ask('Add a webhook', 'Address (https://...)');
    if (url == null || url.trim().isEmpty || !mounted) return;
    final events = await showDialog<List<String>>(
      context: context,
      builder: (_) =>
          const _PickDialog(title: 'Which events?', options: webhookEvents),
    );
    if (events == null || events.isEmpty) return;
    JsonMap? saved;
    await widget.run(
      () async => saved = await _api.addWebhook(id, url.trim(), events),
      'Webhook saved.',
    );
    if (saved != null && mounted) {
      await _showSecret('Webhook signing secret', saved!, 'secret');
    }
  }

  Future<void> _toggleStatus() async {
    final active = widget.partner['status'] == 'ACTIVE';
    final reason = await _ask(
      active ? 'Suspend this partner' : 'Re-activate this partner',
      'Reason',
    );
    if (reason == null || reason.trim().length < 3) return;
    await widget.run(
      () => _api.setStatus(id, active ? 'SUSPENDED' : 'ACTIVE', reason.trim()),
      active
          ? 'Partner suspended. Its keys are refused now.'
          : 'Partner active again.',
    );
  }

  Widget _section(String title, List<Widget> children, {Widget? action}) =>
      Padding(
        padding: const EdgeInsets.only(top: AbraSpacing.lg),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Row(
              children: <Widget>[
                Expanded(
                  child: Text(
                    title,
                    style: const TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 16,
                    ),
                  ),
                ),
                ?action,
              ],
            ),
            ...children,
          ],
        ),
      );

  @override
  Widget build(BuildContext context) {
    final p = widget.partner;
    final edit = widget.canEdit;
    return FutureBuilder<List<Object>>(
      future: _data,
      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return Center(child: Text(problemText(snapshot.error!)));
        }
        if (!snapshot.hasData) {
          return const Center(child: CircularProgressIndicator());
        }
        final keys = snapshot.data![0] as List<JsonMap>;
        final hooks = snapshot.data![1] as List<JsonMap>;
        final deliveries = snapshot.data![2] as List<JsonMap>;
        final wallet = snapshot.data![3] as List<JsonMap>;
        final monitoring = snapshot.data![4] as JsonMap;
        final byStatus = monitoring['byStatus'] is List
            ? monitoring['byStatus']! as List
            : const <Object?>[];
        return ListView(
          padding: const EdgeInsets.symmetric(horizontal: AbraSpacing.lg),
          children: <Widget>[
            Text(
              _s(p['companyName']),
              style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700),
            ),
            Text('${p['contactName']} · ${p['email']} · ${p['phone']}'),
            if (_s(p['useCase']).isNotEmpty)
              Text(
                _s(p['useCase']),
                style: const TextStyle(color: AbraColors.textSecondary),
              ),
            if (edit)
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton(
                  key: const Key('toggle-status'),
                  onPressed: _toggleStatus,
                  child: Text(
                    p['status'] == 'ACTIVE'
                        ? 'Suspend partner'
                        : 'Re-activate partner',
                  ),
                ),
              ),
            _section(
              'Wallet: ${rupeesText(_i(p['walletBalancePaise']))}',
              <Widget>[
                if (wallet.isEmpty) const Text('No money added yet.'),
                for (final w in wallet.take(10))
                  ListTile(
                    dense: true,
                    title: Text(
                      '${w['type'] == 'CREDIT'
                          ? 'Added'
                          : w['type'] == 'DEBIT'
                          ? 'Booking paid'
                          : 'Refund back'} ${rupeesText(_i(w['amountPaise']))}',
                    ),
                    subtitle: Text(
                      '${_s(w['reference'])} · ${_s(w['createdAt']).split('T').first}',
                    ),
                    trailing: Text(
                      'Balance ${rupeesText(_i(w['balanceAfterPaise']))}',
                    ),
                  ),
              ],
              action: edit
                  ? TextButton(
                      key: const Key('add-money'),
                      onPressed: _credit,
                      child: const Text('Add money'),
                    )
                  : null,
            ),
            _section(
              'API keys',
              <Widget>[
                if (keys.isEmpty) const Text('No keys yet.'),
                for (final k in keys)
                  ListTile(
                    dense: true,
                    title: Text('${k['name']} · ${k['keyId']}'),
                    subtitle: Text(
                      '${k['status']} · ${(k['scopes'] as List? ?? const <Object?>[]).join(', ')} · ending ${k['secretHint']}',
                    ),
                    trailing: edit && k['status'] == 'ACTIVE'
                        ? Wrap(
                            children: <Widget>[
                              TextButton(
                                onPressed: () => _rotate(_s(k['id'])),
                                child: const Text('Rotate'),
                              ),
                              TextButton(
                                onPressed: () => _revoke(_s(k['id'])),
                                child: const Text('Revoke'),
                              ),
                            ],
                          )
                        : null,
                  ),
              ],
              action: edit
                  ? TextButton(
                      key: const Key('new-key'),
                      onPressed: _issue,
                      child: const Text('New key'),
                    )
                  : null,
            ),
            _section(
              'Webhooks',
              <Widget>[
                if (hooks.isEmpty) const Text('No webhooks.'),
                for (final h in hooks)
                  ListTile(
                    dense: true,
                    title: Text(_s(h['url'])),
                    subtitle: Text(
                      (h['events'] as List? ?? const <Object?>[]).join(', '),
                    ),
                    trailing: edit
                        ? TextButton(
                            onPressed: () => widget.run(
                              () => _api.removeWebhook(_s(h['id'])),
                              'Webhook removed.',
                            ),
                            child: const Text('Remove'),
                          )
                        : null,
                  ),
                for (final d in deliveries)
                  ListTile(
                    dense: true,
                    title: Text('${d['eventType']} · ${d['status']}'),
                    subtitle: Text(
                      '${_i(d['attempts'])} tries${_s(d['lastError']).isEmpty ? '' : ' · ${d['lastError']}'}',
                    ),
                    trailing: edit && d['status'] == 'FAILED'
                        ? TextButton(
                            onPressed: () => widget.run(
                              () => _api.retryDelivery(_s(d['id'])),
                              'It will be sent again within 15 seconds.',
                            ),
                            child: const Text('Send again'),
                          )
                        : null,
                  ),
              ],
              action: edit
                  ? TextButton(
                      key: const Key('add-webhook'),
                      onPressed: _addWebhook,
                      child: const Text('Add webhook'),
                    )
                  : null,
            ),
            _section(
              'API calls, last 24 hours: ${_i(monitoring['total'])}',
              <Widget>[
                Wrap(
                  spacing: 8,
                  children: <Widget>[
                    for (final s in byStatus)
                      if (s is Map)
                        Chip(label: Text('${s['statusCode']}: ${s['count']}')),
                  ],
                ),
              ],
            ),
          ],
        );
      },
    );
  }
}

class _TextDialog extends StatefulWidget {
  const _TextDialog({required this.title, required this.label, this.hint});

  final String title;
  final String label;
  final String? hint;

  @override
  State<_TextDialog> createState() => _TextDialogState();
}

class _TextDialogState extends State<_TextDialog> {
  final _text = TextEditingController();

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.title),
    content: TextField(
      key: const Key('dialog-text'),
      controller: _text,
      autofocus: true,
      decoration: InputDecoration(
        labelText: widget.label,
        helperText: widget.hint,
      ),
    ),
    actions: <Widget>[
      TextButton(
        onPressed: () => Navigator.pop(context),
        child: const Text('Cancel'),
      ),
      FilledButton(
        key: const Key('dialog-ok'),
        onPressed: () => Navigator.pop(context, _text.text),
        child: const Text('OK'),
      ),
    ],
  );
}

class _PickDialog extends StatefulWidget {
  const _PickDialog({required this.title, required this.options});

  final String title;
  final List<String> options;

  @override
  State<_PickDialog> createState() => _PickDialogState();
}

class _PickDialogState extends State<_PickDialog> {
  late final Set<String> _picked = widget.options.toSet();

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.title),
    content: Column(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        for (final o in widget.options)
          CheckboxListTile(
            value: _picked.contains(o),
            title: Text(o),
            onChanged: (v) =>
                setState(() => v == true ? _picked.add(o) : _picked.remove(o)),
          ),
      ],
    ),
    actions: <Widget>[
      TextButton(
        onPressed: () => Navigator.pop(context),
        child: const Text('Cancel'),
      ),
      FilledButton(
        key: const Key('pick-ok'),
        onPressed: () => Navigator.pop(context, _picked.toList()),
        child: const Text('OK'),
      ),
    ],
  );
}

class _PartnerDialog extends StatefulWidget {
  const _PartnerDialog();

  @override
  State<_PartnerDialog> createState() => _PartnerDialogState();
}

class _PartnerDialogState extends State<_PartnerDialog> {
  final _fields = <String, TextEditingController>{
    'companyName': TextEditingController(),
    'contactName': TextEditingController(),
    'email': TextEditingController(),
    'phone': TextEditingController(),
    'useCase': TextEditingController(),
  };
  static const _labels = <String, String>{
    'companyName': 'Company name',
    'contactName': 'Contact person',
    'email': 'Email',
    'phone': 'Mobile (10 digits)',
    'useCase': 'How they will use the API',
  };

  @override
  void dispose() {
    for (final c in _fields.values) {
      c.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Add partner'),
    content: SizedBox(
      width: 420,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          for (final entry in _fields.entries)
            TextField(
              key: Key('field-${entry.key}'),
              controller: entry.value,
              decoration: InputDecoration(labelText: _labels[entry.key]),
            ),
        ],
      ),
    ),
    actions: <Widget>[
      TextButton(
        onPressed: () => Navigator.pop(context),
        child: const Text('Cancel'),
      ),
      FilledButton(
        key: const Key('save-partner'),
        onPressed: () => Navigator.pop(context, <String, Object?>{
          for (final entry in _fields.entries)
            entry.key: entry.value.text.trim(),
        }),
        child: const Text('Save'),
      ),
    ],
  );
}
