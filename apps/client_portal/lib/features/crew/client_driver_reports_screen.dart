import 'dart:typed_data';

import 'package:flutter/material.dart';
import '../../shell/portal_refresh_provider.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';
import '../../l10n/portal_strings.dart';
import '../../core/browser_files.dart';

/// Driver reports (bus owner side): the system numbers are frozen when the driver sends, the owner approves or sends back.
/// Talks to `client/driver-reports` and `client/trip-checks` (Phase 9, driver_reports).
class DriverReportsApi {
  DriverReportsApi(this._client);
  final ApiClient _client;

  Map<String, Object?> _filters(ReportFilters f) => <String, Object?>{
        if (f.q.trim().isNotEmpty) 'q': f.q.trim(),
        if (f.status != 'ALL') 'status': f.status,
        if (f.typeId != 'ALL') 'typeId': f.typeId,
        if (f.driverId != 'ALL') 'driverId': f.driverId,
      };

  List<Map<String, dynamic>> _list(Object? data, [String key = 'items']) {
    final raw = data is Map ? data[key] : data;
    return ((raw as List?) ?? const <Object?>[]).whereType<Map<dynamic, dynamic>>().map((m) => m.cast<String, dynamic>()).toList();
  }

  Future<List<Map<String, dynamic>>> reports(ReportFilters f) async =>
      _list((await _client.get('client/driver-reports', query: <String, Object?>{..._filters(f), 'limit': 100})).data);

  Future<Map<String, dynamic>> stats() async =>
      ((await _client.get('client/driver-reports/stats')).data as Map).cast<String, dynamic>();

  Future<List<Map<String, dynamic>>> missing() async => _list((await _client.get('client/driver-reports/missing')).data);

  Future<List<Map<String, dynamic>>> checks({String? result}) async => _list(
        (await _client.get('client/trip-checks', query: <String, Object?>{'limit': 100, 'result': ?result})).data,
      );

  Future<Map<String, dynamic>> one(String id) async =>
      ((await _client.get('client/driver-reports/$id')).data as Map).cast<String, dynamic>();

  Future<void> remind(Map<String, Object?> body) => _client.post('client/driver-reports/remind', body: body);

  Future<void> approve(String id) => _client.post('client/driver-reports/$id/approve');

  Future<void> sendBack(String id, String comment) =>
      _client.post('client/driver-reports/$id/return', body: <String, Object?>{'comment': comment});


  Future<List<int>> export(ReportFilters f) async {
    final query = Uri(queryParameters: <String, String>{for (final e in _filters(f).entries) e.key: '${e.value}'}).query;
    return _client.getBytes('client/driver-reports/export${query.isEmpty ? '' : '?$query'}');
  }
}

final driverReportsApiProvider =
    Provider<DriverReportsApi>((ref) => DriverReportsApi(ref.watch(appDependenciesProvider).apiClient));

class ReportFilters {
  const ReportFilters({this.q = '', this.status = 'ALL', this.typeId = 'ALL', this.driverId = 'ALL'});
  final String q;
  final String status;
  final String typeId;
  final String driverId;

  ReportFilters copyWith({String? q, String? status, String? typeId, String? driverId}) => ReportFilters(
        q: q ?? this.q,
        status: status ?? this.status,
        typeId: typeId ?? this.typeId,
        driverId: driverId ?? this.driverId,
      );

  @override
  bool operator ==(Object other) =>
      other is ReportFilters && other.q == q && other.status == status && other.typeId == typeId && other.driverId == driverId;

  @override
  int get hashCode => Object.hash(q, status, typeId, driverId);
}

enum _View { reports, missing, checks }

const _statusWords = <String, String>{
  'DRAFT': 'Draft',
  'SUBMITTED': 'Waiting for review',
  'APPROVED': 'Approved',
  'RETURNED': 'Sent back',
};
const _statusColors = <String, Color>{
  'DRAFT': AbraColors.textSecondary,
  'SUBMITTED': Color(0xFFD97706),
  'APPROVED': Color(0xFF16A34A),
  'RETURNED': Color(0xFFDC2626),
};

String _failure(Object e) {
  final f = e is AppException ? e.failure : null;
  if (f is ApiFailure && f.message.isNotEmpty) return f.message;
  return 'Something went wrong. Please try again.';
}

String _day(Object? iso) {
  final d = DateTime.tryParse('${iso ?? ''}')?.toLocal();
  if (d == null) return '';
  String two(int n) => n.toString().padLeft(2, '0');
  return '${two(d.day)}/${two(d.month)}/${d.year} ${two(d.hour)}:${two(d.minute)}';
}

class ClientDriverReportsScreen extends ConsumerStatefulWidget {
  const ClientDriverReportsScreen({super.key});

  @override
  ConsumerState<ClientDriverReportsScreen> createState() => _State();
}

class _State extends ConsumerState<ClientDriverReportsScreen> {
  ReportFilters _filters = const ReportFilters();
  _View _view = _View.reports;
  String? _checkResult;
  final _search = TextEditingController();

  late Future<List<Map<String, dynamic>>> _reports;
  late Future<Map<String, dynamic>> _stats;
  Future<List<Map<String, dynamic>>>? _missing;
  Future<List<Map<String, dynamic>>>? _checks;
  List<Map<String, dynamic>> _everyone = const [];

  DriverReportsApi get _api => ref.read(driverReportsApiProvider);

  @override
  void initState() {
    super.initState();
    _reload();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  void _reload() {
    _reports = _api.reports(_filters).then((rows) {
      if (_filters.driverId == 'ALL' && _filters.typeId == 'ALL' && _filters.status == 'ALL' && _filters.q.isEmpty) {
        _everyone = rows;
      }
      return rows;
    });
    _stats = _api.stats();
    // The lists behind the other two cards are only asked for when that card is open
    _missing = _view == _View.missing ? _api.missing() : null;
    _checks = _view == _View.checks ? _api.checks(result: _checkResult) : null;
  }

  void _setFilters(ReportFilters f, {_View view = _View.reports}) => setState(() {
        _filters = f;
        _view = view;
        _reload();
      });

  void _say(String text) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));

  Future<void> _export() async {
    try {
      final bytes = await _api.export(_filters);
      downloadBytesFile('driver-reports.csv', Uint8List.fromList(bytes), 'text/csv');
      _say('Export downloaded.');
    } catch (e) {
      _say(_failure(e));
    }
  }

  Future<void> _remind(Map<String, dynamic> m) async {
    try {
      await _api.remind(<String, Object?>{
        'driverId': '${m['driverId']}',
        'driverName': '${m['driver']}',
        'reportType': '${m['reportType']}',
        'period': '${m['period'] ?? '${m['due']}'.split(' ').first}',
      });
      _say('The driver has been reminded.');
    } catch (e) {
      _say(_failure(e));
    }
  }

  Future<bool> _approve(String id) async {
    try {
      await _api.approve(id);
      _say('Report approved.');
      setState(_reload);
      return true;
    } catch (e) {
      _say(_failure(e));
      return false;
    }
  }

  Future<bool> _sendBack(String id) async {
    final reason = TextEditingController();
    final comment = await showDialog<String>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('Send this report back'),
        content: TextField(
          key: const Key('send-back-reason'),
          controller: reason,
          maxLines: 3,
          decoration: const InputDecoration(labelText: 'What should the driver fix?', border: OutlineInputBorder()),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(dialog).pop(), child: const Text('Cancel')),
          FilledButton(key: const Key('confirm-send-back'), onPressed: () => Navigator.of(dialog).pop(reason.text.trim()), child: const Text('Send back')),
        ],
      ),
    );
    if (comment == null || comment.isEmpty) return false;
    try {
      await _api.sendBack(id, comment);
      _say('Report sent back to the driver.');
      setState(_reload);
      return true;
    } catch (e) {
      _say(_failure(e));
      return false;
    }
  }


  Future<void> _open(String id) async {
    try {
      final report = await _api.one(id);
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (_) => _ReportDialog(report: report, canReview: ref.read(accessProvider).can(PermissionKeys.driverReportsManage) && true, onApprove: _approve, onReturn: _sendBack),
      );
    } catch (e) {
      _say(_failure(e));
    }
  }

  Widget _card(String key, String title, Object? value, Color color, VoidCallback onTap, bool selected) => Expanded(
        child: Card(
          key: Key('card-$key'),
          elevation: selected ? 2 : 0,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
            side: BorderSide(color: selected ? color : const Color(0xFFE2E8F0), width: selected ? 2 : 1),
          ),
          child: InkWell(
            borderRadius: BorderRadius.circular(12),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('$value', style: TextStyle(fontSize: 28, fontWeight: FontWeight.w800, color: color)),
                const SizedBox(height: 4),
                Text(title, style: const TextStyle(color: AbraColors.textSecondary, fontSize: 13)),
              ]),
            ),
          ),
        ),
      );

  Widget _chip(String status) {
    final color = _statusColors[status] ?? AbraColors.textSecondary;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
      decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(20)),
      child: Text(_statusWords[status] ?? status, style: TextStyle(color: color, fontSize: 12, fontWeight: FontWeight.w700)),
    );
  }

  Widget _async<T>(Future<T> future, Widget Function(T data) build) => FutureBuilder<T>(
        future: future,
        builder: (context, snap) {
          if (snap.connectionState != ConnectionState.done) {
            return const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()));
          }
          if (snap.hasError) {
            return Padding(
              padding: const EdgeInsets.all(16),
              child: Row(children: [
                Expanded(child: Text(_failure(snap.error!), style: const TextStyle(color: Color(0xFFB91C1C)))),
                TextButton(onPressed: () => setState(_reload), child: const Text('Try again')),
              ]),
            );
          }
          return build(snap.data as T);
        },
      );

  @override
  Widget build(BuildContext context) {
    final access = ref.watch(accessProvider);
    final canManage = access.can(PermissionKeys.driverReportsManage);
    final canExport = access.can(PermissionKeys.driverReportsExport);
    final drivers = <String, String>{
      for (final r in _everyone) '${r['driverId']}': '${r['driver']}',
    };
    final types = <String, String>{
      for (final r in _everyone) '${r['typeId']}': '${r['typeName']}',
    };
    return PortalPageRefreshHook(
      onRefresh: _reload,
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(
            child: Text(
              AbraLocalizations.of(context).text(PortalStrings.crewReportsPageSubtitle),
              style: const TextStyle(color: AbraColors.textSecondary),
            ),
          ),
          if (canExport)
            OutlinedButton.icon(
              key: const Key('export-csv'),
              icon: const Icon(Icons.download, size: 18),
              label: const Text('Export CSV'),
              onPressed: _export,
            ),
        ]),
        const SizedBox(height: 16),
        _async<Map<String, dynamic>>(
          _stats,
          (s) => Row(children: [
            _card('late', 'Due or late', s['dueOrLate'], const Color(0xFFDC2626), () => setState(() {
                  _view = _View.missing;
                  _missing = _api.missing();
                }), _view == _View.missing),
            const SizedBox(width: 12),
            _card('waiting', 'Waiting for review', s['waitingReview'], const Color(0xFFD97706), () => _setFilters(_filters.copyWith(status: 'SUBMITTED')), _view == _View.reports && _filters.status == 'SUBMITTED'),
            const SizedBox(width: 12),
            _card('returned', 'Sent back', s['sentBack'], const Color(0xFF7C3AED), () => _setFilters(_filters.copyWith(status: 'RETURNED')), _view == _View.reports && _filters.status == 'RETURNED'),
            const SizedBox(width: 12),
            _card('checks', 'Trips past a failed check', s['tripsPastFailedCheck'], const Color(0xFF0F766E), () => setState(() {
                  _view = _View.checks;
                  _checkResult = 'OVERRIDDEN';
                  _checks = _api.checks(result: 'OVERRIDDEN');
                }), _view == _View.checks),
          ]),
        ),
        const SizedBox(height: 16),
        if (_view == _View.reports) ...[
          Wrap(spacing: 12, runSpacing: 12, crossAxisAlignment: WrapCrossAlignment.center, children: [
            SizedBox(
              width: 260,
              child: TextField(
                key: const Key('filter-search'),
                controller: _search,
                decoration: const InputDecoration(labelText: 'Driver or report', prefixIcon: Icon(Icons.search), border: OutlineInputBorder(), isDense: true),
                onSubmitted: (v) => _setFilters(_filters.copyWith(q: v)),
              ),
            ),
            _drop('filter-status', 'Status', _filters.status, <String, String>{'ALL': 'All', ..._statusWords}, (v) => _setFilters(_filters.copyWith(status: v))),
            _drop('filter-report', 'Report', _filters.typeId, <String, String>{'ALL': 'All', ...types}, (v) => _setFilters(_filters.copyWith(typeId: v))),
            _drop('filter-driver', 'Driver', _filters.driverId, <String, String>{'ALL': 'All', ...drivers}, (v) => _setFilters(_filters.copyWith(driverId: v))),
            if (_filters != const ReportFilters())
              TextButton(
                onPressed: () {
                  _search.clear();
                  _setFilters(const ReportFilters());
                },
                child: const Text('Clear filters'),
              ),
          ]),
          const SizedBox(height: 12),
          _async<List<Map<String, dynamic>>>(_reports, (rows) {
            if (rows.isEmpty) {
              return const Padding(padding: EdgeInsets.all(24), child: Text('No reports match.'));
            }
            return Column(children: [
              for (final r in rows)
                Card(
                  key: Key('report-${r['id']}'),
                  child: ListTile(
                    title: Text('${r['driver']} · ${r['typeName']} · ${r['period']}'),
                    subtitle: Text('Sent ${_day(r['submittedAt'])}'),
                    trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                      if (r['late'] == true) const Padding(padding: EdgeInsets.only(right: 8), child: Text('Late', style: TextStyle(color: Color(0xFFDC2626), fontWeight: FontWeight.w700))),
                      _chip('${r['status']}'),
                    ]),
                    onTap: () => _open('${r['id']}'),
                  ),
                ),
            ]);
          }),
        ],
        if (_view == _View.missing)
          _async<List<Map<String, dynamic>>>(_missing ?? _api.missing(), (rows) {
            if (rows.isEmpty) return const Padding(padding: EdgeInsets.all(24), child: Text('Every report is in.'));
            return Column(children: [
              for (final m in rows)
                Card(
                  key: Key('missing-${m['driverId']}'),
                  child: ListTile(
                    title: Text('${m['driver']} · ${m['reportType']}'),
                    subtitle: Text('Due ${m['due']}'),
                    trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                      Text(m['state'] == 'OVERDUE' ? 'Late' : 'Due', style: TextStyle(color: m['state'] == 'OVERDUE' ? const Color(0xFFDC2626) : const Color(0xFF2563EB), fontWeight: FontWeight.w700)),
                      if (canManage) ...[
                        const SizedBox(width: 12),
                        OutlinedButton(key: Key('remind-${m['driverId']}'), onPressed: () => _remind(m), child: const Text('Remind the driver')),
                      ],
                    ]),
                  ),
                ),
            ]);
          }),
        if (_view == _View.checks)
          _async<List<Map<String, dynamic>>>(_checks ?? _api.checks(result: _checkResult), (rows) {
            if (rows.isEmpty) return const Padding(padding: EdgeInsets.all(24), child: Text('No trips started past a failed check.'));
            return Column(children: [
              for (final c in rows)
                Card(
                  key: Key('check-${c['id']}'),
                  child: ListTile(
                    title: Text('${c['driver'] ?? ''} · ${c['route'] ?? ''}'),
                    subtitle: Text('${c['kind'] == 'END' ? 'End of trip' : 'Before the trip'} · ${_day(c['at'])}${(c['warnings'] as List?)?.isNotEmpty == true ? '\n${(c['warnings'] as List).join('; ')}' : ''}${c['override'] is Map ? '\nReason: ${(c['override'] as Map)['reason']}' : ''}'),
                    isThreeLine: true,
                    trailing: Text('${c['result']}', style: const TextStyle(fontWeight: FontWeight.w700)),
                  ),
                ),
            ]);
          }),
      ]),
    ));
  }

  Widget _drop(String key, String label, String value, Map<String, String> options, ValueChanged<String> onChanged) {
    final safe = options.containsKey(value) ? value : 'ALL';
    return SizedBox(
      width: 200,
      child: DropdownButtonFormField<String>(
        key: Key(key),
        initialValue: safe,
        isExpanded: true,
        decoration: InputDecoration(labelText: label, border: const OutlineInputBorder(), isDense: true),
        items: [for (final e in options.entries) DropdownMenuItem(value: e.key, child: Text(e.value, overflow: TextOverflow.ellipsis))],
        onChanged: (v) {
          if (v != null) onChanged(v);
        },
      ),
    );
  }
}

class _ReportDialog extends StatelessWidget {
  const _ReportDialog({required this.report, required this.canReview, this.onApprove, this.onReturn});
  final Map<String, dynamic> report;
  final bool canReview;
  final Future<bool> Function(String id)? onApprove;
  final Future<bool> Function(String id)? onReturn;

  static const _snapshotLabels = <String, String>{
    'trips': 'Trips',
    'done': 'Trips completed',
    'km': 'Distance (km)',
    'hours': 'Driving hours',
    'pax': 'Passengers',
    'bookings': 'Bookings',
    'noshow': 'No-shows',
    'delays': 'Delayed trips',
    'delayMin': 'Delay (minutes)',
    'onTime': 'On time (%)',
    'sos': 'SOS alerts',
    'warn': 'Checklists with warnings',
  };

  @override
  Widget build(BuildContext context) {
    final raw = report['snapshot'] is Map ? (report['snapshot'] as Map).cast<String, dynamic>() : const <String, dynamic>{};
    final snapshot = raw['totals'] is Map ? (raw['totals'] as Map).cast<String, dynamic>() : const <String, dynamic>{};
    final answers = report['answers'] is Map ? (report['answers'] as Map).cast<String, dynamic>() : const <String, dynamic>{};
    final id = '${report['id'] ?? report['_id']}';
    final canAct = canReview && report['status'] == 'SUBMITTED';
    return AlertDialog(
      title: Text('${report['driver']} · ${report['typeName']} · ${report['period']}'),
      content: SizedBox(
        width: 520,
        child: SingleChildScrollView(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Status: ${_statusWords['${report['status']}'] ?? report['status']}', key: const Key('detail-status')),
            if ('${report['reviewComment'] ?? ''}'.isNotEmpty) Text('Comment: ${report['reviewComment']}'),
            const SizedBox(height: 12),
            const Text('System numbers (frozen when sent)', style: TextStyle(fontWeight: FontWeight.w800)),
            if (snapshot.isEmpty)
              const Text('None for this kind of report.')
            else
              for (final e in _snapshotLabels.entries)
                if (snapshot.containsKey(e.key)) Text('${e.value}: ${snapshot[e.key] ?? 'no data'}', key: Key('snap-${e.key}')),
            const SizedBox(height: 12),
            const Text('What the driver wrote', style: TextStyle(fontWeight: FontWeight.w800)),
            if (answers.isEmpty) const Text('Nothing yet.') else for (final e in answers.entries) Text('${e.key}: ${displayText(e.value, fallback: '-')}'),
          ]),
        ),
      ),
      actions: [
        if (canAct && onReturn != null)
          TextButton(
            key: const Key('send-back'),
            onPressed: () async {
              final done = await onReturn!(id);
              if (done && context.mounted) Navigator.of(context).pop();
            },
            child: const Text('Send back'),
          ),
        if (canAct && onApprove != null)
          FilledButton(
            key: const Key('approve'),
            onPressed: () async {
              final done = await onApprove!(id);
              if (done && context.mounted) Navigator.of(context).pop();
            },
            child: const Text('Approve'),
          ),
        TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Close')),
      ],
    );
  }
}
