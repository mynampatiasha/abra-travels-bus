import 'package:dio/dio.dart' show FormData, MultipartFile;
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../app/providers.dart';
import '../../core/async_value_view.dart';
import '../../core/browser_files.dart';
import '../../core/failure_text.dart';
import 'admin_refunds_page.dart' show pickRefundProof;
import 'sales_api.dart';
import 'sales_widgets.dart';

/*
 * Admin Settlements (plan D.20, demo page `settlements`): four number cards, the list with
 * Search, Status, Operator and Mode, Generate, Payout file, GST statement (a DRAFT, never
 * accountant-approved), Export CSV, View (the lines), Approve, Hold, Release hold, Mark paid,
 * adjustments and the answers to operator queries. Every amount is whole paise from the server;
 * nothing here works a total out.
 */

const settlementStatuses = <String>['DRAFT', 'APPROVED', 'ON_HOLD', 'PROCESSING', 'PAID', 'FAILED', 'CARRIED'];
const settlementModes = <String>['AUTO_SPLIT', 'MANUAL'];

/// The words every GST statement carries.
const gstDraftNotice = 'DRAFT - NOT ACCOUNTANT-APPROVED';

@immutable
class SettlementRow {
  const SettlementRow({
    required this.id,
    required this.settlementNo,
    required this.operatorId,
    required this.operator,
    required this.cycleKey,
    required this.mode,
    required this.status,
    required this.grossPaise,
    required this.commissionPaise,
    required this.refundsPaise,
    required this.adjustmentsPaise,
    required this.carriedForwardPaise,
    required this.netPaise,
    required this.lineCount,
    required this.paymentReference,
    required this.queryOpen,
  });

  factory SettlementRow.fromJson(JsonMap json) => SettlementRow(
    id: '${json['id']}',
    settlementNo: '${json['settlementNo'] ?? ''}',
    operatorId: '${json['operatorId'] ?? ''}',
    operator: '${json['operator'] ?? ''}',
    cycleKey: '${json['cycleKey'] ?? ''}',
    mode: '${json['mode'] ?? ''}',
    status: '${json['status'] ?? ''}',
    grossPaise: (json['grossPaise'] as num?)?.toInt() ?? 0,
    commissionPaise: (json['commissionPaise'] as num?)?.toInt() ?? 0,
    refundsPaise: (json['refundsPaise'] as num?)?.toInt() ?? 0,
    adjustmentsPaise: (json['adjustmentsPaise'] as num?)?.toInt() ?? 0,
    carriedForwardPaise: (json['carriedForwardPaise'] as num?)?.toInt() ?? 0,
    netPaise: (json['netPaise'] as num?)?.toInt() ?? 0,
    lineCount: (json['lineCount'] as num?)?.toInt() ?? 0,
    paymentReference: json['paymentReference'] as String?,
    queryOpen: json['queryOpen'] == true,
  );

  final String id;
  final String settlementNo;
  final String operatorId;
  final String operator;
  final String cycleKey;
  final String mode;
  final String status;
  final int grossPaise;
  final int commissionPaise;
  final int refundsPaise;
  final int adjustmentsPaise;
  final int carriedForwardPaise;
  final int netPaise;
  final int lineCount;
  final String? paymentReference;
  final bool queryOpen;
}

@immutable
class SettlementCard {
  const SettlementCard({required this.count, required this.paise});

  factory SettlementCard.fromJson(Object? json) {
    final map = json is Map ? json : const <String, Object?>{};
    return SettlementCard(count: (map['count'] as num?)?.toInt() ?? 0, paise: (map['paise'] as num?)?.toInt() ?? 0);
  }

  final int count;
  final int paise;
}

@immutable
class SettlementSummary {
  const SettlementSummary({required this.stillToPay, required this.paidThisCycle, required this.waiting, required this.onHold});

  factory SettlementSummary.fromJson(JsonMap json) => SettlementSummary(
    stillToPay: SettlementCard.fromJson(json['stillToPay']),
    paidThisCycle: SettlementCard.fromJson(json['paidThisCycle']),
    waiting: SettlementCard.fromJson(json['waitingForApproval']),
    onHold: SettlementCard.fromJson(json['onHold']),
  );

  final SettlementCard stillToPay;
  final SettlementCard paidThisCycle;
  final SettlementCard waiting;
  final SettlementCard onHold;
}

@immutable
class SettlementQuery {
  const SettlementQuery({this.search = '', this.status = '', this.operatorId = '', this.mode = '', this.card = '', this.page = 1});

  static const pageSize = 20;
  final String search;
  final String status;
  final String operatorId;
  final String mode;
  final String card;
  final int page;

  SettlementQuery copyWith({String? search, String? status, String? operatorId, String? mode, String? card, int? page}) => SettlementQuery(
    search: search ?? this.search,
    status: status ?? this.status,
    operatorId: operatorId ?? this.operatorId,
    mode: mode ?? this.mode,
    card: card ?? this.card,
    page: page ?? this.page,
  );

  Map<String, String> filters() => <String, String>{
    if (search.trim().isNotEmpty) 'search': search.trim(),
    if (status.isNotEmpty) 'status': status,
    if (operatorId.isNotEmpty) 'operatorId': operatorId,
    if (mode.isNotEmpty) 'mode': mode,
    if (card.isNotEmpty) 'card': card,
  };

  @override
  bool operator ==(Object other) =>
      other is SettlementQuery &&
      other.search == search &&
      other.status == status &&
      other.operatorId == operatorId &&
      other.mode == mode &&
      other.card == card &&
      other.page == page;

  @override
  int get hashCode => Object.hash(search, status, operatorId, mode, card, page);
}

class SettlementsApi {
  SettlementsApi(this._client);

  final ApiClient _client;

  Future<SalesPage<SettlementRow>> list(SettlementQuery query) async {
    final response = await _client.get(
      'admin/settlements',
      query: <String, Object?>{...query.filters(), 'page': query.page, 'pageSize': SettlementQuery.pageSize},
    );
    final info = response.page;
    if (info == null) throw const AppException(ServerFailure());
    return SalesPage<SettlementRow>(items: response.decodeList(SettlementRow.fromJson), page: info.page, pageSize: info.pageSize, total: info.total);
  }

  Future<SettlementSummary> summary() async => (await _client.get('admin/settlements/summary')).decodeObject(SettlementSummary.fromJson);

  Future<JsonMap> detail(String id) async => (await _client.get('admin/settlements/${Uri.encodeComponent(id)}')).decodeObject((json) => json);

  Future<JsonMap> generate({required String cycle, String? from, String? to, String? operatorId}) async => (await _client.post(
    'admin/settlements/generate',
    body: <String, Object?>{'cycle': cycle, 'from': ?from, 'to': ?to, 'operatorId': ?operatorId},
  )).decodeObject((json) => json);

  Future<void> approve(String id) => _client.post('admin/settlements/${Uri.encodeComponent(id)}/approve');

  Future<void> hold(String id, String reason, List<String> proofFileIds) => _client.post(
    'admin/settlements/${Uri.encodeComponent(id)}/hold',
    body: <String, Object?>{'reason': reason, if (proofFileIds.isNotEmpty) 'proofFileIds': proofFileIds},
  );

  Future<void> releaseHold(String id) => _client.post('admin/settlements/${Uri.encodeComponent(id)}/release-hold');

  Future<void> markPaid(String id, String reference) =>
      _client.post('admin/settlements/${Uri.encodeComponent(id)}/mark-paid', body: <String, Object?>{'reference': reference});

  Future<void> adjust(String id, int amountPaise, String reason) => _client.post(
    'admin/settlements/adjustments',
    body: <String, Object?>{'settlementId': id, 'amountPaise': amountPaise, 'reason': reason},
  );

  Future<void> reply(String id, String queryId, String reply) => _client.post(
    'admin/settlements/${Uri.encodeComponent(id)}/queries/${Uri.encodeComponent(queryId)}/reply',
    body: <String, Object?>{'reply': reply},
  );

  Future<String> uploadProof(String name, Uint8List bytes) async {
    final response = await _client.postForm(
      'files/proofs',
      FormData.fromMap(<String, Object?>{'file': MultipartFile.fromBytes(bytes, filename: name)}),
    );
    return response.decodeObject((json) => '${json['id']}');
  }

  Future<List<(String, String)>> operators() async {
    final response = await _client.get('admin/operators', query: const <String, Object?>{'page': 1, 'pageSize': 100});
    return response.decodeList((json) => ('${json['id']}', '${json['displayName'] ?? json['companyName'] ?? json['name'] ?? ''}'));
  }

  Future<Uint8List> export(SettlementQuery query) =>
      _client.getBytes('admin/settlements/export?${Uri(queryParameters: <String, String>{...query.filters(), 'format': 'csv'}).query}');

  Future<Uint8List> payoutFile() => _client.getBytes('admin/settlements/payout-file');

  /// The payout file and how many approved settlements it left out (bank account not verified).
  Future<({Uint8List bytes, int skipped})> payoutFileWithSkipped() async {
    final file = await _client.getBytesWithHeaders('admin/settlements/payout-file');
    return (bytes: file.bytes, skipped: int.tryParse(file.headers['x-skipped-count'] ?? '') ?? 0);
  }

  Future<Uint8List> gstStatement() => _client.getBytes('admin/settlements/gst-statement');

  Future<Uint8List> statementPdf(String id) => _client.getBytes('admin/settlements/${Uri.encodeComponent(id)}/statement.pdf');
}

final settlementsApiProvider = Provider<SettlementsApi>((ref) => SettlementsApi(ref.watch(appDependenciesProvider).apiClient));

final adminSettlementsProvider = FutureProvider.autoDispose.family<SalesPage<SettlementRow>, SettlementQuery>(
  (ref, query) => ref.watch(settlementsApiProvider).list(query),
);

final adminSettlementSummaryProvider = FutureProvider.autoDispose<SettlementSummary>((ref) => ref.watch(settlementsApiProvider).summary());

final settlementOperatorsProvider = FutureProvider.autoDispose<List<(String, String)>>((ref) async {
  try {
    return await ref.watch(settlementsApiProvider).operators();
  } on Object {
    return const <(String, String)>[];
  }
});

String _cycleText(String key) => key.replaceFirst('..', ' to ');

class AdminSettlementsPage extends ConsumerStatefulWidget {
  const AdminSettlementsPage({
    this.initialOpenId,
    super.key,
  });

  final String? initialOpenId;

  @override
  ConsumerState<AdminSettlementsPage> createState() => _AdminSettlementsPageState();
}

class _AdminSettlementsPageState extends ConsumerState<AdminSettlementsPage> {
  final _search = TextEditingController();
  SettlementQuery _query = const SettlementQuery();
  // The viewer's Table/List choice; null until they pick one (then the width decides)
  AbraView? _shown;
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
      final res = await ref.read(settlementsApiProvider).detail(id);
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (_) => _SettlementDetailDialog(
          id: id,
          title: '${res['settlementNo'] ?? id}',
          onChanged: _reload,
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

  void _set(SettlementQuery query) => setState(() => _query = query);

  void _reload() {
    ref
      ..invalidate(adminSettlementsProvider(_query))
      ..invalidate(adminSettlementSummaryProvider);
  }

  Future<void> _run(Future<void> Function() action, String done) async {
    final messenger = ScaffoldMessenger.of(context);
    final l10n = AbraLocalizations.of(context);
    setState(() => _busy = true);
    try {
      await action();
      messenger.showSnackBar(SnackBar(content: Text(done)));
      _reload();
    } on Object catch (error) {
      messenger.showSnackBar(SnackBar(content: Text(failureText(l10n, error))));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _download(Future<Uint8List> Function() make, String name, String mime, String done) async {
    final messenger = ScaffoldMessenger.of(context);
    try {
      final bytes = await make();
      downloadBytesFile(name, bytes, mimeType: mime);
      messenger.showSnackBar(SnackBar(content: Text(done)));
    } on Object {
      messenger.showSnackBar(const SnackBar(content: Text('The file could not be made. Please try again.')));
    }
  }

  /// The payout file, telling the admin when settlements were left out of it (unverified bank).
  Future<void> _downloadPayoutFile() async {
    final messenger = ScaffoldMessenger.of(context);
    try {
      final file = await ref.read(settlementsApiProvider).payoutFileWithSkipped();
      downloadBytesFile('payout-file-${DateTime.now().toIso8601String().substring(0, 10)}.csv', file.bytes, mimeType: 'text/csv');
      final left = file.skipped == 0
          ? ''
          : ' ${file.skipped} approved settlement${file.skipped == 1 ? ' was' : 's were'} left out: bank account not verified.';
      messenger.showSnackBar(SnackBar(content: Text('Payout file downloaded. It holds bank account numbers: keep it safe.$left')));
    } on Object {
      messenger.showSnackBar(const SnackBar(content: Text('The file could not be made. Please try again.')));
    }
  }

  Future<void> _generate() async {
    final api = ref.read(settlementsApiProvider);
    final operators = await ref.read(settlementOperatorsProvider.future);
    if (!mounted) return;
    final choice = await showDialog<_GenerateChoice>(context: context, builder: (_) => _GenerateDialog(operators: operators));
    if (choice == null) return;
    await _run(() async {
      final result = await api.generate(cycle: choice.cycle, from: choice.from, to: choice.to, operatorId: choice.operatorId);
      final made = (result['operators'] as List<Object?>? ?? const <Object?>[]).where((o) => o is Map && (o['outcome'] == 'CREATED' || o['outcome'] == 'REFRESHED')).length;
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(made == 0 ? 'Nothing new to settle for this cycle.' : '$made settlement${made == 1 ? '' : 's'} generated or refreshed.')));
    }, 'Done');
  }

  Future<void> _hold(SettlementRow row) async {
    final api = ref.read(settlementsApiProvider);
    final result = await showDialog<(String, List<String>)>(context: context, builder: (_) => _HoldDialog(api: api));
    if (result == null) return;
    await _run(() => api.hold(row.id, result.$1, result.$2), 'Settlement ${row.settlementNo} is on hold.');
  }

  Future<void> _markPaid(SettlementRow row) async {
    final reference = await showDialog<String>(context: context, builder: (_) => const _ReferenceDialog());
    if (reference == null) return;
    await _run(() => ref.read(settlementsApiProvider).markPaid(row.id, reference), '${row.settlementNo} marked paid.');
  }

  Future<void> _view(SettlementRow row) => showDialog<void>(
    context: context,
    builder: (_) => _SettlementDetailDialog(id: row.id, title: row.settlementNo, onChanged: _reload),
  );

  List<Widget> _actions(SettlementRow row, {required bool canManage, required bool canPay}) => <Widget>[
    TextButton(onPressed: () => _view(row), child: const Text('View')),
    if (canManage && row.status == 'DRAFT')
      TextButton.icon(
        onPressed: _busy ? null : () => _run(() => ref.read(settlementsApiProvider).approve(row.id), '${row.settlementNo} approved.'),
        icon: const Icon(Icons.check, size: 16, color: AbraColors.teal),
        label: const Text('Approve'),
      ),
    if (canManage && (row.status == 'DRAFT' || row.status == 'APPROVED' || row.status == 'FAILED'))
      TextButton.icon(onPressed: _busy ? null : () => _hold(row), icon: const Icon(Icons.pause_circle_outline, size: 16), label: const Text('Hold')),
    if (canManage && row.status == 'ON_HOLD')
      TextButton.icon(
        onPressed: _busy ? null : () => _run(() => ref.read(settlementsApiProvider).releaseHold(row.id), 'Hold released.'),
        icon: const Icon(Icons.play_circle_outline, size: 16),
        label: const Text('Release hold'),
      ),
    if (canPay && (row.status == 'APPROVED' || row.status == 'FAILED'))
      TextButton.icon(onPressed: _busy ? null : () => _markPaid(row), icon: const Icon(Icons.payments_outlined, size: 16), label: const Text('Mark paid')),
  ];

  @override
  Widget build(BuildContext context) {
    final access = ref.watch(accessProvider);
    final canManage = access.can(PermissionKeys.settlementsManage);
    final canPay = access.can(PermissionKeys.settlementsPay);
    final canGst = access.can(PermissionKeys.settlementsGst);
    final canExport = access.can(PermissionKeys.settlementsExport);
    final page = ref.watch(adminSettlementsProvider(_query));
    final summary = ref.watch(adminSettlementSummaryProvider).value;
    final operators = ref.watch(settlementOperatorsProvider).value ?? const <(String, String)>[];
    final api = ref.read(settlementsApiProvider);
    return Scaffold(
      backgroundColor: Colors.transparent,
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(AbraSpacing.xl),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            SalesHeader(
              section: 'Sales',
              title: 'Settlements',
              help: 'What each operator is paid: payments, less commission, less the refunds it bore.',
              actions: <Widget>[
                if (canManage) FilledButton.icon(onPressed: _busy ? null : _generate, icon: const Icon(Icons.add, size: 16), label: const Text('Generate')),
                if (canPay) ...<Widget>[
                  const SizedBox(width: 8),
                  OutlinedButton.icon(
                    onPressed: _downloadPayoutFile,
                    icon: const Icon(Icons.account_balance, size: 16),
                    label: const Text('Payout file'),
                  ),
                ],
                if (canGst) ...<Widget>[
                  const SizedBox(width: 8),
                  OutlinedButton.icon(
                    onPressed: () => _download(api.gstStatement, 'gst-statement-DRAFT-${DateTime.now().toIso8601String().substring(0, 10)}.csv', 'text/csv', 'GST statement downloaded. $gstDraftNotice: do not file from it.'),
                    icon: const Icon(Icons.receipt_long, size: 16),
                    label: const Text('GST statement (draft)'),
                  ),
                ],
                if (canExport) ...<Widget>[
                  const SizedBox(width: 8),
                  OutlinedButton.icon(
                    onPressed: () => _download(() => api.export(_query), 'settlements-${DateTime.now().toIso8601String().substring(0, 10)}.csv', 'text/csv', 'Export downloaded.'),
                    icon: const Icon(Icons.download, size: 16),
                    label: const Text('Export CSV'),
                  ),
                ],
              ],
            ),
            const SizedBox(height: AbraSpacing.lg),
            Wrap(
              spacing: AbraSpacing.md,
              runSpacing: AbraSpacing.md,
              children: <Widget>[
                _NumberCard(icon: Icons.hourglass_bottom, value: summary == null ? null : money(summary.stillToPay.paise), sub: summary == null ? null : '${summary.stillToPay.count} settlements', label: 'Still to pay', onTap: () => _set(_query.copyWith(card: 'STILL_TO_PAY', status: '', page: 1))),
                _NumberCard(icon: Icons.check_circle_outline, value: summary == null ? null : money(summary.paidThisCycle.paise), sub: summary == null ? null : '${summary.paidThisCycle.count} settlements', label: 'Paid this cycle', onTap: () => _set(_query.copyWith(card: 'PAID', status: '', page: 1))),
                _NumberCard(icon: Icons.rule, value: summary == null ? null : money(summary.waiting.paise), sub: summary == null ? null : '${summary.waiting.count} settlements', label: 'Waiting for approval', onTap: () => _set(_query.copyWith(card: 'WAITING', status: '', page: 1))),
                _NumberCard(icon: Icons.pause_circle_outline, value: summary == null ? null : money(summary.onHold.paise), sub: summary == null ? null : '${summary.onHold.count} settlements', label: 'On hold', onTap: () => _set(_query.copyWith(card: 'ON_HOLD', status: '', page: 1))),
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
                _Choice(label: 'Status', value: _query.status, options: <(String, String)>[for (final s in settlementStatuses) (s, readable(s))], onChanged: (v) => _set(_query.copyWith(status: v, card: '', page: 1))),
                _Choice(label: 'Operator', value: _query.operatorId, options: operators, onChanged: (v) => _set(_query.copyWith(operatorId: v, page: 1))),
                _Choice(label: 'Mode', value: _query.mode, options: const <(String, String)>[('AUTO_SPLIT', 'Automatic'), ('MANUAL', 'Manual')], onChanged: (v) => _set(_query.copyWith(mode: v, page: 1))),
                TextButton(
                  onPressed: () {
                    _search.clear();
                    _set(const SettlementQuery());
                  },
                  child: const Text('Clear'),
                ),
                AbraViewSwitch(
                  key: const Key('settlementsViewSwitch'),
                  view: AbraViewSwitch.resolveFor(context, _shown),
                  onChanged: (v) => setState(() => _shown = v),
                ),
              ],
            ),
            const SizedBox(height: AbraSpacing.lg),
            AsyncValueView<SalesPage<SettlementRow>>(
              value: page,
              onRetry: _reload,
              data: (context, data) => data.items.isEmpty
                  ? const Padding(
                      padding: EdgeInsets.all(AbraSpacing.xxl),
                      child: Center(child: Text('No settlements match these filters.', style: TextStyle(fontWeight: FontWeight.w700))),
                    )
                  : Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        if (AbraViewSwitch.resolveFor(context, _shown) == AbraView.list)
                          for (final row in data.items)
                            Card(
                              child: Padding(
                                padding: const EdgeInsets.all(AbraSpacing.lg),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: <Widget>[
                                    Row(children: <Widget>[Expanded(child: Text('${row.settlementNo} · ${row.operator}', style: const TextStyle(fontWeight: FontWeight.w700))), StatusWord(row.status)]),
                                    Text('${_cycleText(row.cycleKey)} · net ${money(row.netPaise)} · ${readable(row.mode)}'),
                                    Wrap(children: _actions(row, canManage: canManage, canPay: canPay)),
                                  ],
                                ),
                              ),
                            )
                        else
                          SalesTableCard(
                            child: DataTable(
                              // A click on a row opens it, like the View button (no selection boxes)
                              showCheckboxColumn: false,
                              columns: const <DataColumn>[
                                DataColumn(label: Text('Settlement')),
                                DataColumn(label: Text('Operator')),
                                DataColumn(label: Text('Gross')),
                                DataColumn(label: Text('Commission')),
                                DataColumn(label: Text('Refunds')),
                                DataColumn(label: Text('Net payable')),
                                DataColumn(label: Text('Mode')),
                                DataColumn(label: Text('Status')),
                                DataColumn(label: Text('Actions')),
                              ],
                              rows: <DataRow>[
                                for (final row in data.items)
                                  DataRow(onSelectChanged: (_) => _view(row), cells: <DataCell>[
                                    DataCell(Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[Text(row.settlementNo, style: const TextStyle(fontWeight: FontWeight.w700)), Text(_cycleText(row.cycleKey), style: const TextStyle(fontSize: 12))])),
                                    DataCell(Text(row.operator)),
                                    DataCell(Text(money(row.grossPaise))),
                                    DataCell(Text(money(row.commissionPaise))),
                                    DataCell(Text(money(row.refundsPaise))),
                                    DataCell(Text(money(row.netPaise), style: const TextStyle(fontWeight: FontWeight.w700))),
                                    DataCell(Text(readable(row.mode))),
                                    DataCell(Row(mainAxisSize: MainAxisSize.min, children: <Widget>[StatusWord(row.status), if (row.queryOpen) const Padding(padding: EdgeInsets.only(left: 6), child: Tooltip(message: 'The operator asked a question', child: Icon(Icons.help_outline, size: 16, color: AbraColors.orange)))])),
                                    DataCell(Row(mainAxisSize: MainAxisSize.min, children: _actions(row, canManage: canManage, canPay: canPay))),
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
}

class _NumberCard extends StatelessWidget {
  const _NumberCard({required this.icon, required this.value, required this.sub, required this.label, required this.onTap});

  final IconData icon;
  final String? value;
  final String? sub;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 240,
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
                    Text(value ?? '-', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
                    Text(label, style: const TextStyle(fontSize: 13)),
                    if (sub != null) Text(sub!, style: const TextStyle(fontSize: 11)),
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
  final List<(String, String)> options;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 220,
    child: DropdownButtonFormField<String>(
      initialValue: options.any((o) => o.$1 == value) ? value : '',
      isDense: true,
      isExpanded: true,
      decoration: InputDecoration(labelText: label, isDense: true),
      items: <DropdownMenuItem<String>>[
        const DropdownMenuItem<String>(value: '', child: Text('All')),
        for (final option in options) DropdownMenuItem<String>(value: option.$1, child: Text(option.$2)),
      ],
      onChanged: (v) => onChanged(v ?? ''),
    ),
  );
}

// ===== dialogs =====

@immutable
class _GenerateChoice {
  const _GenerateChoice({required this.cycle, this.from, this.to, this.operatorId});

  final String cycle;
  final String? from;
  final String? to;
  final String? operatorId;
}

class _GenerateDialog extends StatefulWidget {
  const _GenerateDialog({required this.operators});

  final List<(String, String)> operators;

  @override
  State<_GenerateDialog> createState() => _GenerateDialogState();
}

class _GenerateDialogState extends State<_GenerateDialog> {
  String _cycle = 'LAST_7_DAYS';
  String _operator = '';
  final _from = TextEditingController();
  final _to = TextEditingController();
  String? _problem;

  @override
  void dispose() {
    _from.dispose();
    _to.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Generate settlements'),
    content: SizedBox(
      width: 420,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          DropdownButtonFormField<String>(
            initialValue: _cycle,
            decoration: const InputDecoration(labelText: 'Cycle'),
            items: const <DropdownMenuItem<String>>[
              DropdownMenuItem<String>(value: 'LAST_7_DAYS', child: Text('Last 7 days')),
              DropdownMenuItem<String>(value: 'LAST_14_DAYS', child: Text('Last 14 days')),
              DropdownMenuItem<String>(value: 'CUSTOM', child: Text('Custom range')),
            ],
            onChanged: (v) => setState(() => _cycle = v ?? 'LAST_7_DAYS'),
          ),
          if (_cycle == 'CUSTOM') ...<Widget>[
            TextField(controller: _from, decoration: const InputDecoration(labelText: 'From (YYYY-MM-DD)')),
            TextField(controller: _to, decoration: const InputDecoration(labelText: 'To (YYYY-MM-DD)')),
          ],
          DropdownButtonFormField<String>(
            initialValue: _operator,
            isExpanded: true,
            decoration: const InputDecoration(labelText: 'Operator'),
            items: <DropdownMenuItem<String>>[
              const DropdownMenuItem<String>(value: '', child: Text('All operators')),
              for (final o in widget.operators) DropdownMenuItem<String>(value: o.$1, child: Text(o.$2)),
            ],
            onChanged: (v) => setState(() => _operator = v ?? ''),
          ),
          const SizedBox(height: 8),
          const Text('Only trips that ended and have waited the hold days are included. Running it again never counts anything twice.', style: TextStyle(fontSize: 12)),
          if (_problem != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_problem!, style: const TextStyle(color: AbraColors.orangeDark))),
        ],
      ),
    ),
    actions: <Widget>[
      TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancel')),
      FilledButton(
        onPressed: () {
          final date = RegExp(r'^\d{4}-\d{2}-\d{2}$');
          if (_cycle == 'CUSTOM' && (!date.hasMatch(_from.text.trim()) || !date.hasMatch(_to.text.trim()))) {
            return setState(() => _problem = 'Enter both dates like 2026-10-01');
          }
          Navigator.of(context).pop(
            _GenerateChoice(
              cycle: _cycle,
              from: _cycle == 'CUSTOM' ? _from.text.trim() : null,
              to: _cycle == 'CUSTOM' ? _to.text.trim() : null,
              operatorId: _operator.isEmpty ? null : _operator,
            ),
          );
        },
        child: const Text('Generate'),
      ),
    ],
  );
}

class _HoldDialog extends StatefulWidget {
  const _HoldDialog({required this.api});

  final SettlementsApi api;

  @override
  State<_HoldDialog> createState() => _HoldDialogState();
}

class _HoldDialogState extends State<_HoldDialog> {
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
    title: const Text('Put on hold'),
    content: SizedBox(
      width: 420,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          TextField(controller: _reason, minLines: 3, maxLines: 5, decoration: const InputDecoration(labelText: 'Reason *')),
          const SizedBox(height: AbraSpacing.md),
          const Text('Proof (optional file)', style: TextStyle(fontSize: 13)),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: <Widget>[
              for (final file in _files) InputChip(avatar: const Icon(Icons.attach_file, size: 16), label: Text(file.$2), onDeleted: () => setState(() => _files.remove(file))),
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
        onPressed: () {
          if (_reason.text.trim().length < 3) return setState(() => _problem = 'Write why the settlement is on hold');
          Navigator.of(context).pop((_reason.text.trim(), _files.map((f) => f.$1).toList()));
        },
        child: const Text('Hold'),
      ),
    ],
  );
}

class _ReferenceDialog extends StatefulWidget {
  const _ReferenceDialog();

  @override
  State<_ReferenceDialog> createState() => _ReferenceDialogState();
}

class _ReferenceDialogState extends State<_ReferenceDialog> {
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
      child: TextField(controller: _reference, decoration: InputDecoration(labelText: 'Bank UTR *', hintText: 'UTR number', errorText: _problem)),
    ),
    actions: <Widget>[
      TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancel')),
      FilledButton(
        onPressed: () {
          if (_reference.text.trim().length < 3) return setState(() => _problem = 'Enter the bank reference');
          Navigator.of(context).pop(_reference.text.trim());
        },
        child: const Text('Confirm payment'),
      ),
    ],
  );
}

class _SettlementDetailDialog extends ConsumerStatefulWidget {
  const _SettlementDetailDialog({required this.id, required this.title, required this.onChanged});

  final String id;
  final String title;
  final VoidCallback onChanged;

  @override
  ConsumerState<_SettlementDetailDialog> createState() => _SettlementDetailDialogState();
}

class _SettlementDetailDialogState extends ConsumerState<_SettlementDetailDialog> {
  late Future<JsonMap> _future = ref.read(settlementsApiProvider).detail(widget.id);

  void _refresh() => setState(() => _future = ref.read(settlementsApiProvider).detail(widget.id));

  Future<void> _adjust() async {
    final api = ref.read(settlementsApiProvider);
    final result = await showDialog<(int, String)>(context: context, builder: (_) => const _AdjustDialog());
    if (result == null || !mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    final l10n = AbraLocalizations.of(context);
    try {
      await api.adjust(widget.id, result.$1, result.$2);
      widget.onChanged();
      _refresh();
    } on Object catch (error) {
      messenger.showSnackBar(SnackBar(content: Text(failureText(l10n, error))));
    }
  }

  Future<void> _reply(String queryId) async {
    final text = await showDialog<String>(context: context, builder: (_) => const _ReplyDialog());
    if (text == null || !mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    final l10n = AbraLocalizations.of(context);
    try {
      await ref.read(settlementsApiProvider).reply(widget.id, queryId, text);
      widget.onChanged();
      _refresh();
    } on Object catch (error) {
      messenger.showSnackBar(SnackBar(content: Text(failureText(l10n, error))));
    }
  }

  @override
  Widget build(BuildContext context) {
    final access = ref.watch(accessProvider);
    final canManage = access.can(PermissionKeys.settlementsManage);
    final canExport = access.can(PermissionKeys.settlementsExport);
    return AlertDialog(
      title: Text(widget.title),
      content: SizedBox(
        width: 760,
        child: FutureBuilder<JsonMap>(
          future: _future,
          builder: (context, snap) {
            if (snap.hasError) return const Text('This settlement could not be loaded.');
            final s = snap.data;
            if (s == null) return const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()));
            int paise(String key) => (s[key] as num?)?.toInt() ?? 0;
            final lines = (s['lines'] as List<Object?>? ?? const <Object?>[]).whereType<Map<String, Object?>>().toList();
            final queries = (s['queries'] as List<Object?>? ?? const <Object?>[]).whereType<Map<String, Object?>>().toList();
            final hold = s['hold'] as Map<String, Object?>?;
            final summary = <(String, String)>[
              ('Operator', '${s['operator']}'),
              ('Cycle', _cycleText('${s['cycleKey']}')),
              ('Status', readable('${s['status']}')),
              ('Gross (fare paid by customers)', money(paise('grossPaise'))),
              ('Commission', '- ${money(paise('commissionPaise'))}'),
              ('Refunds the operator bore', '- ${money(paise('refundsPaise'))}'),
              ('Adjustments', money(paise('adjustmentsPaise'))),
              ('Carried forward', money(paise('carriedForwardPaise'))),
              ('Net payable', money(paise('netPaise'))),
              if (s['paymentReference'] != null) ('Paid, reference', '${s['paymentReference']}'),
              if (hold != null) ('On hold because', '${hold['reason']}'),
            ];
            return SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  for (final (k, v) in summary)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 3),
                      child: Row(children: <Widget>[SizedBox(width: 230, child: Text(k, style: const TextStyle(fontSize: 13))), Expanded(child: SelectableText(v, style: const TextStyle(fontWeight: FontWeight.w600)))]),
                    ),
                  const SizedBox(height: 4),
                  const Text('net = gross - commission - refunds + adjustments + carried forward', style: TextStyle(fontSize: 11)),
                  const SizedBox(height: AbraSpacing.md),
                  const Text('Booking lines', style: TextStyle(fontWeight: FontWeight.w700)),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: DataTable(
                      columns: const <DataColumn>[
                        DataColumn(label: Text('PNR')),
                        DataColumn(label: Text('Route')),
                        DataColumn(label: Text('Fare')),
                        DataColumn(label: Text('Commission')),
                        DataColumn(label: Text('Refund')),
                        DataColumn(label: Text('Operator gets')),
                      ],
                      rows: <DataRow>[
                        for (final l in lines)
                          DataRow(cells: <DataCell>[
                            DataCell(Text('${l['kind'] == 'REFUND' ? 'Refund · ' : ''}${l['pnr']}')),
                            DataCell(Text('${l['route'] ?? ''}')),
                            DataCell(Text(money((l['farePaise'] as num?)?.toInt() ?? 0))),
                            DataCell(Text(money((l['commissionPaise'] as num?)?.toInt() ?? 0))),
                            DataCell(Text(money((l['refundPaise'] as num?)?.toInt() ?? 0))),
                            DataCell(Text(money((l['operatorGetsPaise'] as num?)?.toInt() ?? 0))),
                          ]),
                      ],
                    ),
                  ),
                  if (queries.isNotEmpty) ...<Widget>[
                    const SizedBox(height: AbraSpacing.md),
                    const Text('Operator queries', style: TextStyle(fontWeight: FontWeight.w700)),
                    for (final q in queries)
                      ListTile(
                        dense: true,
                        title: Text('${q['text']}'),
                        subtitle: Text(q['reply'] == null ? 'Waiting for your answer' : 'Answered: ${q['reply']}'),
                        trailing: q['reply'] == null && canManage ? TextButton(onPressed: () => _reply('${q['queryId']}'), child: const Text('Reply')) : null,
                      ),
                  ],
                ],
              ),
            );
          },
        ),
      ),
      actions: <Widget>[
        if (canManage)
          FutureBuilder<JsonMap>(
            future: _future,
            builder: (context, snap) => snap.data?['status'] == 'DRAFT'
                ? TextButton.icon(onPressed: _adjust, icon: const Icon(Icons.tune, size: 16), label: const Text('Add adjustment'))
                : const SizedBox.shrink(),
          ),
        if (canExport)
          TextButton.icon(
            onPressed: () async {
              final bytes = await ref.read(settlementsApiProvider).statementPdf(widget.id);
              downloadBytesFile('${widget.title}-statement.pdf', bytes, mimeType: 'application/pdf');
            },
            icon: const Icon(Icons.picture_as_pdf, size: 16),
            label: const Text('Download statement'),
          ),
        TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Close')),
      ],
    );
  }
}

class _AdjustDialog extends StatefulWidget {
  const _AdjustDialog();

  @override
  State<_AdjustDialog> createState() => _AdjustDialogState();
}

class _AdjustDialogState extends State<_AdjustDialog> {
  final _amount = TextEditingController();
  final _reason = TextEditingController();
  String? _problem;

  @override
  void dispose() {
    _amount.dispose();
    _reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Add adjustment'),
    content: SizedBox(
      width: 380,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          TextField(controller: _amount, keyboardType: const TextInputType.numberWithOptions(signed: true, decimal: true), decoration: const InputDecoration(labelText: 'Amount in rupees (minus takes away) *')),
          TextField(controller: _reason, decoration: InputDecoration(labelText: 'Reason *', errorText: _problem)),
        ],
      ),
    ),
    actions: <Widget>[
      TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancel')),
      FilledButton(
        onPressed: () {
          final rupees = double.tryParse(_amount.text.trim());
          if (rupees == null || rupees == 0) return setState(() => _problem = 'Enter an amount that is not zero');
          if (_reason.text.trim().length < 3) return setState(() => _problem = 'Write the reason');
          Navigator.of(context).pop(((rupees * 100).round(), _reason.text.trim()));
        },
        child: const Text('Add'),
      ),
    ],
  );
}

class _ReplyDialog extends StatefulWidget {
  const _ReplyDialog();

  @override
  State<_ReplyDialog> createState() => _ReplyDialogState();
}

class _ReplyDialogState extends State<_ReplyDialog> {
  final _text = TextEditingController();

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Reply to the operator'),
    content: SizedBox(width: 380, child: TextField(controller: _text, minLines: 3, maxLines: 5, decoration: const InputDecoration(labelText: 'Reply *'))),
    actions: <Widget>[
      TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancel')),
      FilledButton(onPressed: () => _text.text.trim().length < 2 ? null : Navigator.of(context).pop(_text.text.trim()), child: const Text('Send')),
    ],
  );
}
