import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';
import '../dashboard/insights_api.dart' show problemText;

/// Staff and roles (master plan D.35): the Permission matrix tab (GET /access-matrix) and the
/// Sessions tab (GET /admin/staff/sessions). The server checks every change again.

const Map<String, String> _levelNames = <String, String>{
  'NONE': 'None',
  'VIEW': 'View',
  'EDIT': 'Edit',
  'FULL': 'Edit + Delete',
};

class AccessMatrixTab extends ConsumerStatefulWidget {
  const AccessMatrixTab({super.key});

  @override
  ConsumerState<AccessMatrixTab> createState() => _AccessMatrixTabState();
}

class _AccessMatrixTabState extends ConsumerState<AccessMatrixTab> {
  late Future<JsonMap> _future = _load();
  bool _busy = false;

  Future<JsonMap> _load() async =>
      (await ref
              .read(appDependenciesProvider)
              .apiClient
              .get(
                'access-matrix',
                query: const <String, Object?>{'audience': 'ADMIN'},
              ))
          .decodeObject((JsonMap json) => json);

  void _reload() => setState(() => _future = _load());

  Future<void> _call(Future<void> Function() call, String done) async {
    setState(() => _busy = true);
    try {
      await call();
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(done)));
      }
      _reload();
    } on Object catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(problemText(error))));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _addRole(List<JsonMap> roles) async {
    final name = TextEditingController();
    String? copyFrom;
    final ok = await showDialog<bool>(
      context: context,
      builder: (dialog) => StatefulBuilder(
        builder: (context, setInner) => AlertDialog(
          title: const Text('Add role'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              TextField(
                key: const Key('role-name'),
                controller: name,
                decoration: const InputDecoration(labelText: 'Role name'),
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String?>(
                initialValue: copyFrom,
                decoration: const InputDecoration(
                  labelText: 'Start with the access of',
                ),
                items: <DropdownMenuItem<String?>>[
                  const DropdownMenuItem<String?>(child: Text('No access')),
                  for (final r in roles)
                    DropdownMenuItem<String?>(
                      value: '${r['key']}',
                      child: Text('${r['name']}'),
                    ),
                ],
                onChanged: (value) => setInner(() => copyFrom = value),
              ),
            ],
          ),
          actions: <Widget>[
            TextButton(
              onPressed: () => Navigator.of(dialog).pop(false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              key: const Key('role-save'),
              onPressed: () => Navigator.of(dialog).pop(true),
              child: const Text('Add role'),
            ),
          ],
        ),
      ),
    );
    final text = name.text.trim();
    if (ok ?? false) {
      await _call(
        () => ref
            .read(appDependenciesProvider)
            .apiClient
            .post(
              'access-matrix/roles',
              body: <String, Object?>{
                'audience': 'ADMIN',
                'name': text,
                'copyFromRoleKey': ?copyFrom,
              },
            ),
        'Role added.',
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final canEdit = ref.read(accessProvider).can(PermissionKeys.rolesManage);
    return FutureBuilder<JsonMap>(
      future: _future,
      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Text(problemText(snapshot.error!)),
                TextButton(onPressed: _reload, child: const Text('Try again')),
              ],
            ),
          );
        }
        if (!snapshot.hasData) {
          return const Center(child: CircularProgressIndicator());
        }
        final data = snapshot.data!;
        final pages = <JsonMap>[
          for (final p in data['pages'] as List? ?? const <Object?>[])
            if (p is Map) asJsonMap(p),
        ];
        final roles = <JsonMap>[
          for (final r in data['roles'] as List? ?? const <Object?>[])
            if (r is Map) asJsonMap(r),
        ];
        final client = ref.read(appDependenciesProvider).apiClient;
        return Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Wrap(
                spacing: 12,
                runSpacing: 8,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: <Widget>[
                  const Text(
                    'What each role may do on each page. Super Admin always has full access.',
                    style: TextStyle(color: AbraColors.textSecondary),
                  ),
                  if (canEdit)
                    for (final r in roles.where((r) => r['locked'] != true))
                      DropdownButton<String>(
                        key: Key('set-all-${r['key']}'),
                        hint: Text('Set every area for ${r['name']}'),
                        items: <DropdownMenuItem<String>>[
                          for (final e in _levelNames.entries)
                            DropdownMenuItem<String>(
                              value: e.key,
                              child: Text(e.value),
                            ),
                        ],
                        onChanged: _busy
                            ? null
                            : (level) => _call(
                                () => client.put(
                                  'access-matrix/roles/${r['key']}',
                                  body: <String, Object?>{'level': level},
                                ),
                                '${r['name']}: every area set to ${_levelNames[level]}.',
                              ),
                      ),
                  if (canEdit)
                    FilledButton.icon(
                      key: const Key('add-role'),
                      onPressed: _busy ? null : () => _addRole(roles),
                      icon: const Icon(Icons.add, size: 18),
                      label: const Text('Add role'),
                    ),
                ],
              ),
              const SizedBox(height: 12),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: DataTable(
                  columns: <DataColumn>[
                    const DataColumn(label: Text('Area')),
                    for (final r in roles)
                      DataColumn(label: Text('${r['name']}')),
                  ],
                  rows: <DataRow>[
                    for (final p in pages)
                      DataRow(
                        cells: <DataCell>[
                          DataCell(Text('${p['title']}')),
                          for (final r in roles)
                            DataCell(() {
                              final levels = r['levels'] is Map
                                  ? asJsonMap(r['levels']! as Map)
                                  : const <String, Object?>{};
                              final level = '${levels[p['id']] ?? 'NONE'}';
                              if (!canEdit || r['locked'] == true) {
                                return Text(_levelNames[level] ?? level);
                              }
                              return DropdownButton<String>(
                                key: Key('cell-${r['key']}-${p['id']}'),
                                value: _levelNames.containsKey(level)
                                    ? level
                                    : null,
                                underline: const SizedBox.shrink(),
                                items: <DropdownMenuItem<String>>[
                                  for (final e in _levelNames.entries)
                                    DropdownMenuItem<String>(
                                      value: e.key,
                                      child: Text(e.value),
                                    ),
                                ],
                                onChanged: _busy
                                    ? null
                                    : (value) => _call(
                                        () => client.put(
                                          'access-matrix/roles/${r['key']}/pages/${p['id']}',
                                          body: <String, Object?>{
                                            'level': value,
                                          },
                                        ),
                                        '${r['name']}: ${p['title']} set to ${_levelNames[value]}.',
                                      ),
                              );
                            }()),
                        ],
                      ),
                  ],
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class StaffSessionsTab extends ConsumerStatefulWidget {
  const StaffSessionsTab({super.key});

  @override
  ConsumerState<StaffSessionsTab> createState() => _StaffSessionsTabState();
}

class _StaffSessionsTabState extends ConsumerState<StaffSessionsTab> {
  late Future<List<JsonMap>> _future = _load();

  Future<List<JsonMap>> _load() async =>
      (await ref
              .read(appDependenciesProvider)
              .apiClient
              .get('admin/staff/sessions'))
          .decodeList((JsonMap json) => json);

  Future<void> _signOut(JsonMap s) async {
    try {
      await ref
          .read(appDependenciesProvider)
          .apiClient
          .delete('admin/staff/sessions/${s['id']}');
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('${s['person']} signed out on ${s['device']}.'),
          ),
        );
      }
      setState(() => _future = _load());
    } on Object catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(problemText(error))));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final canEdit = ref.read(accessProvider).can(PermissionKeys.usersUpdate);
    return FutureBuilder<List<JsonMap>>(
      future: _future,
      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return Center(child: Text(problemText(snapshot.error!)));
        }
        if (!snapshot.hasData) {
          return const Center(child: CircularProgressIndicator());
        }
        final rows = snapshot.data!;
        if (rows.isEmpty) {
          return const Center(child: Text('No staff member is signed in.'));
        }
        return Padding(
          padding: const EdgeInsets.all(16),
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: DataTable(
              columns: const <DataColumn>[
                DataColumn(label: Text('Person')),
                DataColumn(label: Text('Device')),
                DataColumn(label: Text('IP address')),
                DataColumn(label: Text('Signed in')),
                DataColumn(label: Text('')),
              ],
              rows: <DataRow>[
                for (final s in rows)
                  DataRow(
                    cells: <DataCell>[
                      DataCell(Text('${s['person']}\n${s['email']}')),
                      DataCell(Text('${s['device']}')),
                      DataCell(Text('${s['ip']}')),
                      DataCell(Text(_when('${s['signedInAt']}'))),
                      DataCell(
                        canEdit
                            ? TextButton(
                                key: Key('signout-${s['id']}'),
                                onPressed: () => _signOut(s),
                                child: const Text('Sign out'),
                              )
                            : const SizedBox.shrink(),
                      ),
                    ],
                  ),
              ],
            ),
          ),
        );
      },
    );
  }

  static String _when(String iso) {
    final at = DateTime.tryParse(iso)?.toLocal();
    if (at == null) return '';
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(at.day)}/${two(at.month)}/${at.year} ${two(at.hour)}:${two(at.minute)}';
  }
}
