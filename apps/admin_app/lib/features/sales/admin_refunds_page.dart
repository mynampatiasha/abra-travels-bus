import 'package:dio/dio.dart' show FormData, MultipartFile;
import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';
import '../../core/async_value_view.dart';
import '../../core/browser_files.dart';
import '../../core/failure_text.dart';
import 'sales_api.dart';
import 'sales_widgets.dart';

/*
 * Admin Refunds (plan D.19, demo page `refunds`): the four number cards, the
 * list with Search, Status and Paid by, Approve and Reject for a refund waiting
 * for approval, Mark paid while it is processing, Retry when it failed, bulk
 * Approve selected, View, and Export CSV. Every amount comes from the server.
 */

// ===== 1. MODELS =====

const refundStatuses = <String>['INITIATED', 'PROCESSING', 'COMPLETED', 'FAILED'];
const refundBearers = <String>['OPERATOR', 'PLATFORM'];

@immutable
class RefundRow {
  const RefundRow({
    required this.id,
    required this.refundNo,
    required this.bookingId,
    required this.pnr,
    required this.customerName,
    required this.customerPhone,
    required this.operatorName,
    required this.route,
    required this.seatIds,
    required this.amountPaise,
    required this.refundPercent,
    required this.reason,
    required this.bearer,
    required this.status,
    required this.rejected,
    required this.rejectReason,
    required this.reference,
    required this.requestedAt,
    required this.proofCount,
    required this.attempts,
    required this.lastError,
  });

  factory RefundRow.fromJson(JsonMap json) => RefundRow(
    id: '${json['id']}',
    refundNo: '${json['refundNo'] ?? ''}',
    bookingId: '${json['bookingId'] ?? ''}',
    pnr: '${json['pnr'] ?? ''}',
    customerName: '${json['customerName'] ?? ''}',
    customerPhone: '${json['customerPhone'] ?? ''}',
    operatorName: '${json['operatorName'] ?? ''}',
    route: '${json['route'] ?? ''}',
    seatIds: <String>[
      if (json['seatIds'] is List)
        for (final s in json['seatIds']! as List<Object?>) '$s',
    ],
    amountPaise: (json['amountPaise'] as num?)?.toInt() ?? 0,
    refundPercent: (json['refundPercent'] as num?)?.toInt() ?? 0,
    reason: '${json['reason'] ?? ''}',
    bearer: '${json['bearer'] ?? ''}',
    status: '${json['status'] ?? ''}',
    rejected: json['rejected'] == true,
    rejectReason: json['rejectReason'] as String?,
    reference: json['reference'] as String?,
    requestedAt: DateTime.tryParse('${json['requestedAt']}'),
    proofCount: (json['proofCount'] as num?)?.toInt() ?? 0,
    attempts: (json['attempts'] as num?)?.toInt() ?? 0,
    lastError: json['lastError'] as String?,
  );

  final String id;
  final String refundNo;
  final String bookingId;
  final String pnr;
  final String customerName;
  final String customerPhone;
  final String operatorName;
  final String route;
  final List<String> seatIds;
  final int amountPaise;
  final int refundPercent;
  final String reason;
  final String bearer;
  final String status;
  final bool rejected;
  final String? rejectReason;
  final String? reference;
  final DateTime? requestedAt;
  final int proofCount;
  final int attempts;
  final String? lastError;

  /// The word on the status chip: a rejected refund says so.
  String get statusWord => rejected ? 'REJECTED' : status;
}

@immutable
class RefundSummary {
  const RefundSummary({required this.waiting, required this.processing, required this.completed, required this.failed});

  factory RefundSummary.fromJson(JsonMap json) => RefundSummary(
    waiting: (json['waiting'] as num?)?.toInt() ?? 0,
    processing: (json['processing'] as num?)?.toInt() ?? 0,
    completed: (json['completed'] as num?)?.toInt() ?? 0,
    failed: (json['failed'] as num?)?.toInt() ?? 0,
  );

  final int waiting;
  final int processing;
  final int completed;
  final int failed;
}

/// The filters of the list and the page.
@immutable
class RefundQuery {
  const RefundQuery({this.search = '', this.status = '', this.bearer = '', this.page = 1});

  static const pageSize = 20;
  final String search;
  final String status;
  final String bearer;
  final int page;

  RefundQuery copyWith({String? search, String? status, String? bearer, int? page}) => RefundQuery(
    search: search ?? this.search,
    status: status ?? this.status,
    bearer: bearer ?? this.bearer,
    page: page ?? this.page,
  );

  Map<String, String> filters() => <String, String>{
    if (search.trim().isNotEmpty) 'search': search.trim(),
    if (status.isNotEmpty) 'status': status,
    if (bearer.isNotEmpty) 'bearer': bearer,
  };

  @override
  bool operator ==(Object other) =>
      other is RefundQuery && other.search == search && other.status == status && other.bearer == bearer && other.page == page;

  @override
  int get hashCode => Object.hash(search, status, bearer, page);
}

// ===== 2. API =====

class RefundsApi {
  RefundsApi(this._client);

  final ApiClient _client;

  Future<SalesPage<RefundRow>> list(RefundQuery query) async {
    final response = await _client.get(
      'admin/refunds',
      query: <String, Object?>{...query.filters(), 'page': query.page, 'pageSize': RefundQuery.pageSize},
    );
    final info = response.page;
    if (info == null) throw const AppException(ServerFailure());
    return SalesPage<RefundRow>(items: response.decodeList(RefundRow.fromJson), page: info.page, pageSize: info.pageSize, total: info.total);
  }

  Future<RefundSummary> summary() async => (await _client.get('admin/refunds/summary')).decodeObject(RefundSummary.fromJson);

  Future<JsonMap> detail(String id) async => (await _client.get('admin/refunds/${Uri.encodeComponent(id)}')).decodeObject((json) => json);

  Future<void> approve(String id) => _client.post('admin/refunds/${Uri.encodeComponent(id)}/approve');

  Future<JsonMap> bulkApprove(List<String> ids) async =>
      (await _client.post('admin/refunds/bulk-approve', body: <String, Object?>{'ids': ids})).decodeObject((json) => json);

  Future<void> reject(String id, String reason, List<String> proofFileIds) =>
      _client.post('admin/refunds/${Uri.encodeComponent(id)}/reject', body: <String, Object?>{'reason': reason, 'proofFileIds': proofFileIds});

  Future<void> retry(String id) => _client.post('admin/refunds/${Uri.encodeComponent(id)}/retry');

  Future<void> markPaid(String id, String reference) =>
      _client.post('admin/refunds/${Uri.encodeComponent(id)}/mark-paid', body: <String, Object?>{'reference': reference});

  /// Uploads one proof file and returns its id (`POST /files/proofs`).
  Future<String> uploadProof(String name, Uint8List bytes) async {
    final response = await _client.postForm(
      'files/proofs',
      FormData.fromMap(<String, Object?>{'file': MultipartFile.fromBytes(bytes, filename: name)}),
    );
    return response.decodeObject((json) => '${json['id']}');
  }

  Future<Uint8List> export(RefundQuery query) =>
      _client.getBytes('admin/refunds/export?${Uri(queryParameters: <String, String>{...query.filters(), 'format': 'csv'}).query}');
}

final refundsApiProvider = Provider<RefundsApi>((ref) => RefundsApi(ref.watch(appDependenciesProvider).apiClient));

final adminRefundsProvider = FutureProvider.autoDispose.family<SalesPage<RefundRow>, RefundQuery>(
  (ref, query) => ref.watch(refundsApiProvider).list(query),
);

final adminRefundSummaryProvider = FutureProvider.autoDispose<RefundSummary>((ref) => ref.watch(refundsApiProvider).summary());

/// Picks a proof file (name and bytes). Tests replace it.
Future<(String, Uint8List)?> Function() pickRefundProof = () async {
  final picked = await FilePicker.pickFiles(
    type: FileType.custom,
    allowedExtensions: const <String>['pdf', 'png', 'jpg', 'jpeg', 'txt'],
    withData: true,
  );
  final file = picked?.files.single;
  final bytes = file?.bytes;
  return file == null || bytes == null ? null : (file.name, bytes);
};

// ===== 3. THE SCREEN =====

class AdminRefundsPage extends ConsumerStatefulWidget {
  const AdminRefundsPage({
    this.initialOpenId,
    super.key,
  });

  final String? initialOpenId;

  @override
  ConsumerState<AdminRefundsPage> createState() => _AdminRefundsPageState();
}

class _AdminRefundsPageState extends ConsumerState<AdminRefundsPage> {
  final _search = TextEditingController();
  RefundQuery _query = const RefundQuery();
  final Set<String> _selected = <String>{};
  bool _asList = false;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    final openId = widget.initialOpenId?.trim();
    if (openId != null && openId.isNotEmpty) {
      Future<void>.microtask(() => _openInitial(openId));
    }
  }

  Future<void> _openInitial(String id) async {
    try {
      final res = await ref.read(refundsApiProvider).detail(id);
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (_) => _RefundDetailDialog(
          id: id,
          title: '${res['pnr'] ?? id}',
        ),
      );
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              AbraLocalizations.of(context).text(AbraStrings.stateNoLongerAvailable),
            ),
          ),
        );
      }
    }
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  void _set(RefundQuery query) => setState(() {
    _query = query;
    _selected.clear();
  });

  void _reload() {
    ref
      ..invalidate(adminRefundsProvider(_query))
      ..invalidate(adminRefundSummaryProvider);
  }

  Future<void> _run(Future<void> Function() action, String done) async {
    final messenger = ScaffoldMessenger.of(context);
    final l10n = AbraLocalizations.of(context);
    setState(() => _busy = true);
    try {
      await action();
      messenger.showSnackBar(SnackBar(content: Text(done)));
      _selected.clear();
      _reload();
    } on Object catch (error) {
      messenger.showSnackBar(SnackBar(content: Text(failureText(l10n, error))));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _export() async {
    final messenger = ScaffoldMessenger.of(context);
    try {
      final bytes = await ref.read(refundsApiProvider).export(_query);
      final stamp = DateTime.now().toIso8601String().substring(0, 10);
      downloadBytesFile('refunds-$stamp.csv', bytes, mimeType: 'text/csv');
    } on Object {
      messenger.showSnackBar(const SnackBar(content: Text('The file could not be made. Please try again.')));
    }
  }

  Future<void> _reject(RefundRow row) async {
    final api = ref.read(refundsApiProvider);
    final result = await showDialog<(String, List<String>)>(context: context, builder: (_) => _RejectDialog(api: api));
    if (result == null) return;
    await _run(() => api.reject(row.id, result.$1, result.$2), 'Refund rejected. The customer can read the reason.');
  }

  Future<void> _markPaid(RefundRow row) async {
    final reference = await showDialog<String>(context: context, builder: (_) => const _MarkPaidDialog());
    if (reference == null) return;
    await _run(() => ref.read(refundsApiProvider).markPaid(row.id, reference), 'Refund completed. Customer notified.');
  }

  Future<void> _view(RefundRow row) =>
      showDialog<void>(context: context, builder: (_) => _RefundDetailDialog(id: row.id, title: row.pnr));

  @override
  Widget build(BuildContext context) {
    final access = ref.watch(accessProvider);
    final canManage = access.can(PermissionKeys.refundsManage);
    final canExport = access.can(PermissionKeys.refundsExport);
    final page = ref.watch(adminRefundsProvider(_query));
    final summary = ref.watch(adminRefundSummaryProvider).value;
    return Scaffold(
      backgroundColor: Colors.transparent,
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(AbraSpacing.xl),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            SalesHeader(
              section: 'Sales',
              title: 'Refunds',
              help: 'Approve, track and retry refunds.',
              actions: <Widget>[
                if (canExport)
                  OutlinedButton.icon(onPressed: _export, icon: const Icon(Icons.download, size: 16), label: const Text('Export CSV')),
              ],
            ),
            const SizedBox(height: AbraSpacing.lg),
            Wrap(
              spacing: AbraSpacing.md,
              runSpacing: AbraSpacing.md,
              children: <Widget>[
                _NumberCard(icon: Icons.refresh, count: summary?.waiting, label: 'Waiting for approval', onTap: () => _set(_query.copyWith(status: 'INITIATED', page: 1))),
                _NumberCard(icon: Icons.schedule, count: summary?.processing, label: 'Processing', onTap: () => _set(_query.copyWith(status: 'PROCESSING', page: 1))),
                _NumberCard(icon: Icons.check, count: summary?.completed, label: 'Completed', onTap: () => _set(_query.copyWith(status: 'COMPLETED', page: 1))),
                _NumberCard(icon: Icons.error_outline, count: summary?.failed, label: 'Failed', onTap: () => _set(_query.copyWith(status: 'FAILED', page: 1))),
              ],
            ),
            const SizedBox(height: AbraSpacing.lg),
            Wrap(
              spacing: AbraSpacing.md,
              runSpacing: AbraSpacing.md,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: <Widget>[
                SizedBox(
                  width: 260,
                  child: TextField(
                    controller: _search,
                    decoration: const InputDecoration(labelText: 'Search', prefixIcon: Icon(Icons.search), isDense: true),
                    onSubmitted: (text) => _set(_query.copyWith(search: text, page: 1)),
                  ),
                ),
                _Choice(label: 'Status', value: _query.status, options: refundStatuses, onChanged: (v) => _set(_query.copyWith(status: v, page: 1))),
                _Choice(label: 'Paid by', value: _query.bearer, options: refundBearers, onChanged: (v) => _set(_query.copyWith(bearer: v, page: 1))),
                TextButton(
                  onPressed: () {
                    _search.clear();
                    _set(const RefundQuery());
                  },
                  child: const Text('Clear'),
                ),
                SegmentedButton<bool>(
                  segments: const <ButtonSegment<bool>>[
                    ButtonSegment<bool>(value: false, icon: Icon(Icons.table_rows_outlined), label: Text('Table')),
                    ButtonSegment<bool>(value: true, icon: Icon(Icons.view_agenda_outlined), label: Text('List')),
                  ],
                  selected: <bool>{_asList},
                  onSelectionChanged: (value) => setState(() => _asList = value.first),
                ),
              ],
            ),
            if (canManage && _selected.isNotEmpty) ...<Widget>[
              const SizedBox(height: AbraSpacing.md),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                decoration: const BoxDecoration(color: AbraColors.lightBlue, borderRadius: AbraRadius.large),
                child: Row(
                  children: <Widget>[
                    Text('${_selected.length} selected', style: const TextStyle(fontWeight: FontWeight.w700)),
                    const SizedBox(width: AbraSpacing.md),
                    FilledButton.icon(
                      onPressed: _busy
                          ? null
                          : () => _run(() async {
                              final result = await ref.read(refundsApiProvider).bulkApprove(_selected.toList());
                              if (!context.mounted) return;
                              ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('${result['approved']} refunds approved')));
                            }, 'Done'),
                      icon: const Icon(Icons.check, size: 16),
                      label: const Text('Approve selected'),
                    ),
                    const SizedBox(width: AbraSpacing.sm),
                    TextButton(onPressed: () => setState(_selected.clear), child: const Text('Deselect')),
                  ],
                ),
              ),
            ],
            const SizedBox(height: AbraSpacing.lg),
            AsyncValueView<SalesPage<RefundRow>>(
              value: page,
              onRetry: _reload,
              data: (context, data) => data.items.isEmpty
                  ? const Padding(
                      padding: EdgeInsets.all(AbraSpacing.xxl),
                      child: Center(child: Text('No refunds match these filters.', style: TextStyle(fontWeight: FontWeight.w700))),
                    )
                  : Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        if (_asList)
                          for (final row in data.items) _RefundCard(row: row, actions: _actions(row, canManage))
                        else
                          SalesTableCard(
                            child: DataTable(
                              columns: <DataColumn>[
                                if (canManage)
                                  DataColumn(
                                    label: Checkbox(
                                      value: data.items.where((r) => r.status == 'INITIATED').every((r) => _selected.contains(r.id)) &&
                                          data.items.any((r) => r.status == 'INITIATED'),
                                      onChanged: (on) => setState(() {
                                        for (final r in data.items.where((r) => r.status == 'INITIATED')) {
                                          on == true ? _selected.add(r.id) : _selected.remove(r.id);
                                        }
                                      }),
                                    ),
                                  ),
                                const DataColumn(label: Text('Refund')),
                                const DataColumn(label: Text('Customer')),
                                const DataColumn(label: Text('Amount')),
                                const DataColumn(label: Text('Reason')),
                                const DataColumn(label: Text('Proof')),
                                const DataColumn(label: Text('Paid by')),
                                const DataColumn(label: Text('Status')),
                                const DataColumn(label: Text('Started ▼')),
                                const DataColumn(label: Text('Actions')),
                              ],
                              rows: <DataRow>[
                                for (final row in data.items)
                                  DataRow(cells: <DataCell>[
                                    if (canManage)
                                      DataCell(Checkbox(
                                        value: _selected.contains(row.id),
                                        onChanged: row.status == 'INITIATED'
                                            ? (on) => setState(() => on == true ? _selected.add(row.id) : _selected.remove(row.id))
                                            : null,
                                      )),
                                    DataCell(_TwoLines(row.refundNo, row.pnr, bold: true)),
                                    DataCell(_TwoLines(row.customerName, row.customerPhone)),
                                    DataCell(_TwoLines(money(row.amountPaise), '${row.refundPercent}%')),
                                    DataCell(SizedBox(width: 200, child: Text(row.rejected ? (row.rejectReason ?? row.reason) : row.reason, maxLines: 2, overflow: TextOverflow.ellipsis))),
                                    DataCell(Text(row.proofCount == 0 ? '-' : '${row.proofCount} file${row.proofCount == 1 ? '' : 's'}')),
                                    DataCell(Text(readable(row.bearer))),
                                    DataCell(StatusWord(row.statusWord)),
                                    DataCell(Text(row.requestedAt == null ? '-' : dayTime(row.requestedAt!.toIso8601String()))),
                                    DataCell(Row(mainAxisSize: MainAxisSize.min, children: _actions(row, canManage))),
                                  ]),
                              ],
                            ),
                          ),
                        SalesPager(
                          firstIndex: data.firstIndex,
                          lastIndex: data.lastIndex,
                          total: data.total,
                          hasPrevious: data.hasPrevious,
                          hasNext: data.hasNext,
                          onPrevious: () => _set(_query.copyWith(page: _query.page - 1)),
                          onNext: () => _set(_query.copyWith(page: _query.page + 1)),
                        ),
                      ],
                    ),
            ),
          ],
        ),
      ),
    );
  }

  /// The demo's buttons per status: Approve and Reject, Mark paid, Retry. View is always there.
  List<Widget> _actions(RefundRow row, bool canManage) => <Widget>[
    TextButton(onPressed: () => _view(row), child: const Text('View')),
    if (canManage && row.status == 'INITIATED') ...<Widget>[
      TextButton.icon(
        onPressed: _busy ? null : () => _run(() => ref.read(refundsApiProvider).approve(row.id), 'Refund sent to the gateway'),
        icon: const Icon(Icons.check, size: 16, color: AbraColors.teal),
        label: const Text('Approve'),
      ),
      TextButton.icon(
        onPressed: _busy ? null : () => _reject(row),
        icon: const Icon(Icons.close, size: 16, color: AbraColors.orangeDark),
        label: const Text('Reject'),
      ),
    ],
    if (canManage && row.status == 'PROCESSING' && row.reference == null)
      TextButton.icon(onPressed: _busy ? null : () => _markPaid(row), icon: const Icon(Icons.check, size: 16), label: const Text('Mark paid')),
    if (canManage && row.status == 'FAILED' && !row.rejected)
      TextButton.icon(
        onPressed: _busy ? null : () => _run(() => ref.read(refundsApiProvider).retry(row.id), 'Retrying'),
        icon: const Icon(Icons.refresh, size: 16),
        label: const Text('Retry'),
      ),
  ];
}

// ===== 4. WIDGETS =====

class _NumberCard extends StatelessWidget {
  const _NumberCard({required this.icon, required this.count, required this.label, required this.onTap});

  final IconData icon;
  final int? count;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 220,
    child: Card(
      child: InkWell(
        onTap: onTap,
        borderRadius: AbraRadius.large,
        child: Padding(
          padding: const EdgeInsets.all(AbraSpacing.lg),
          child: Row(
            children: <Widget>[
              CircleAvatar(backgroundColor: AbraColors.lightBlue, child: Icon(icon, color: AbraColors.blue)),
              const SizedBox(width: AbraSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(count == null ? '-' : '$count', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
                    Text(label, style: const TextStyle(fontSize: 13)),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

class _Choice extends StatelessWidget {
  const _Choice({required this.label, required this.value, required this.options, required this.onChanged});

  final String label;
  final String value;
  final List<String> options;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 220,
    child: DropdownButtonFormField<String>(
      initialValue: value,
      isDense: true,
      isExpanded: true,
      decoration: InputDecoration(labelText: label, isDense: true),
      items: <DropdownMenuItem<String>>[
        const DropdownMenuItem<String>(value: '', child: Text('All')),
        for (final option in options) DropdownMenuItem<String>(value: option, child: Text(readable(option))),
      ],
      onChanged: (v) => onChanged(v ?? ''),
    ),
  );
}

class _TwoLines extends StatelessWidget {
  const _TwoLines(this.top, this.bottom, {this.bold = false});

  final String top;
  final String bottom;
  final bool bold;

  @override
  Widget build(BuildContext context) => Column(
    mainAxisAlignment: MainAxisAlignment.center,
    crossAxisAlignment: CrossAxisAlignment.start,
    children: <Widget>[
      Text(top, style: TextStyle(fontWeight: bold ? FontWeight.w700 : null)),
      if (bottom.isNotEmpty) Text(bottom, style: const TextStyle(fontSize: 12)),
    ],
  );
}

class _RefundCard extends StatelessWidget {
  const _RefundCard({required this.row, required this.actions});

  final RefundRow row;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) => Card(
    child: Padding(
      padding: const EdgeInsets.all(AbraSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(child: Text('${row.refundNo} · ${row.pnr}', style: const TextStyle(fontWeight: FontWeight.w700))),
              StatusWord(row.statusWord),
            ],
          ),
          const SizedBox(height: 4),
          Text('${row.customerName} · ${money(row.amountPaise)} (${row.refundPercent}%) · ${readable(row.bearer)}'),
          Text(row.rejected ? (row.rejectReason ?? row.reason) : row.reason, style: const TextStyle(fontSize: 12)),
          Wrap(children: actions),
        ],
      ),
    ),
  );
}

class _RefundDetailDialog extends ConsumerWidget {
  const _RefundDetailDialog({required this.id, required this.title});

  final String id;
  final String title;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final api = ref.read(refundsApiProvider);
    return AlertDialog(
      title: Text(title),
      content: SizedBox(
        width: 460,
        child: FutureBuilder<JsonMap>(
          future: api.detail(id),
          builder: (context, snap) {
            if (snap.hasError) return const Text('This refund could not be loaded.');
            final r = snap.data;
            if (r == null) return const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()));
            final proofs = <String>[
              if (r['proofs'] is List)
                for (final p in r['proofs']! as List<Object?>)
                  if (p is Map) '${p['name']}',
            ];
            final rows = <(String, String)>[
              ('Refund', '${r['refundNo']}'),
              ('Booking', '${r['pnr']}'),
              ('Customer', '${r['customerName']}'),
              ('Operator', '${r['operatorName']}'),
              ('Route', '${r['route']}'),
              ('Seats', (r['seatIds'] as List? ?? const <Object?>[]).join(', ')),
              ('Fare of the seats', money((r['farePaise'] as num?)?.toInt() ?? 0)),
              ('Cancellation charge', money((r['chargePaise'] as num?)?.toInt() ?? 0)),
              if (((r['taxAndFeePaise'] as num?)?.toInt() ?? 0) > 0) ('GST and fee back', money((r['taxAndFeePaise'] as num).toInt())),
              ('Refund', '${money((r['amountPaise'] as num?)?.toInt() ?? 0)} (${r['refundPercent']}%)'),
              ('Paid by', readable('${r['bearer']}')),
              ('Status', r['rejected'] == true ? 'Rejected: ${r['rejectReason']}' : readable('${r['status']}')),
              ('Reason', '${r['reason']}'),
              ('Reference', '${r['reference'] ?? '-'}'),
              ('Tries', '${r['attempts'] ?? 0}${r['lastError'] is String && '${r['lastError']}'.isNotEmpty ? ' (last error: ${r['lastError']})' : ''}'),
              ('Proof', proofs.isEmpty ? '-' : proofs.join(', ')),
            ];
            return SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  for (final (k, v) in rows)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          SizedBox(width: 150, child: Text(k, style: const TextStyle(fontSize: 13))),
                          Expanded(child: SelectableText(v, style: const TextStyle(fontWeight: FontWeight.w600))),
                        ],
                      ),
                    ),
                ],
              ),
            );
          },
        ),
      ),
      actions: <Widget>[TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Close'))],
    );
  }
}

/// "Reject refund": a reason the customer reads and a proof file (both required).
class _RejectDialog extends StatefulWidget {
  const _RejectDialog({required this.api});

  final RefundsApi api;

  @override
  State<_RejectDialog> createState() => _RejectDialogState();
}

class _RejectDialogState extends State<_RejectDialog> {
  final _reason = TextEditingController();
  final List<(String, String)> _files = <(String, String)>[];
  String? _problem;
  bool _uploading = false;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  Future<void> _add() async {
    final picked = await pickRefundProof();
    if (picked == null) return;
    setState(() => _uploading = true);
    try {
      final id = await widget.api.uploadProof(picked.$1, picked.$2);
      setState(() => _files.add((id, picked.$1)));
    } on Object {
      setState(() => _problem = 'The file could not be uploaded. Use a PDF, image or text file under 600 KB.');
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Reject refund'),
    content: SizedBox(
      width: 420,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          TextField(controller: _reason, minLines: 3, maxLines: 5, decoration: const InputDecoration(labelText: 'Reason (customer reads it) *')),
          const SizedBox(height: AbraSpacing.md),
          const Text('Proof for the rejection (screenshot or file) *', style: TextStyle(fontSize: 13)),
          const SizedBox(height: 4),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: <Widget>[
              for (final file in _files)
                InputChip(
                  avatar: const Icon(Icons.attach_file, size: 16),
                  label: Text(file.$2),
                  onDeleted: () => setState(() => _files.remove(file)),
                ),
              OutlinedButton.icon(
                onPressed: _uploading || _files.length >= 5 ? null : _add,
                icon: _uploading ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.upload_file, size: 16),
                label: const Text('Add file'),
              ),
            ],
          ),
          if (_problem != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_problem!, style: const TextStyle(color: AbraColors.orangeDark))),
        ],
      ),
    ),
    actions: <Widget>[
      TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancel')),
      FilledButton(
        style: FilledButton.styleFrom(backgroundColor: AbraColors.orangeDark),
        onPressed: () {
          if (_reason.text.trim().length < 3) return setState(() => _problem = 'Write why the refund is rejected');
          if (_files.isEmpty) return setState(() => _problem = 'Attach a proof for the rejection');
          Navigator.of(context).pop((_reason.text.trim(), _files.map((f) => f.$1).toList()));
        },
        child: const Text('Reject'),
      ),
    ],
  );
}

/// "Mark paid" for a refund paid outside the gateway: the bank reference is required.
class _MarkPaidDialog extends StatefulWidget {
  const _MarkPaidDialog();

  @override
  State<_MarkPaidDialog> createState() => _MarkPaidDialogState();
}

class _MarkPaidDialogState extends State<_MarkPaidDialog> {
  final _reference = TextEditingController();
  String? _problem;

  @override
  void dispose() {
    _reference.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Mark paid'),
    content: SizedBox(
      width: 380,
      child: TextField(
        controller: _reference,
        decoration: InputDecoration(labelText: 'Bank UTR *', hintText: 'UTR number', errorText: _problem),
      ),
    ),
    actions: <Widget>[
      TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancel')),
      FilledButton(
        onPressed: () {
          if (_reference.text.trim().length < 4) return setState(() => _problem = 'Enter the bank reference');
          Navigator.of(context).pop(_reference.text.trim());
        },
        child: const Text('Confirm payment'),
      ),
    ],
  );
}
