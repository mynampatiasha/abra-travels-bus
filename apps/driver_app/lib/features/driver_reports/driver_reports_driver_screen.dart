import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_ui/shared_ui.dart';
import '../../app/providers.dart';
import '../../core/l10n/driver_strings.dart';
import '../../core/page_refresh.dart';
import '../driver_rules/driver_api_helpers.dart';

List<Map<String, dynamic>> _maps(Object? value) =>
    ((value as List?) ?? const <Object?>[]).whereType<Map>().map((m) => m.cast<String, dynamic>()).toList();

/// What is due: `GET /driver/reports/due` (daily and weekly reports with their state).
final driverDueReportsProvider = FutureProvider.autoDispose<List<Map<String, dynamic>>>((ref) async {
  final res = await ref.watch(driverApiClientProvider).get('/driver/reports/due');
  final data = res.data;
  return data is Map ? _maps(data['dueList']) : <Map<String, dynamic>>[];
});

/// The "when it happens" reports (incident, bus problem, expense...): `GET /driver/reports/types`.
final driverEventReportTypesProvider = FutureProvider.autoDispose<List<Map<String, dynamic>>>((ref) async {
  final res = await ref.watch(driverApiClientProvider).get('/driver/reports/types');
  return _maps(res.data).where((t) => t['freq'] == 'EVENT').toList();
});

/// The reports this driver has already started or sent: `GET /driver/reports`.
final driverReportsListProvider = FutureProvider.autoDispose<List<Map<String, dynamic>>>((ref) async {
  final res = await ref.watch(driverApiClientProvider).get('/driver/reports');
  return _maps(res.data);
});

const _stateColors = <String, Color>{
  'DUE': Color(0xFF2563EB),
  'OVERDUE': Color(0xFFDC2626),
  'DRAFT': Color(0xFF64748B),
  'SUBMITTED': Color(0xFFD97706),
  'APPROVED': Color(0xFF16A34A),
  'RETURNED': Color(0xFFDC2626),
};

const _stateKeys = <String, String>{
  'DUE': DriverStrings.stateDue,
  'OVERDUE': DriverStrings.stateLate,
  'DRAFT': DriverStrings.stateDraft,
  'SUBMITTED': DriverStrings.stateSentWaiting,
  'APPROVED': DriverStrings.stateApproved,
  'RETURNED': DriverStrings.stateSentBack,
};

/// The answer as the driver reads it. "Yes" and "No" are saved in English; an
/// option the company wrote is shown as written.
String _answerLabel(AbraLocalizations l10n, String value) => switch (value) {
  'Yes' => l10n.text(DriverStrings.yesAnswer),
  'No' => l10n.text(DriverStrings.noAnswer),
  _ => value,
};

class _StateChip extends StatelessWidget {
  const _StateChip(this.state);
  final String state;

  @override
  Widget build(BuildContext context) {
    final color = _stateColors[state] ?? const Color(0xFF64748B);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
      decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(20)),
      child: Text(
        _stateKeys[state] == null ? state : AbraLocalizations.of(context).text(_stateKeys[state]!),
        style: TextStyle(color: color, fontSize: 12, fontWeight: FontWeight.w700)),
    );
  }
}

// ===== Reports tab =====
class DriverReportsScreen extends ConsumerWidget {
  const DriverReportsScreen({super.key});

  Future<void> _open(BuildContext context, WidgetRef ref, Map<String, dynamic> type, String period, Map<String, dynamic>? existing) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) => DriverReportFormScreen(typeId: '${type['id']}', typeName: '${type['name']}', period: period, existing: existing),
    ));
    ref.invalidate(driverDueReportsProvider);
    ref.invalidate(driverReportsListProvider);
  }

  Widget _error(AbraLocalizations l10n, Object e, VoidCallback retry) => Padding(
        padding: const EdgeInsets.all(12),
        child: Row(children: [
          Expanded(child: Text(plainError(l10n, e), style: const TextStyle(color: Color(0xFFB91C1C)))),
          TextButton(onPressed: retry, child: Text(l10n.text(AbraStrings.commonRetry))),
        ]),
      );

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final due = ref.watch(driverDueReportsProvider);
    final events = ref.watch(driverEventReportTypesProvider);
    final mine = ref.watch(driverReportsListProvider);
    final l10n = AbraLocalizations.of(context);
    // Due reports, report types and sent reports: three requests at once.
    Future<void> refresh() => ref.refreshPage(context, [
      driverDueReportsProvider,
      driverReportsListProvider,
      driverEventReportTypesProvider,
    ]);
    return Scaffold(
      appBar: AbraTopBar(
        title: l10n.text(DriverStrings.tabReports),
        onRefresh: refresh,
      ),
      body: AbraPullToRefresh(
        onRefresh: refresh,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(l10n.text(DriverStrings.toSend), style: TextStyle(fontWeight: FontWeight.w800)),
          due.when(
            skipLoadingOnReload: true,
            skipError: true,
            loading: () => const Padding(padding: EdgeInsets.all(16), child: LinearProgressIndicator()),
            error: (e, _) => _error(l10n, e, () => ref.invalidate(driverDueReportsProvider)),
            data: (list) {
              final open = list.where((d) => d['state'] != 'SUBMITTED' && d['state'] != 'APPROVED').toList();
              if (open.isEmpty) {
                return Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Text(l10n.text(DriverStrings.nothingDue)));
              }
              return Column(children: [
                for (final d in open)
                  Card(
                    key: Key('due-${d['key']}'),
                    child: ListTile(
                      title: Text('${(d['type'] as Map)['name']} · ${d['label']}'),
                      trailing: _StateChip('${d['state']}'),
                      onTap: () => _open(context, ref, (d['type'] as Map).cast<String, dynamic>(), '${d['period']}', (d['report'] as Map?)?.cast<String, dynamic>()),
                    ),
                  ),
              ]);
            },
          ),
          const SizedBox(height: 16),
          Text(l10n.text(DriverStrings.reportNow), style: TextStyle(fontWeight: FontWeight.w800)),
          events.when(
            skipLoadingOnReload: true,
            skipError: true,
            loading: () => const Padding(padding: EdgeInsets.all(16), child: LinearProgressIndicator()),
            error: (e, _) => _error(l10n, e, () => ref.invalidate(driverEventReportTypesProvider)),
            data: (types) => Wrap(
              spacing: 8,
              children: [
                for (final t in types)
                  ActionChip(
                    key: Key('event-${t['id']}'),
                    avatar: const Icon(Icons.add, size: 18),
                    label: Text('${t['name']}'),
                    onPressed: () => _open(context, ref, t, DateTime.now().toIso8601String().substring(0, 10), null),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Text(l10n.text(DriverStrings.sentByYou), style: TextStyle(fontWeight: FontWeight.w800)),
          mine.when(
            skipLoadingOnReload: true,
            skipError: true,
            loading: () => const Padding(padding: EdgeInsets.all(16), child: LinearProgressIndicator()),
            error: (e, _) => _error(l10n, e, () => ref.invalidate(driverReportsListProvider)),
            data: (list) => list.isEmpty
                ? Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Text(l10n.text(DriverStrings.noReportSent)))
                : Column(children: [
                    for (final r in list)
                      Card(
                        key: Key('report-${r['id']}'),
                        child: ListTile(
                          title: Text('${r['typeName']} · ${r['period']}'),
                          subtitle: r['status'] == 'RETURNED' && '${r['reviewComment'] ?? ''}'.isNotEmpty ? Text(l10n.text(DriverStrings.companySays, <String, Object?>{'comment': r['reviewComment']})) : null,
                          trailing: _StateChip('${r['status']}'),
                          onTap: () => _open(context, ref, {'id': r['typeId'], 'name': r['typeName']}, '${r['period']}', r),
                        ),
                      ),
                  ]),
          ),
        ],
      ),
    ),
  );
}
}

// ===== One report =====
class DriverReportFormScreen extends ConsumerStatefulWidget {
  const DriverReportFormScreen({
    required this.typeId,
    required this.typeName,
    required this.period,
    this.existing,
    super.key,
  });

  final String typeId;
  final String typeName;
  final String period;
  final Map<String, dynamic>? existing;

  @override
  ConsumerState<DriverReportFormScreen> createState() => _ReportFormState();
}

class _ReportFormState extends ConsumerState<DriverReportFormScreen> {
  Map<String, dynamic>? _preview;
  String? _loadError;
  String? _error;
  bool _busy = false;
  final Map<String, TextEditingController> _text = <String, TextEditingController>{};
  final Map<String, String> _choice = <String, String>{};
  final Map<String, List<String>> _files = <String, List<String>>{};

  bool get _locked => const ['SUBMITTED', 'APPROVED'].contains(widget.existing?['status']);

  @override
  void initState() {
    super.initState();
    final answers = (widget.existing?['answers'] as Map?) ?? const {};
    final files = (widget.existing?['files'] as Map?) ?? const {};
    answers.forEach((k, v) {
      _text['$k'] = TextEditingController(text: '$v');
      _choice['$k'] = '$v';
    });
    files.forEach((k, v) => _files['$k'] = ((v as List?) ?? const []).map((e) => '$e').toList());
    _load();
  }

  @override
  void dispose() {
    for (final c in _text.values) {
      c.dispose();
    }
    super.dispose();
  }

  TextEditingController _controller(String id) => _text.putIfAbsent(id, () => TextEditingController());

  Future<void> _load() async {
    try {
      final res = await ref
          .read(driverApiClientProvider)
          .get('/driver/reports/preview', query: {'type': widget.typeId, 'period': widget.period});
      setState(() => _preview = (res.data as Map).cast<String, dynamic>());
    } catch (e) {
      if (mounted) setState(() => _loadError = plainError(AbraLocalizations.of(context), e));
    }
  }

  Map<String, Object?> _answers(List<Map<String, dynamic>> questions) {
    final out = <String, Object?>{};
    for (final q in questions) {
      final id = '${q['id']}';
      final type = '${q['type']}';
      if (type == 'auto' || type == 'photo' || type == 'file') continue;
      final value = (type == 'yesno' || type == 'choice') ? _choice[id] : _controller(id).text.trim();
      if (value != null && value.isNotEmpty) out[id] = type == 'number' ? (num.tryParse(value) ?? value) : value;
    }
    return out;
  }

  Future<void> _save(List<Map<String, dynamic>> questions, {required bool send}) async {
    final l10n = AbraLocalizations.of(context);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(driverApiClientProvider).post('/driver/reports', body: <String, Object?>{
        'typeId': widget.typeId,
        'period': widget.period,
        'answers': _answers(questions),
        'files': _files,
        'submit': send,
      });
      if (!mounted) return;
      Navigator.of(context).pop();
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(send ? l10n.text(DriverStrings.reportSent) : l10n.text(DriverStrings.draftSaved))));
    } catch (e) {
      if (mounted) setState(() => _error = plainError(l10n, e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _attach(String id) async {
    try {
      final picked = await ref.read(proofPickerProvider)();
      if (picked.isEmpty) return;
      final ids = <String>[for (final f in picked) await uploadProof(ref, f)];
      setState(() => _files[id] = [...?_files[id], ...ids]);
    } catch (e) {
      if (mounted) setState(() => _error = plainError(AbraLocalizations.of(context), e));
    }
  }

  Widget _field(Map<String, dynamic> q) {
    final l10n = AbraLocalizations.of(context);
    final id = '${q['id']}';
    final type = '${q['type']}';
    final label = '${q['label']}${q['required'] == true ? ' *' : ''}';
    final enabled = !_locked;
    switch (type) {
      case 'auto':
        return ListTile(
          key: Key('auto-$id'),
          dense: true,
          contentPadding: EdgeInsets.zero,
          title: Text('${q['label']}'),
          subtitle: Text('${q['computedValue'] ?? ''}'),
          leading: const Icon(Icons.lock_outline, size: 18),
        );
      case 'yesno':
      case 'choice':
        final options = type == 'yesno' ? const ['Yes', 'No'] : ((q['opts'] as List?) ?? const []).map((e) => '$e').toList();
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: const TextStyle(fontWeight: FontWeight.w600)),
          Wrap(spacing: 8, children: [
            for (final o in options)
              ChoiceChip(
                key: Key('q-$id-$o'),
                label: Text(_answerLabel(l10n, o)),
                selected: _choice[id] == o,
                onSelected: enabled ? (_) => setState(() => _choice[id] = o) : null,
              ),
          ]),
        ]);
      case 'photo':
      case 'file':
        return Row(children: [
          Expanded(child: Text(label, style: const TextStyle(fontWeight: FontWeight.w600))),
          if ((_files[id] ?? const []).isNotEmpty) Padding(padding: const EdgeInsets.only(right: 8), child: Text(l10n.text(DriverStrings.filesAttached, <String, Object?>{'count': _files[id]!.length}))),
          OutlinedButton.icon(
            key: Key('q-$id'),
            icon: const Icon(Icons.attach_file, size: 18),
            label: Text(l10n.text(DriverStrings.attachAction)),
            onPressed: enabled ? () => _attach(id) : null,
          ),
        ]);
      default:
        return TextField(
          key: Key('q-$id'),
          controller: _controller(id),
          enabled: enabled,
          keyboardType: type == 'number' ? TextInputType.number : TextInputType.multiline,
          maxLines: type == 'number' ? 1 : null,
          decoration: InputDecoration(labelText: label, border: const OutlineInputBorder()),
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final questions = _maps(_preview?['questions']);
    final status = '${widget.existing?['status'] ?? ''}';
    return Scaffold(
      appBar: AbraTopBar(
        title: '${widget.typeName} · ${widget.period}',
      ),
      body: _loadError != null
          ? Center(child: Padding(padding: const EdgeInsets.all(24), child: Text(_loadError!, textAlign: TextAlign.center)))
          : _preview == null
              ? const Center(child: CircularProgressIndicator())
              : ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    if (status == 'RETURNED')
                      Container(
                        key: const Key('returned-note'),
                        margin: const EdgeInsets.only(bottom: 12),
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(color: const Color(0xFFFEF2F2), borderRadius: BorderRadius.circular(10)),
                        child: Text(l10n.text(DriverStrings.sentBackBy, <String, Object?>{'comment': widget.existing?['reviewComment'] ?? ''})),
                      ),
                    if (_locked) Padding(padding: const EdgeInsets.only(bottom: 12), child: Text(status == 'APPROVED' ? l10n.text(DriverStrings.approvedByCompany) : l10n.text(DriverStrings.sentWaitingCompany))),
                    if (_error != null)
                      Container(
                        key: const Key('report-error'),
                        margin: const EdgeInsets.only(bottom: 12),
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(color: const Color(0xFFFEF2F2), borderRadius: BorderRadius.circular(10)),
                        child: Text(_error!, style: const TextStyle(color: Color(0xFFB91C1C), fontWeight: FontWeight.w600)),
                      ),
                    for (final q in questions) Padding(padding: const EdgeInsets.only(bottom: 14), child: _field(q)),
                    if (!_locked) ...[
                      const SizedBox(height: 4),
                      Row(children: [
                        Expanded(
                          child: OutlinedButton(
                            key: const Key('save-draft'),
                            style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(50)),
                            onPressed: _busy ? null : () => _save(questions, send: false),
                            child: Text(l10n.text(DriverStrings.saveDraft)),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: FilledButton(
                            key: const Key('send-report'),
                            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
                            onPressed: _busy ? null : () => _save(questions, send: true),
                            child: Text(l10n.text(DriverStrings.sendReport)),
                          ),
                        ),
                      ]),
                    ],
                  ],
                ),
    );
  }
}
