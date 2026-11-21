import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';
import '../../core/browser_files.dart';
import '../dashboard/insights_api.dart';

/// Popular routes (master plan D.28): the routes shown on the website home and the customer app,
/// in order. The numbers (bookings in 30 days, buses this week, fare from) are counted live by the
/// backend. Changing the list needs content.manage; the server checks again.
class AdminPopularRoutesPage extends ConsumerStatefulWidget {
  const AdminPopularRoutesPage({super.key});

  @override
  ConsumerState<AdminPopularRoutesPage> createState() =>
      _AdminPopularRoutesPageState();
}

class _AdminPopularRoutesPageState
    extends ConsumerState<AdminPopularRoutesPage> {
  late Future<List<PopularRouteItem>> _future = ref
      .read(insightsApiProvider)
      .popularRoutes();
  bool _busy = false;

  bool get _canEdit =>
      ref.read(accessProvider).can(PermissionKeys.contentManage);

  void _reload() =>
      setState(() => _future = ref.read(insightsApiProvider).popularRoutes());

  void _say(String text, {SnackBarAction? action}) =>
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(text), action: action));

  Future<void> _run(
    Future<void> Function() call,
    String done, {
    SnackBarAction? undo,
  }) async {
    setState(() => _busy = true);
    try {
      await call();
      if (mounted) _say(done, action: undo);
      _reload();
    } on Object catch (error) {
      if (mounted) _say(problemText(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _add() async {
    final api = ref.read(insightsApiProvider);
    List<JsonMap> choices;
    try {
      choices = await api.popularCandidates();
    } on Object catch (error) {
      if (mounted) _say(problemText(error));
      return;
    }
    if (!mounted) return;
    if (choices.isEmpty) {
      _say(
        'Every route with an active route in the catalogue is already on the list.',
      );
      return;
    }
    final slug = await showDialog<String>(
      context: context,
      builder: (_) => _AddDialog(choices: choices),
    );
    if (slug != null) {
      await _run(
        () => api.addPopular(slug),
        'Route added to the end of the list.',
      );
    }
  }

  Future<void> _move(List<PopularRouteItem> rows, int index, int by) async {
    final ids = rows.map((r) => r.id).toList();
    final target = index + by;
    if (target < 0 || target >= ids.length) return;
    final moved = ids.removeAt(index);
    ids.insert(target, moved);
    await _run(
      () => ref.read(insightsApiProvider).reorderPopular(ids),
      'Order saved.',
    );
  }

  Future<void> _delete(PopularRouteItem row) async {
    final api = ref.read(insightsApiProvider);
    final ok = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: Text('Delete ${row.route}?'),
        content: const Text(
          'It is taken off the website and the customer app. You can undo this.',
        ),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(dialog).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            key: const Key('confirm-delete'),
            onPressed: () => Navigator.of(dialog).pop(true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (!(ok ?? false)) return;
    await _run(
      () => api.deletePopular(row.id),
      '${row.route} deleted.',
      undo: SnackBarAction(
        label: 'Undo',
        onPressed: () =>
            _run(() => api.restorePopular(row.id), '${row.route} is back.'),
      ),
    );
  }

  Future<void> _export() async {
    try {
      downloadBytesFile(
        'popular-routes.csv',
        await ref.read(insightsApiProvider).popularCsv(),
        mimeType: 'text/csv',
      );
    } on Object catch (error) {
      if (mounted) _say(problemText(error));
    }
  }

  void _view(PopularRouteItem row) => showDialog<void>(
    context: context,
    builder: (dialog) => AlertDialog(
      title: Text(row.route),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text('Order: ${row.order}'),
          Text('Shown: ${row.shown ? 'Yes' : 'No'}'),
          Text('Bookings (30 d): ${row.bookings30d}'),
          Text('Buses this week: ${row.busesThisWeek}'),
          Text(
            'Fare from: ${row.minFarePaise == null ? '-' : rupeesText(row.minFarePaise!)}',
          ),
          const SizedBox(height: 8),
          const Text(
            'Searches are not counted yet.',
            style: TextStyle(color: AbraColors.textSecondary),
          ),
        ],
      ),
      actions: <Widget>[
        TextButton(
          onPressed: () => Navigator.of(dialog).pop(),
          child: const Text('Close'),
        ),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final canEdit = _canEdit;
    return Scaffold(
      backgroundColor: const Color(0xFFF3F5F7),
      body: ListView(
        padding: const EdgeInsets.all(AbraSpacing.xl),
        children: <Widget>[
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 12,
            runSpacing: 12,
            children: <Widget>[
              const Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    'Popular routes',
                    style: TextStyle(
                      fontSize: 26,
                      fontWeight: FontWeight.w800,
                      color: AbraColors.navy,
                    ),
                  ),
                  SizedBox(height: 4),
                  Text(
                    'Shown on the website home and in the customer app, in this order.',
                    style: TextStyle(color: AbraColors.textSecondary),
                  ),
                ],
              ),
              Wrap(
                spacing: 8,
                children: <Widget>[
                  OutlinedButton.icon(
                    key: const Key('popular-export'),
                    onPressed: _export,
                    icon: const Icon(Icons.download, size: 18),
                    label: const Text('Export CSV'),
                  ),
                  if (canEdit)
                    FilledButton.icon(
                      key: const Key('popular-add'),
                      onPressed: _busy ? null : _add,
                      icon: const Icon(Icons.add, size: 18),
                      label: const Text('Add route'),
                    ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 16),
          FutureBuilder<List<PopularRouteItem>>(
            future: _future,
            builder: (context, snapshot) {
              if (snapshot.hasError) {
                return Column(
                  children: <Widget>[
                    Text(problemText(snapshot.error!)),
                    const SizedBox(height: 8),
                    FilledButton(
                      onPressed: _reload,
                      child: const Text('Try again'),
                    ),
                  ],
                );
              }
              if (!snapshot.hasData) {
                return const Padding(
                  padding: EdgeInsets.all(40),
                  child: Center(child: CircularProgressIndicator()),
                );
              }
              final rows = snapshot.data!;
              if (rows.isEmpty) {
                return const Padding(
                  padding: EdgeInsets.all(24),
                  child: Text(
                    'No routes picked yet. Until you add some, the website shows the busiest routes of the week.',
                  ),
                );
              }
              return Column(
                children: <Widget>[
                  for (final (i, row) in rows.indexed)
                    Card(
                      key: Key('popular-${row.id}'),
                      child: ListTile(
                        leading: CircleAvatar(
                          radius: 14,
                          child: Text(
                            '${row.order}',
                            style: const TextStyle(fontSize: 12),
                          ),
                        ),
                        title: Text(
                          row.route,
                          style: TextStyle(
                            color: row.shown ? null : AbraColors.textSecondary,
                          ),
                        ),
                        subtitle: Text(
                          '${row.bookings30d} bookings (30 d) · ${row.busesThisWeek} buses this week'
                          '${row.minFarePaise == null ? '' : ' · from ${rupeesText(row.minFarePaise!)}'}'
                          '${row.shown ? '' : ' · Hidden'}',
                        ),
                        onTap: () => _view(row),
                        trailing: canEdit
                            ? Wrap(
                                children: <Widget>[
                                  IconButton(
                                    tooltip: 'Move up',
                                    onPressed: _busy || i == 0
                                        ? null
                                        : () => _move(rows, i, -1),
                                    icon: const Icon(Icons.arrow_upward),
                                  ),
                                  IconButton(
                                    tooltip: 'Move down',
                                    onPressed: _busy || i == rows.length - 1
                                        ? null
                                        : () => _move(rows, i, 1),
                                    icon: const Icon(Icons.arrow_downward),
                                  ),
                                  Switch(
                                    key: Key('shown-${row.id}'),
                                    value: row.shown,
                                    onChanged: _busy
                                        ? null
                                        : (_) => _run(
                                            () => ref
                                                .read(insightsApiProvider)
                                                .togglePopular(row.id),
                                            row.shown
                                                ? '${row.route} hidden.'
                                                : '${row.route} shown.',
                                          ),
                                  ),
                                  IconButton(
                                    key: Key('delete-${row.id}'),
                                    tooltip: 'Delete',
                                    onPressed: _busy
                                        ? null
                                        : () => _delete(row),
                                    icon: const Icon(Icons.delete_outline),
                                  ),
                                ],
                              )
                            : TextButton(
                                onPressed: () => _view(row),
                                child: const Text('View'),
                              ),
                      ),
                    ),
                ],
              );
            },
          ),
        ],
      ),
    );
  }
}

class _AddDialog extends StatefulWidget {
  const _AddDialog({required this.choices});

  final List<JsonMap> choices;

  @override
  State<_AddDialog> createState() => _AddDialogState();
}

class _AddDialogState extends State<_AddDialog> {
  late String _slug = '${widget.choices.first['slug']}';

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Add popular route'),
    content: DropdownButtonFormField<String>(
      key: const Key('popular-choice'),
      initialValue: _slug,
      decoration: const InputDecoration(
        labelText: 'Route',
        border: OutlineInputBorder(),
      ),
      items: <DropdownMenuItem<String>>[
        for (final c in widget.choices)
          DropdownMenuItem<String>(
            value: '${c['slug']}',
            child: Text(
              '${c['route']} (${c['busesThisWeek']} buses this week)',
            ),
          ),
      ],
      onChanged: (value) => setState(() => _slug = value ?? _slug),
    ),
    actions: <Widget>[
      TextButton(
        onPressed: () => Navigator.of(context).pop(),
        child: const Text('Cancel'),
      ),
      FilledButton(
        key: const Key('popular-add-confirm'),
        onPressed: () => Navigator.of(context).pop(_slug),
        child: const Text('Add'),
      ),
    ],
  );
}
