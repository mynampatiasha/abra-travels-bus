import 'dart:typed_data';

import 'package:flutter/material.dart';
import '../../shell/admin_refresh_provider.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';
import '../../l10n/admin_strings.dart';
import '../../core/browser_files.dart';

/// Driver rules (Abra admin side): the checklists drivers answer and the reports they send.
/// Talks to `admin/driver-rules` (Phase 9, driver_rules). Every change returns the whole rule set.
class DriverRulesApi {
  DriverRulesApi(this._client);
  final ApiClient _client;

  static const _base = 'admin/driver-rules';

  Map<String, dynamic> _set(Object? data) => (data as Map).cast<String, dynamic>();

  Future<Map<String, dynamic>> load() async => _set((await _client.get(_base)).data);

  Future<Map<String, dynamic>> addItem(Map<String, Object?> body) async =>
      _set((await _client.post('$_base/defaults/items', body: body)).data);

  Future<Map<String, dynamic>> saveItem(String kind, String id, Map<String, Object?> body) async =>
      _set((await _client.patch('$_base/defaults/items/$id?kind=$kind', body: body)).data);

  Future<Map<String, dynamic>> removeItem(String kind, String id) async =>
      _set((await _client.delete('$_base/defaults/items/$id?kind=$kind')).data);

  Future<Map<String, dynamic>> addReport(Map<String, Object?> body) async =>
      _set((await _client.post('$_base/defaults/reports', body: body)).data);

  Future<Map<String, dynamic>> removeReport(String id) async =>
      _set((await _client.delete('$_base/defaults/reports/$id')).data);

  Future<Map<String, dynamic>> addQuestion(String reportId, Map<String, Object?> body) async =>
      _set((await _client.post('$_base/defaults/reports/$reportId/questions', body: body)).data);

  Future<Map<String, dynamic>> removeQuestion(String reportId, String questionId) async =>
      _set((await _client.delete('$_base/defaults/reports/$reportId/questions/$questionId')).data);

  Future<void> bulkAction() => _client.post('$_base/push-minimum');

  Future<List<int>> export() => _client.getBytes('$_base/export');
}

final driverRulesApiProvider =
    Provider<DriverRulesApi>((ref) => DriverRulesApi(ref.watch(appDependenciesProvider).apiClient));

String _failure(Object e) {
  final f = e is AppException ? e.failure : null;
  if (f is ApiFailure && f.message.isNotEmpty) return f.message;
  return 'Something went wrong. Please try again.';
}

const _levelWords = <String, String>{'BLOCK': 'Blocks the trip', 'WARN': 'Warns only'};
const _scopeWords = <String, String>{'ALL': 'All trips', 'LONG': 'Long trips (8 h+)', 'SLEEPER': 'Sleeper buses', 'SEATER': 'Seater buses'};
const _typeWords = <String, String>{'yesno': 'Yes or no', 'choice': 'Choice', 'number': 'Number', 'auto': 'Automatic check'};
const _questionTypes = <String, String>{'text': 'Text', 'number': 'Number', 'yesno': 'Yes or no', 'choice': 'Choice', 'photo': 'Photo', 'file': 'File'};

class AdminDriverRulesPage extends ConsumerStatefulWidget {
  const AdminDriverRulesPage({super.key});

  @override
  ConsumerState<AdminDriverRulesPage> createState() => _State();
}

class _State extends ConsumerState<AdminDriverRulesPage> with SingleTickerProviderStateMixin {
  late final TabController _tabs = TabController(length: 3, vsync: this);
  Map<String, dynamic>? _rules;
  String? _loadError;
  bool _busy = false;

  DriverRulesApi get _api => ref.read(driverRulesApiProvider);

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _tabs.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loadError = null);
    try {
      final rules = await _api.load();
      if (mounted) setState(() => _rules = rules);
    } catch (e) {
      if (mounted) setState(() => _loadError = _failure(e));
    }
  }

  void _say(String text) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));

  Future<void> _run(Future<Map<String, dynamic>> Function() call, String done) async {
    setState(() => _busy = true);
    try {
      final rules = await call();
      if (mounted) setState(() => _rules = rules);
      _say(done);
    } catch (e) {
      _say(_failure(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  List<Map<String, dynamic>> _items(String kind) =>
      ((_rules?[kind] as List?) ?? const <Object?>[]).whereType<Map<dynamic, dynamic>>().map((m) => m.cast<String, dynamic>()).toList();

  Future<void> _export() async {
    try {
      final bytes = await _api.export();
      downloadBytesFile('driver-rules.csv', Uint8List.fromList(bytes), mimeType: 'text/csv');
      _say('Export downloaded.');
    } catch (e) {
      _say(_failure(e));
    }
  }

  Future<void> _bulk() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (d) => AlertDialog(
        title: const Text('Push the minimum to every operator?'),
        content: const Text('Every item marked with a lock is added to each operator list if it is missing, and put back to Must pass. Nothing else in their lists changes.'),
        actions: [
          TextButton(onPressed: () => Navigator.of(d).pop(false), child: const Text('Cancel')),
          FilledButton(key: const Key('confirm-bulk'), onPressed: () => Navigator.of(d).pop(true), child: const Text('Push')),
        ],
      ),
    );
    if (ok != true) return;
    setState(() => _busy = true);
    try {
      await _api.bulkAction();
      await _load();
      _say('The minimum was pushed to every operator.');
    } catch (e) {
      _say(_failure(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _addItem(String kind) async {
    final label = TextEditingController();
    final options = TextEditingController();
    var type = 'yesno';
    var level = 'BLOCK';
    var scope = 'ALL';
    var photo = false;
    final body = await showDialog<Map<String, Object?>>(
      context: context,
      builder: (d) => StatefulBuilder(
        builder: (context, setLocal) => AlertDialog(
          title: Text(kind == 'pre' ? 'Add a question before the trip' : 'Add a question after the trip'),
          content: SizedBox(
            width: 420,
            child: SingleChildScrollView(
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                TextField(key: const Key('new-item-label'), controller: label, decoration: const InputDecoration(labelText: 'Question', border: OutlineInputBorder())),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  key: const Key('new-item-type'),
                  initialValue: type,
                  decoration: const InputDecoration(labelText: 'Answer', border: OutlineInputBorder()),
                  items: [for (final e in _typeWords.entries.where((e) => e.key != 'auto')) DropdownMenuItem(value: e.key, child: Text(e.value))],
                  onChanged: (v) => setLocal(() => type = v ?? type),
                ),
                if (type == 'choice') ...[
                  const SizedBox(height: 10),
                  TextField(key: const Key('new-item-options'), controller: options, decoration: const InputDecoration(labelText: 'Choices, separated by commas (the last one is the bad answer)', border: OutlineInputBorder())),
                ],
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  key: const Key('new-item-level'),
                  initialValue: level,
                  decoration: const InputDecoration(labelText: 'If it fails', border: OutlineInputBorder()),
                  items: [for (final e in _levelWords.entries) DropdownMenuItem(value: e.key, child: Text(e.value))],
                  onChanged: (v) => setLocal(() => level = v ?? level),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: scope,
                  decoration: const InputDecoration(labelText: 'Applies to', border: OutlineInputBorder()),
                  items: [for (final e in _scopeWords.entries) DropdownMenuItem(value: e.key, child: Text(e.value))],
                  onChanged: (v) => setLocal(() => scope = v ?? scope),
                ),
                CheckboxListTile(contentPadding: EdgeInsets.zero, title: const Text('Ask for a photo'), value: photo, onChanged: (v) => setLocal(() => photo = v ?? false)),
              ]),
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(d).pop(), child: const Text('Cancel')),
            FilledButton(
              key: const Key('save-new-item'),
              onPressed: () {
                if (label.text.trim().isEmpty) return;
                final choices = options.text.split(',').map((e) => e.trim()).where((e) => e.isNotEmpty).toList();
                Navigator.of(d).pop(<String, Object?>{
                  'kind': kind,
                  'label': label.text.trim(),
                  'type': type,
                  'level': level,
                  'scope': scope,
                  'photo': photo,
                  if (type == 'choice' && choices.length > 1) ...{'opts': choices, 'bad': choices.last},
                  if (type == 'yesno') 'bad': 'No',
                });
              },
              child: const Text('Add'),
            ),
          ],
        ),
      ),
    );
    if (body != null) await _run(() => _api.addItem(body), 'Question added.');
  }

  Future<void> _addQuestion(String reportId) async {
    final label = TextEditingController();
    var type = 'text';
    var required = false;
    final body = await showDialog<Map<String, Object?>>(
      context: context,
      builder: (d) => StatefulBuilder(
        builder: (context, setLocal) => AlertDialog(
          title: const Text('Add this question'),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(key: const Key('new-question-label'), controller: label, decoration: const InputDecoration(labelText: 'Question', border: OutlineInputBorder())),
            const SizedBox(height: 10),
            DropdownButtonFormField<String>(
              initialValue: type,
              decoration: const InputDecoration(labelText: 'Answer', border: OutlineInputBorder()),
              items: [for (final e in _questionTypes.entries) DropdownMenuItem(value: e.key, child: Text(e.value))],
              onChanged: (v) => setLocal(() => type = v ?? type),
            ),
            CheckboxListTile(contentPadding: EdgeInsets.zero, title: const Text('The driver must answer'), value: required, onChanged: (v) => setLocal(() => required = v ?? false)),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.of(d).pop(), child: const Text('Cancel')),
            FilledButton(
              key: const Key('save-new-question'),
              onPressed: () {
                if (label.text.trim().isEmpty) return;
                Navigator.of(d).pop(<String, Object?>{'label': label.text.trim(), 'type': type, 'required': required});
              },
              child: const Text('Add this question'),
            ),
          ],
        ),
      ),
    );
    if (body != null) await _run(() => _api.addQuestion(reportId, body), 'Question added.');
  }

  Future<void> _addReport() async {
    final name = TextEditingController();
    var freq = 'EVENT';
    final body = await showDialog<Map<String, Object?>>(
      context: context,
      builder: (d) => StatefulBuilder(
        builder: (context, setLocal) => AlertDialog(
          title: const Text('Add a report'),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(key: const Key('new-report-name'), controller: name, decoration: const InputDecoration(labelText: 'Name', border: OutlineInputBorder())),
            const SizedBox(height: 10),
            DropdownButtonFormField<String>(
              initialValue: freq,
              decoration: const InputDecoration(labelText: 'When', border: OutlineInputBorder()),
              items: const [
                DropdownMenuItem(value: 'DAILY', child: Text('Every day')),
                DropdownMenuItem(value: 'WEEKLY', child: Text('Every week')),
                DropdownMenuItem(value: 'EVENT', child: Text('When it happens')),
              ],
              onChanged: (v) => setLocal(() => freq = v ?? freq),
            ),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.of(d).pop(), child: const Text('Cancel')),
            FilledButton(
              key: const Key('save-new-report'),
              onPressed: () {
                if (name.text.trim().isEmpty) return;
                Navigator.of(d).pop(<String, Object?>{'name': name.text.trim(), 'freq': freq});
              },
              child: const Text('Add'),
            ),
          ],
        ),
      ),
    );
    if (body != null) await _run(() => _api.addReport(body), 'Report added.');
  }

  Widget _itemRow(String kind, Map<String, dynamic> item, bool canManage) {
    final locked = item['locked'] == true;
    final id = '${item['id']}';
    return Card(
      key: Key('item-$kind-$id'),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        child: Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Flexible(child: Text('${item['label']}', style: const TextStyle(fontWeight: FontWeight.w700))),
                if (locked) const Padding(padding: EdgeInsets.only(left: 8), child: Tooltip(message: 'Abra minimum: cannot be turned off or removed', child: Icon(Icons.lock, size: 16, color: AbraColors.textSecondary))),
              ]),
              const SizedBox(height: 2),
              Text('${_typeWords['${item['type']}'] ?? item['type']} · ${_scopeWords['${item['scope']}'] ?? item['scope']}${item['photo'] == true ? ' · photo' : ''}', style: const TextStyle(color: AbraColors.textSecondary, fontSize: 12)),
            ]),
          ),
          SizedBox(
            width: 200,
            child: DropdownButtonFormField<String>(
              key: Key('level-$kind-$id'),
              initialValue: '${item['level']}',
              isExpanded: true,
              isDense: true,
              decoration: const InputDecoration(border: OutlineInputBorder(), isDense: true),
              items: [for (final e in _levelWords.entries) DropdownMenuItem(value: e.key, child: Text(e.value, style: const TextStyle(fontSize: 13)))],
              onChanged: (canManage && !_busy && !locked)
                  ? (v) {
                      if (v != null && v != item['level']) _run(() => _api.saveItem(kind, id, <String, Object?>{'level': v}), 'Saved.');
                    }
                  : null,
            ),
          ),
          const SizedBox(width: 8),
          Switch(
            key: Key('active-$kind-$id'),
            value: item['active'] == true,
            onChanged: (canManage && !_busy && !locked) ? (v) => _run(() => _api.saveItem(kind, id, <String, Object?>{'active': v}), 'Saved.') : null,
          ),
          if (canManage)
            IconButton(
              key: Key('remove-$kind-$id'),
              tooltip: locked ? 'Abra minimum cannot be removed' : 'Remove',
              icon: const Icon(Icons.delete_outline),
              onPressed: (locked || _busy) ? null : () => _run(() => _api.removeItem(kind, id), 'Removed.'),
            ),
        ]),
      ),
    );
  }

  Widget _checklist(String kind, bool canManage) {
    final items = _items(kind);
    return Padding(padding: const EdgeInsets.all(16), child: Column(children: [
      if (canManage)
        Align(
          alignment: Alignment.centerRight,
          child: FilledButton.icon(key: Key('add-$kind'), icon: const Icon(Icons.add), label: const Text('Add an item'), onPressed: _busy ? null : () => _addItem(kind)),
        ),
      for (final item in items) _itemRow(kind, item, canManage),
      if (items.isEmpty) const Padding(padding: EdgeInsets.all(24), child: Text('No questions yet.')),
    ]));
  }

  Widget _reports(bool canManage) {
    final reports = _items('reports');
    return Padding(padding: const EdgeInsets.all(16), child: Column(children: [
      if (canManage)
        Align(
          alignment: Alignment.centerRight,
          child: FilledButton.icon(key: const Key('add-report'), icon: const Icon(Icons.add), label: const Text('Add a report'), onPressed: _busy ? null : _addReport),
        ),
      for (final r in reports)
        Card(
          key: Key('report-type-${r['id']}'),
          child: ExpansionTile(
            title: Text('${r['name']}', style: const TextStyle(fontWeight: FontWeight.w700)),
            subtitle: Text(r['freq'] == 'DAILY' ? 'Every day' : r['freq'] == 'WEEKLY' ? 'Every week' : 'When it happens'),
            children: [
              for (final q in ((r['fields'] as List?) ?? const <Object?>[]).whereType<Map<dynamic, dynamic>>().map((m) => m.cast<String, dynamic>()))
                ListTile(
                  dense: true,
                  title: Text('${q['label']}${q['required'] == true ? ' *' : ''}'),
                  subtitle: Text(q['type'] == 'auto' ? 'Filled in by the system' : '${_questionTypes['${q['type']}'] ?? q['type']}'),
                  trailing: (canManage && q['type'] != 'auto')
                      ? IconButton(
                          key: Key('remove-question-${r['id']}-${q['id']}'),
                          icon: const Icon(Icons.delete_outline, size: 18),
                          onPressed: _busy ? null : () => _run(() => _api.removeQuestion('${r['id']}', '${q['id']}'), 'Removed.'),
                        )
                      : null,
                ),
              if (canManage)
                Padding(
                  padding: const EdgeInsets.all(8),
                  child: Row(children: [
                    OutlinedButton(key: Key('add-question-${r['id']}'), onPressed: _busy ? null : () => _addQuestion('${r['id']}'), child: const Text('Add this question')),
                    const SizedBox(width: 8),
                    TextButton(key: Key('remove-report-${r['id']}'), onPressed: _busy ? null : () => _run(() => _api.removeReport('${r['id']}'), 'Report removed.'), child: const Text('Remove this report')),
                  ]),
                ),
            ],
          ),
        ),
    ]));
  }

  @override
  Widget build(BuildContext context) {
    final access = ref.watch(accessProvider);
    final canManage = access.can(PermissionKeys.driverRulesManage);
    final canExport = access.can(PermissionKeys.driverRulesExport);
    return AdminPageRefreshHook(
      onRefresh: _load,
      child: SingleChildScrollView(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 24, 24, 8),
          child: Row(children: [
            Expanded(
              child: Text(
                AbraLocalizations.of(context).text(AdminStrings.drvRulesPageSubtitle),
                style: const TextStyle(color: AbraColors.textSecondary),
              ),
            ),
            if (canExport) OutlinedButton.icon(key: const Key('export-csv'), icon: const Icon(Icons.download, size: 18), label: const Text('Export CSV'), onPressed: _export),
            if (canManage) ...[
              const SizedBox(width: 8),
              FilledButton(key: const Key('bulk-action'), onPressed: _busy ? null : _bulk, child: const Text('Push the minimum to every operator')),
            ],
          ]),
        ),
        TabBar(
          controller: _tabs,
          labelColor: AbraColors.navy,
          tabs: const [Tab(text: 'Before the trip'), Tab(text: 'After the trip'), Tab(text: 'Reports')],
        ),
        if (_loadError != null)
          Padding(
            padding: const EdgeInsets.all(24),
            child: Row(children: [Expanded(child: Text(_loadError!)), TextButton(onPressed: _load, child: const Text('Try again'))]),
          )
        else if (_rules == null)
          const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()))
        else
          ListenableBuilder(
            listenable: _tabs,
            builder: (context, _) => switch (_tabs.index) {
              0 => _checklist('pre', canManage),
              1 => _checklist('end', canManage),
              _ => _reports(canManage),
            },
          ),
      ]),
    ));
  }
}
