import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';

/// One role as `GET client/roles` answers it.
@immutable
class OperatorRole {
  const OperatorRole({
    required this.key,
    required this.name,
    required this.isSystemRole,
    required this.editable,
    required this.levels,
    required this.extraPermissionKeys,
    required this.holders,
  });

  factory OperatorRole.fromJson(JsonMap json) => OperatorRole(
    key: '${json['key']}',
    name: '${json['name'] ?? json['key']}',
    isSystemRole: json['isSystemRole'] == true,
    editable: json['editable'] == true,
    levels: <String, String>{
      if (json['levels'] is Map)
        for (final entry in (json['levels'] as Map).entries) '${entry.key}': '${entry.value}',
    },
    extraPermissionKeys: <String>[
      if (json['extraPermissionKeys'] is List)
        for (final key in json['extraPermissionKeys'] as List<Object?>) '$key',
    ],
    holders: (json['holders'] as num?)?.toInt(),
  );

  final String key;
  final String name;
  final bool isSystemRole;
  final bool editable;
  final Map<String, String> levels;
  final List<String> extraPermissionKeys;
  final int? holders;
}

@immutable
class OperatorRolesData {
  const OperatorRolesData({required this.pages, required this.roles, required this.extraKeys});

  factory OperatorRolesData.fromJson(JsonMap json) => OperatorRolesData(
    pages: <({String id, String title})>[
      if (json['pages'] is List)
        for (final page in json['pages'] as List<Object?>)
          if (page is Map) (id: '${page['id']}', title: '${page['title']}'),
    ],
    roles: <OperatorRole>[
      if (json['roles'] is List)
        for (final role in json['roles'] as List<Object?>)
          if (role is Map) OperatorRole.fromJson(asJsonMap(role)),
    ],
    extraKeys: <({String key, String name})>[
      if (json['extraKeys'] is List)
        for (final item in json['extraKeys'] as List<Object?>)
          if (item is Map) (key: '${item['key']}', name: '${item['name'] ?? item['key']}'),
    ],
  );

  final List<({String id, String title})> pages;
  final List<OperatorRole> roles;
  final List<({String key, String name})> extraKeys;
}

final operatorRolesProvider = FutureProvider.autoDispose<OperatorRolesData>((ref) async {
  final client = ref.watch(appDependenciesProvider).apiClient;
  return (await client.get('client/roles')).decodeObject(OperatorRolesData.fromJson);
});

const _levels = <String, String>{'NONE': 'None', 'VIEW': 'View', 'EDIT': 'Edit', 'FULL': 'Edit and delete'};

/// The system roles a person can be moved to when their role is deleted.
const _reassignableSystemRoles = <String>['OPERATOR_MANAGER', 'BOOKING_STAFF', 'ACCOUNT_STAFF'];

String _errorText(Object error) {
  if (error is AppException && error.failure is ApiFailure) return (error.failure as ApiFailure).message;
  return 'That did not work. Try again.';
}

/// Staff > Roles: the system roles (read-only) and the company's own roles, whose level on every
/// page the owner changes here. The server keeps every role inside what the owner may give.
class OperatorRolesPanel extends ConsumerStatefulWidget {
  const OperatorRolesPanel({super.key, this.onChanged});

  /// Told after a role was added, renamed or deleted (the user forms reload their role list).
  final VoidCallback? onChanged;

  @override
  ConsumerState<OperatorRolesPanel> createState() => _OperatorRolesPanelState();
}

class _OperatorRolesPanelState extends ConsumerState<OperatorRolesPanel> {
  bool _busy = false;

  Future<void> _run(Future<void> Function() action, {String? done}) async {
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _busy = true);
    try {
      await action();
      ref.invalidate(operatorRolesProvider);
      widget.onChanged?.call();
      if (done != null) messenger.showSnackBar(SnackBar(content: Text(done)));
    } on Object catch (error) {
      messenger.showSnackBar(SnackBar(content: Text(_errorText(error)), backgroundColor: AbraColors.danger));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  ApiClient get _api => ref.read(appDependenciesProvider).apiClient;

  Future<String?> _askName({required String title, String initial = ''}) async {
    final result = await showDialog<String>(
      context: context,
      builder: (_) => _RoleNameDialog(title: title, initial: initial),
    );
    return result == null || result.length < 2 ? null : result;
  }

  Future<void> _add(OperatorRolesData data) async {
    final name = await _askName(title: 'Add a role');
    if (name == null) return;
    await _run(() => _api.post('client/roles', body: <String, Object?>{'name': name}), done: 'Role added. Set what it may do below.');
  }

  Future<void> _rename(OperatorRole role) async {
    final name = await _askName(title: 'Rename role', initial: role.name);
    if (name == null || name == role.name) return;
    await _run(() => _api.patch('client/roles/${role.key}', body: <String, Object?>{'name': name}), done: 'Role renamed.');
  }

  Future<void> _morePermissions(OperatorRolesData data, OperatorRole role) async {
    final chosen = <String>{...role.extraPermissionKeys};
    final save = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialog) => AlertDialog(
          title: Text('More permissions: ${role.name}'),
          content: SizedBox(
            width: 460,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  for (final extra in data.extraKeys)
                    CheckboxListTile(
                      key: Key('extra-${extra.key}'),
                      dense: true,
                      value: chosen.contains(extra.key),
                      title: Text(extra.name),
                      subtitle: Text(extra.key, style: const TextStyle(fontSize: 11)),
                      onChanged: (on) => setDialog(() => on == true ? chosen.add(extra.key) : chosen.remove(extra.key)),
                    ),
                ],
              ),
            ),
          ),
          actions: <Widget>[
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(key: const Key('extra-save'), onPressed: () => Navigator.pop(ctx, true), child: const Text('Save')),
          ],
        ),
      ),
    );
    if (save != true) return;
    await _run(
      () => _api.put('client/roles/${role.key}', body: <String, Object?>{'extraPermissionKeys': chosen.toList()..sort()}),
      done: 'Permissions saved. Holders get them on their next sign-in refresh.',
    );
  }

  Future<void> _delete(OperatorRolesData data, OperatorRole role) async {
    final holders = role.holders ?? 0;
    final targets = <OperatorRole>[
      for (final other in data.roles)
        if (other.key != role.key && (other.editable || _reassignableSystemRoles.contains(other.key))) other,
    ];
    String? target = holders > 0 && targets.isNotEmpty ? targets.first.key : null;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialog) => AlertDialog(
          title: Text('Delete ${role.name}?'),
          content: SizedBox(
            width: 420,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                if (holders == 0)
                  const Text('Nobody has this role. It is removed for good.')
                else ...<Widget>[
                  Text('$holders person(s) have this role. Give them another role first:'),
                  const SizedBox(height: AbraSpacing.sm),
                  DropdownButtonFormField<String>(
                    key: const Key('reassign-role'),
                    initialValue: target,
                    items: <DropdownMenuItem<String>>[
                      for (final other in targets) DropdownMenuItem<String>(value: other.key, child: Text(other.name)),
                    ],
                    onChanged: (value) => setDialog(() => target = value),
                  ),
                ],
              ],
            ),
          ),
          actions: <Widget>[
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Keep role')),
            FilledButton(
              key: const Key('role-delete-confirm'),
              style: FilledButton.styleFrom(backgroundColor: AbraColors.danger),
              onPressed: holders > 0 && target == null ? null : () => Navigator.pop(ctx, true),
              child: Text(holders > 0 ? 'Move them and delete' : 'Delete role'),
            ),
          ],
        ),
      ),
    );
    if (confirmed != true) return;
    await _run(
      () => _api.delete('client/roles/${role.key}', body: <String, Object?>{'reassignToRoleKey': ?target}),
      done: 'Role deleted.',
    );
  }

  Future<void> _setLevel(OperatorRole role, String pageId, String level) => _run(
    () => _api.put('client/roles/${role.key}/pages/$pageId', body: <String, Object?>{'level': level}),
  );

  Widget _chip(String level) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
    decoration: BoxDecoration(color: AbraColors.lightGray, borderRadius: BorderRadius.circular(4)),
    child: Text(_levels[level] ?? level, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700)),
  );

  @override
  Widget build(BuildContext context) {
    final access = ref.watch(accessProvider);
    final canManage = access.can(PermissionKeys.rolesManage);
    final value = ref.watch(operatorRolesProvider);
    return value.when(
      loading: () => const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())),
      error: (error, _) => Padding(
        padding: const EdgeInsets.all(AbraSpacing.xl),
        child: Column(
          children: <Widget>[
            const Text('The roles could not be loaded.', style: TextStyle(fontWeight: FontWeight.w700)),
            TextButton(onPressed: () => ref.invalidate(operatorRolesProvider), child: const Text('Try again')),
          ],
        ),
      ),
      data: (data) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              const Expanded(
                child: Text(
                  'Owner, Manager, Booking staff and Accounts are Abra roles and cannot be changed here. '
                  "Add your company's own roles and choose what each may do on every page. A role can "
                  'never do more than the Owner role.',
                ),
              ),
              if (canManage)
                FilledButton.icon(
                  key: const Key('add-role'),
                  onPressed: _busy ? null : () => _add(data),
                  icon: const Icon(Icons.add, size: 16),
                  label: const Text('Add role'),
                ),
            ],
          ),
          const SizedBox(height: AbraSpacing.md),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: DataTable(
              headingRowHeight: 64,
              columns: <DataColumn>[
                const DataColumn(label: Text('Area / Page', style: TextStyle(fontWeight: FontWeight.w700))),
                for (final role in data.roles)
                  DataColumn(
                    label: Row(
                      children: <Widget>[
                        Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: <Widget>[
                            Text(role.name, style: const TextStyle(fontWeight: FontWeight.w700)),
                            Text(
                              role.editable ? '${role.holders ?? 0} people' : 'System role',
                              style: const TextStyle(fontSize: 11, color: AbraColors.textSecondary),
                            ),
                          ],
                        ),
                        if (role.editable && canManage)
                          PopupMenuButton<String>(
                            key: Key('role-menu-${role.key}'),
                            tooltip: 'Role actions',
                            onSelected: (choice) {
                              switch (choice) {
                                case 'rename':
                                  unawaited(_rename(role));
                                case 'more':
                                  unawaited(_morePermissions(data, role));
                                case 'delete':
                                  unawaited(_delete(data, role));
                              }
                            },
                            itemBuilder: (_) => const <PopupMenuEntry<String>>[
                              PopupMenuItem<String>(value: 'rename', child: Text('Rename')),
                              PopupMenuItem<String>(value: 'more', child: Text('More permissions')),
                              PopupMenuItem<String>(value: 'delete', child: Text('Delete')),
                            ],
                          ),
                      ],
                    ),
                  ),
              ],
              rows: <DataRow>[
                for (final page in data.pages)
                  DataRow(
                    cells: <DataCell>[
                      DataCell(Text(page.title)),
                      for (final role in data.roles)
                        DataCell(
                          role.editable && canManage
                              ? DropdownButton<String>(
                                  key: Key('level-${role.key}-${page.id}'),
                                  value: role.levels[page.id] ?? 'NONE',
                                  underline: const SizedBox.shrink(),
                                  items: <DropdownMenuItem<String>>[
                                    for (final entry in _levels.entries)
                                      DropdownMenuItem<String>(value: entry.key, child: Text(entry.value)),
                                  ],
                                  onChanged: _busy
                                      ? null
                                      : (level) {
                                          if (level != null && level != role.levels[page.id]) {
                                            unawaited(_setLevel(role, page.id, level));
                                          }
                                        },
                                )
                              : _chip(role.levels[page.id] ?? 'NONE'),
                        ),
                    ],
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Asks for a role name; owns its text controller so it lives as long as the dialog.
class _RoleNameDialog extends StatefulWidget {
  const _RoleNameDialog({required this.title, required this.initial});

  final String title;
  final String initial;

  @override
  State<_RoleNameDialog> createState() => _RoleNameDialogState();
}

class _RoleNameDialogState extends State<_RoleNameDialog> {
  late final TextEditingController _name = TextEditingController(text: widget.initial);

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.title),
    content: TextField(
      key: const Key('role-name'),
      controller: _name,
      autofocus: true,
      maxLength: 80,
      decoration: const InputDecoration(labelText: 'Role name'),
    ),
    actions: <Widget>[
      TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
      FilledButton(
        key: const Key('role-name-save'),
        onPressed: () => Navigator.pop(context, _name.text.trim()),
        child: const Text('Save'),
      ),
    ],
  );
}
