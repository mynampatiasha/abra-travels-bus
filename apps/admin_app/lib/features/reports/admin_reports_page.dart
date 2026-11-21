import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../core/browser_files.dart';
import '../dashboard/insights_api.dart';

/// One report tab: its key on the server, its title and its columns (label, field, kind).
class _ReportTab {
  const _ReportTab(this.type, this.title, this.columns, this.rowKey);

  final String type;
  final String title;

  /// (label, field, kind): kind is text, paise, count or percent.
  final List<(String, String, String)> columns;

  /// Field that opens the detail panel of a row.
  final String rowKey;
}

const List<_ReportTab> _tabs = <_ReportTab>[
  _ReportTab('sales', 'Sales', <(String, String, String)>[
    ('PNR', 'pnr', 'text'),
    ('Passenger', 'passenger', 'text'),
    ('Route', 'route', 'text'),
    ('Operator', 'operator', 'text'),
    ('Amount', 'amountPaise', 'paise'),
    ('Commission', 'commissionPaise', 'paise'),
    ('Status', 'status', 'text'),
  ], 'pnr'),
  _ReportTab('operators', 'Operators', <(String, String, String)>[
    ('Operator', 'operator', 'text'),
    ('Bookings', 'bookings', 'count'),
    ('Sales', 'salesPaise', 'paise'),
    ('Cancelled', 'cancelled', 'count'),
  ], 'key'),
  _ReportTab('routes', 'Routes', <(String, String, String)>[
    ('Route', 'route', 'text'),
    ('Bookings', 'bookings', 'count'),
    ('Sales', 'salesPaise', 'paise'),
    ('Occupancy', 'occupancyPercent', 'percent'),
  ], 'key'),
  _ReportTab('cancellations', 'Cancellations', <(String, String, String)>[
    ('PNR', 'pnr', 'text'),
    ('Route', 'route', 'text'),
    ('Operator', 'operator', 'text'),
    ('Amount', 'amountPaise', 'paise'),
    ('Booked', 'bookedAt', 'text'),
  ], 'pnr'),
  _ReportTab('refunds', 'Refunds', <(String, String, String)>[
    ('Refund', 'refundNo', 'text'),
    ('PNR', 'pnr', 'text'),
    ('Amount', 'amountPaise', 'paise'),
    ('Paid by', 'paidBy', 'text'),
    ('Status', 'status', 'text'),
  ], 'pnr'),
  _ReportTab('occupancy', 'Occupancy', <(String, String, String)>[
    ('Trip', 'trip', 'text'),
    ('Route', 'route', 'text'),
    ('Operator', 'operator', 'text'),
    ('Occupancy', 'occupancyPercent', 'percent'),
  ], 'key'),
  _ReportTab('commission', 'Commission', <(String, String, String)>[
    ('Operator', 'operator', 'text'),
    ('Bookings', 'bookings', 'count'),
    ('Commission earned', 'commissionPaise', 'paise'),
  ], 'key'),
];

String _cell(JsonMap row, String field, String kind) {
  final value = row[field];
  if (value == null) {
    return '-';
  }
  return switch (kind) {
    'paise' => rupeesText(value is num ? value : 0),
    'percent' => '$value%',
    _ =>
      field.endsWith('At') && value is String && value.length > 10
          ? value.substring(0, 10)
          : '$value',
  };
}

/// Reports (master plan D.32): seven tabs, 7 / 30 / 90 days, search, table or list, a row opens
/// the bookings behind it inline, Export CSV / Excel (CSV), Export these rows, Print.
class AdminReportsPage extends ConsumerStatefulWidget {
  const AdminReportsPage({super.key});

  @override
  ConsumerState<AdminReportsPage> createState() => _AdminReportsPageState();
}

class _AdminReportsPageState extends ConsumerState<AdminReportsPage> {
  int _tab = 0;
  String _range = '30d';
  bool _table = true;
  final TextEditingController _search = TextEditingController();
  Future<ReportData>? _future;
  JsonMap? _open;
  Future<List<JsonMap>>? _detail;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_future == null) {
      String? wanted;
      try {
        wanted = GoRouterState.of(context).uri.queryParameters['type'];
      } on Object {
        wanted = null;
      }
      final index = _tabs.indexWhere((t) => t.type == wanted);
      if (index >= 0) _tab = index;
      _future = _load();
    }
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  _ReportTab get _current => _tabs[_tab];

  Future<ReportData> _load() =>
      ref.read(insightsApiProvider).report(_current.type, _range, _search.text);

  void _reload() => setState(() {
    _open = null;
    _detail = null;
    _future = _load();
  });

  void _openRow(JsonMap row) => setState(() {
    _open = row;
    _detail = ref
        .read(insightsApiProvider)
        .reportRows(_current.type, _range, '${row[_current.rowKey]}');
  });

  Future<void> _download(Future<Uint8List> Function() make, String name) async {
    try {
      final bytes = await make();
      downloadBytesFile(name, bytes, mimeType: 'text/csv');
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
    final api = ref.read(insightsApiProvider);
    return Scaffold(
      backgroundColor: const Color(0xFFF3F5F7),
      body: ListView(
        padding: const EdgeInsets.all(AbraSpacing.xl),
        children: <Widget>[
          const Text(
            'Reports',
            style: TextStyle(
              fontSize: 26,
              fontWeight: FontWeight.w800,
              color: AbraColors.navy,
            ),
          ),
          const SizedBox(height: 4),
          const Text(
            'Counted from the bookings, refunds and trips at the moment you open them.',
            style: TextStyle(color: AbraColors.textSecondary),
          ),
          const SizedBox(height: 16),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: <Widget>[
              for (final (i, tab) in _tabs.indexed)
                ChoiceChip(
                  key: Key('tab-${tab.type}'),
                  label: Text(tab.title),
                  selected: _tab == i,
                  onSelected: (_) {
                    _tab = i;
                    _reload();
                  },
                ),
            ],
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              for (final r in const <(String, String)>[
                ('7d', '7 days'),
                ('30d', '30 days'),
                ('90d', '90 days'),
              ])
                ChoiceChip(
                  key: Key('range-${r.$1}'),
                  label: Text(r.$2),
                  selected: _range == r.$1,
                  onSelected: (_) {
                    _range = r.$1;
                    _reload();
                  },
                ),
              SizedBox(
                width: 240,
                child: TextField(
                  key: const Key('report-search'),
                  controller: _search,
                  decoration: const InputDecoration(
                    labelText: 'Search',
                    prefixIcon: Icon(Icons.search),
                    isDense: true,
                    border: OutlineInputBorder(),
                  ),
                  onSubmitted: (_) => _reload(),
                ),
              ),
              SegmentedButton<bool>(
                segments: const <ButtonSegment<bool>>[
                  ButtonSegment<bool>(value: true, label: Text('Table')),
                  ButtonSegment<bool>(value: false, label: Text('List')),
                ],
                selected: <bool>{_table},
                onSelectionChanged: (value) =>
                    setState(() => _table = value.first),
              ),
              OutlinedButton.icon(
                key: const Key('export-csv'),
                onPressed: () => _download(
                  () => api.reportCsv(_current.type, _range, _search.text),
                  'report-${_current.type}-$_range.csv',
                ),
                icon: const Icon(Icons.download, size: 18),
                label: const Text('Export CSV'),
              ),
              OutlinedButton(
                key: const Key('export-excel'),
                onPressed: () => _download(
                  () => api.reportCsv(
                    _current.type,
                    _range,
                    _search.text,
                    format: 'xlsx',
                  ),
                  'report-${_current.type}-$_range.csv',
                ),
                child: const Text('Excel (CSV)'),
              ),
              OutlinedButton.icon(
                onPressed: printPage,
                icon: const Icon(Icons.print, size: 18),
                label: const Text('Print'),
              ),
            ],
          ),
          const SizedBox(height: 16),
          FutureBuilder<ReportData>(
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
              final data = snapshot.data!;
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  _Totals(totals: data.totals),
                  if (_current.type == 'sales' && data.byDay.isNotEmpty)
                    _SalesByDay(points: data.byDay),
                  const SizedBox(height: 8),
                  if (data.rows.isEmpty)
                    const Padding(
                      padding: EdgeInsets.all(24),
                      child: Text('Nothing in this period.'),
                    )
                  else if (_table)
                    SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: DataTable(
                        showCheckboxColumn: false,
                        columns: <DataColumn>[
                          for (final c in _current.columns)
                            DataColumn(label: Text(c.$1)),
                        ],
                        rows: <DataRow>[
                          for (final row in data.rows)
                            DataRow(
                              key: ValueKey<String>(
                                'row-${row[_current.rowKey]}',
                              ),
                              onSelectChanged: (_) => _openRow(row),
                              cells: <DataCell>[
                                for (final c in _current.columns)
                                  DataCell(Text(_cell(row, c.$2, c.$3))),
                              ],
                            ),
                        ],
                      ),
                    )
                  else
                    Column(
                      children: <Widget>[
                        for (final row in data.rows)
                          Card(
                            child: ListTile(
                              title: Text(
                                _cell(
                                  row,
                                  _current.columns.first.$2,
                                  _current.columns.first.$3,
                                ),
                              ),
                              subtitle: Text(
                                [
                                  for (final c in _current.columns.skip(1))
                                    '${c.$1}: ${_cell(row, c.$2, c.$3)}',
                                ].join(' · '),
                              ),
                              onTap: () => _openRow(row),
                            ),
                          ),
                      ],
                    ),
                  if (_open != null) ...<Widget>[
                    const SizedBox(height: 16),
                    _Detail(
                      title: _cell(
                        _open!,
                        _current.columns.first.$2,
                        _current.columns.first.$3,
                      ),
                      rows: _detail!,
                      onClose: () => setState(() {
                        _open = null;
                        _detail = null;
                      }),
                      onExport: () => _download(
                        () => api.reportRowsCsv(
                          _current.type,
                          _range,
                          '${_open![_current.rowKey]}',
                        ),
                        'report-${_current.type}-rows.csv',
                      ),
                    ),
                  ],
                ],
              );
            },
          ),
        ],
      ),
    );
  }
}

class _Totals extends StatelessWidget {
  const _Totals({required this.totals});

  final JsonMap totals;

  @override
  Widget build(BuildContext context) => Wrap(
    spacing: 8,
    runSpacing: 8,
    children: <Widget>[
      for (final e in totals.entries)
        Chip(
          key: Key('total-${e.key}'),
          label: Text(
            '${_labels[e.key] ?? e.key}: ${e.key.endsWith('Paise') ? rupeesText(e.value as num? ?? 0) : '${e.value}'}',
          ),
        ),
    ],
  );

  static const Map<String, String> _labels = <String, String>{
    'bookings': 'Bookings',
    'grossPaise': 'Gross sales',
    'commissionPaise': 'Commission',
    'salesPaise': 'Sales',
    'amountPaise': 'Amount',
    'refunds': 'Refunds',
    'trips': 'Trips',
    'booked': 'Booked seats',
    'total': 'Seats',
  };
}

class _SalesByDay extends StatelessWidget {
  const _SalesByDay({required this.points});

  final List<DayPoint> points;

  @override
  Widget build(BuildContext context) {
    final top = points
        .map((p) => p.grossPaise)
        .fold<int>(0, (a, b) => a > b ? a : b);
    return Container(
      margin: const EdgeInsets.only(top: 12),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          const Text(
            'Gross sales by day',
            style: TextStyle(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 8),
          SizedBox(
            height: 100,
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: <Widget>[
                for (final p in points)
                  Expanded(
                    child: Tooltip(
                      message: '${p.day}: ${rupeesText(p.grossPaise)}',
                      child: Container(
                        margin: const EdgeInsets.symmetric(horizontal: 1),
                        height: top == 0 ? 1 : 90 * p.grossPaise / top + 1,
                        color: AbraColors.blue,
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Detail extends StatelessWidget {
  const _Detail({
    required this.title,
    required this.rows,
    required this.onClose,
    required this.onExport,
  });

  final String title;
  final Future<List<JsonMap>> rows;
  final VoidCallback onClose;
  final VoidCallback onExport;

  @override
  Widget build(BuildContext context) => Material(
    key: const Key('detail-panel'),
    color: Colors.white,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(12),
      side: const BorderSide(color: Color(0xFFCBD5E1)),
    ),
    child: Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  'Bookings behind $title',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
              ),
              TextButton(
                key: const Key('export-rows'),
                onPressed: onExport,
                child: const Text('Export these rows'),
              ),
              TextButton(
                key: const Key('close-details'),
                onPressed: onClose,
                child: const Text('Close details'),
              ),
            ],
          ),
          FutureBuilder<List<JsonMap>>(
            future: rows,
            builder: (context, snapshot) {
              if (snapshot.hasError) {
                return Text(problemText(snapshot.error!));
              }
              if (!snapshot.hasData) return const LinearProgressIndicator();
              final list = snapshot.data!;
              if (list.isEmpty) {
                return const Text('No bookings.');
              }
              return Column(
                children: <Widget>[
                  for (final b in list)
                    ListTile(
                      dense: true,
                      title: Text('${b['pnr']} · ${b['route']}'),
                      subtitle: Text('${b['operator']} · ${b['status']}'),
                      trailing: Text(rupeesText(b['amountPaise'] as num? ?? 0)),
                    ),
                ],
              );
            },
          ),
        ],
      ),
    ),
  );
}
