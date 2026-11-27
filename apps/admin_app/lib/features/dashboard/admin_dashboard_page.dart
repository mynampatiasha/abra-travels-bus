import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';
import '../../core/browser_files.dart';
import '../../routing/admin_routes.dart';
import 'insights_api.dart';

/// Dashboard (master plan D.1): number cards that open the records behind them, what needs
/// attention, bookings over time, booking status, top routes and operators, latest activity.
/// Every value comes from GET /admin/dashboard.
class AdminDashboardPage extends ConsumerStatefulWidget {
  const AdminDashboardPage({super.key});

  @override
  ConsumerState<AdminDashboardPage> createState() => _AdminDashboardPageState();
}

class _AdminDashboardPageState extends ConsumerState<AdminDashboardPage> {
  String _range = '7d';
  late final bool _allowed = ref
      .read(accessProvider)
      .can(PermissionKeys.bookingsRead);
  late Future<DashboardData> _future = _load();

  /// Roles without bookings.read still land here: a plain note, and no server call.
  Future<DashboardData> _load() => _allowed
      ? ref.read(insightsApiProvider).dashboard(_range)
      : Future<DashboardData>.error(_NoAccess());

  void _setRange(String range) => setState(() {
    _range = range;
    _future = _load();
  });

  Future<void> _export() async {
    try {
      final bytes = await ref.read(insightsApiProvider).dashboardCsv(_range);
      downloadBytesFile('dashboard-$_range.csv', bytes, mimeType: 'text/csv');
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
    final theme = Theme.of(context);
    return Scaffold(
      backgroundColor: const Color(0xFFF3F5F7),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(AbraSpacing.xl),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.end,
              spacing: AbraSpacing.md,
              runSpacing: AbraSpacing.md,
              children: <Widget>[
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      'Dashboard',
                      style: theme.textTheme.headlineMedium?.copyWith(
                        fontWeight: FontWeight.w800,
                        color: AbraColors.navy,
                      ),
                    ),
                    const SizedBox(height: AbraSpacing.xs),
                    Text(
                      'Everything that needs attention, and how sales are going.',
                      style: theme.textTheme.bodyMedium?.copyWith(
                        color: AbraColors.textSecondary,
                      ),
                    ),
                  ],
                ),
                Wrap(
                  spacing: AbraSpacing.sm,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: <Widget>[
                    for (final r in const <(String, String)>[
                      ('today', 'Today'),
                      ('7d', '7 days'),
                      ('30d', '30 days'),
                    ])
                      ChoiceChip(
                        key: Key('range-${r.$1}'),
                        label: Text(r.$2),
                        selected: _range == r.$1,
                        onSelected: (_) => _setRange(r.$1),
                      ),
                    OutlinedButton.icon(
                      key: const Key('dashboard-export'),
                      onPressed: _export,
                      icon: const Icon(Icons.download, size: 18),
                      label: const Text('Export'),
                    ),
                  ],
                ),
              ],
            ),
            const SizedBox(height: AbraSpacing.lg),
            FutureBuilder<DashboardData>(
              future: _future,
              builder: (context, snapshot) {
                if (snapshot.error is _NoAccess) {
                  return _Panel(child: Text('${snapshot.error}'));
                }
                if (snapshot.hasError) {
                  return _Panel(
                    child: Column(
                      children: <Widget>[
                        Text(problemText(snapshot.error!)),
                        const SizedBox(height: 12),
                        FilledButton(
                          onPressed: () => _setRange(_range),
                          child: const Text('Try again'),
                        ),
                      ],
                    ),
                  );
                }
                if (!snapshot.hasData) {
                  return const Padding(
                    padding: EdgeInsets.all(48),
                    child: Center(child: CircularProgressIndicator()),
                  );
                }
                return _Body(data: snapshot.data!);
              },
            ),
          ],
        ),
      ),
    );
  }
}

class _NoAccess implements Exception {
  @override
  String toString() =>
      'Your role does not include the dashboard numbers. Use the menu to open your pages.';
}

class _Body extends StatelessWidget {
  const _Body({required this.data});

  final DashboardData data;

  @override
  Widget build(BuildContext context) {
    final wide = MediaQuery.sizeOf(context).width > 1100;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        LayoutBuilder(
          builder: (context, box) {
            final columns = box.maxWidth > 1000
                ? 4
                : (box.maxWidth > 560 ? 2 : 1);
            final width = (box.maxWidth - (columns - 1) * 12) / columns;
            return Wrap(
              spacing: 12,
              runSpacing: 12,
              children: <Widget>[
                for (final card in data.cards)
                  SizedBox(
                    width: width,
                    child: _CardTile(card: card),
                  ),
              ],
            );
          },
        ),
        const SizedBox(height: 16),
        _Panel(
          title: 'Needs your attention',
          child: Column(
            children: <Widget>[
              for (final item in data.attention)
                ListTile(
                  key: Key('attention-${item.key}'),
                  dense: true,
                  leading: CircleAvatar(
                    radius: 14,
                    backgroundColor: item.count > 0
                        ? const Color(0xFFFEE2E2)
                        : const Color(0xFFE2E8F0),
                    child: Text(
                      '${item.count}',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: item.count > 0
                            ? const Color(0xFFB91C1C)
                            : AbraColors.textSecondary,
                      ),
                    ),
                  ),
                  title: Text(item.title),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => context.go(item.goTo),
                ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        Flex(
          direction: wide ? Axis.horizontal : Axis.vertical,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Flexible(
              // Narrow: stacked panels in a scrolling page must not flex (no height to share)
              flex: wide ? 1 : 0,
              child: _Panel(
                title: 'Bookings over time',
                child: _Bars(
                  points: data.byDay,
                  value: (p) => p.bookings,
                  label: (p) => '${p.bookings}',
                ),
              ),
            ),
            const SizedBox(width: 16, height: 16),
            Flexible(
              // Narrow: stacked panels in a scrolling page must not flex (no height to share)
              flex: wide ? 1 : 0,
              child: _Panel(
                title: 'Revenue and commission',
                child: _Bars(
                  points: data.byDay,
                  value: (p) => p.grossPaise,
                  label: (p) =>
                      '${rupeesText(p.grossPaise)} · ${rupeesText(p.commissionPaise)}',
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        _Panel(
          title: 'Booking status',
          child: data.status.isEmpty
              ? const Text('No bookings in this period.')
              : Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: <Widget>[
                    for (final s in data.status)
                      Chip(label: Text('${s['status']}: ${s['count']}')),
                  ],
                ),
        ),
        const SizedBox(height: 16),
        Flex(
          direction: wide ? Axis.horizontal : Axis.vertical,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Flexible(
              // Narrow: stacked panels in a scrolling page must not flex (no height to share)
              flex: wide ? 1 : 0,
              child: _Panel(
                title: 'Top routes by bookings',
                child: _Rows(
                  rows: data.topRoutes,
                  cells: (r) => <String>[
                    '${r['route']}',
                    '${r['bookings']} bookings',
                    rupeesText(r['grossPaise'] as num? ?? 0),
                  ],
                  onTap: (_) =>
                      context.go('${AdminRoutes.reports}?type=routes'),
                ),
              ),
            ),
            const SizedBox(width: 16, height: 16),
            Flexible(
              // Narrow: stacked panels in a scrolling page must not flex (no height to share)
              flex: wide ? 1 : 0,
              child: _Panel(
                title: 'Top operators by sales',
                child: _Rows(
                  rows: data.topOperators,
                  cells: (r) => <String>[
                    '${r['operator']}',
                    '${r['bookings']} bookings',
                    rupeesText(r['grossPaise'] as num? ?? 0),
                  ],
                  onTap: (_) =>
                      context.go('${AdminRoutes.reports}?type=operators'),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        _Panel(
          title: 'Latest activity',
          trailing: TextButton(
            onPressed: () => context.go(AdminRoutes.audit),
            child: const Text('View full audit log'),
          ),
          child: _Rows(
            rows: data.activity,
            cells: (a) => <String>[
              '${a['label']}',
              '${a['actor']}',
              _when('${a['at']}'),
            ],
          ),
        ),
      ],
    );
  }

  static String _when(String iso) {
    final at = DateTime.tryParse(iso)?.toLocal();
    if (at == null) {
      return '';
    }
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(at.day)}/${two(at.month)} ${two(at.hour)}:${two(at.minute)}';
  }
}

class _CardTile extends StatelessWidget {
  const _CardTile({required this.card});

  final NumberCard card;

  @override
  Widget build(BuildContext context) {
    final change = card.changePercent;
    return Material(
      color: Colors.white,
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        key: Key('card-${card.key}'),
        borderRadius: BorderRadius.circular(12),
        onTap: () => context.go(card.goTo),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Text(
                card.label,
                style: const TextStyle(color: AbraColors.textSecondary),
              ),
              const SizedBox(height: 6),
              Text(
                card.valueText,
                style: const TextStyle(
                  fontSize: 26,
                  fontWeight: FontWeight.w800,
                  color: AbraColors.navy,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                change == null
                    ? card.note
                    : '${change >= 0 ? '+' : ''}$change${card.unit == 'percent' ? ' pts' : '%'} vs previous · ${card.note}',
                style: TextStyle(
                  fontSize: 12,
                  color: change == null
                      ? AbraColors.textSecondary
                      : (change >= 0
                            ? const Color(0xFF15803D)
                            : const Color(0xFFB91C1C)),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// A simple bar per day; the label of each bar is its exact value.
class _Bars extends StatelessWidget {
  const _Bars({required this.points, required this.value, required this.label});

  final List<DayPoint> points;
  final num Function(DayPoint) value;
  final String Function(DayPoint) label;

  @override
  Widget build(BuildContext context) {
    if (points.isEmpty || points.every((p) => value(p) == 0)) {
      return const Text('No bookings in this period.');
    }
    final top = points.map(value).reduce((a, b) => a > b ? a : b);
    return SizedBox(
      height: 140,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: <Widget>[
          for (final p in points)
            Expanded(
              child: Tooltip(
                message: '${p.day}: ${label(p)}',
                child: Container(
                  margin: const EdgeInsets.symmetric(horizontal: 1),
                  height: top == 0 ? 0 : 120 * (value(p) / top) + 2,
                  decoration: BoxDecoration(
                    color: AbraColors.blue,
                    borderRadius: BorderRadius.circular(3),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _Rows extends StatelessWidget {
  const _Rows({required this.rows, required this.cells, this.onTap});

  final List<JsonMap> rows;
  final List<String> Function(JsonMap) cells;
  final void Function(JsonMap)? onTap;

  @override
  Widget build(BuildContext context) {
    if (rows.isEmpty) {
      return const Text('Nothing yet.');
    }
    return Column(
      children: <Widget>[
        for (final row in rows)
          InkWell(
            onTap: onTap == null ? null : () => onTap!(row),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Row(
                children: <Widget>[
                  for (final (i, cell) in cells(row).indexed)
                    Expanded(
                      flex: i == 0 ? 3 : 2,
                      child: Text(
                        cell,
                        textAlign: i == 0 ? TextAlign.start : TextAlign.end,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

class _Panel extends StatelessWidget {
  const _Panel({required this.child, this.title, this.trailing});

  final Widget child;
  final String? title;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) => Material(
    color: Colors.white,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(12),
      side: const BorderSide(color: Color(0xFFE2E8F0)),
    ),
    child: Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (title != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Row(
                children: <Widget>[
                  Expanded(
                    child: Text(
                      title!,
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                        color: AbraColors.navy,
                      ),
                    ),
                  ),
                  ?trailing,
                ],
              ),
            ),
          child,
        ],
      ),
    ),
  );
}
