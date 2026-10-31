import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';
import '../../core/failure_text.dart';
import 'admin_coupons_api.dart';

/// An offer an operator asked for, as `GET /admin/offer-requests` sends it.
@immutable
class OfferRequestRecord {
  const OfferRequestRecord({
    required this.id,
    required this.operatorName,
    required this.code,
    required this.title,
    required this.reason,
    required this.discountType,
    required this.value,
    required this.maxDiscountPaise,
    required this.usageLimit,
    required this.startsAt,
    required this.endsAt,
    required this.status,
    required this.decisionNote,
  });

  final String id;
  final String operatorName;
  final String code;
  final String title;
  final String? reason;
  final String discountType;
  final int value;
  final int? maxDiscountPaise;
  final int usageLimit;
  final DateTime startsAt;
  final DateTime endsAt;

  /// `PENDING`, `APPROVED`, `REJECTED` or `CANCELLED`.
  final String status;
  final String? decisionNote;

  String get discountText {
    if (discountType != 'PERCENT') return rupees(value);
    final cap = maxDiscountPaise;
    return cap == null ? '$value%' : '$value% up to ${rupees(cap)}';
  }

  static String rupees(int paise) => paise % 100 == 0 ? 'Rs ${paise ~/ 100}' : 'Rs ${(paise / 100).toStringAsFixed(2)}';

  static OfferRequestRecord fromJson(JsonMap json) => OfferRequestRecord(
    id: '${json['id']}',
    operatorName: '${json['operatorName'] ?? ''}',
    code: '${json['code']}',
    title: '${json['title']}',
    reason: json['reason'] as String?,
    discountType: '${json['discountType']}',
    value: (json['value'] as num?)?.toInt() ?? 0,
    maxDiscountPaise: (json['maxDiscountPaise'] as num?)?.toInt(),
    usageLimit: (json['usageLimit'] as num?)?.toInt() ?? 0,
    startsAt: DateTime.parse('${json['startsAt']}').toLocal(),
    endsAt: DateTime.parse('${json['endsAt']}').toLocal(),
    status: '${json['status']}',
    decisionNote: json['decisionNote'] as String?,
  );
}

final adminOfferRequestsProvider = FutureProvider.autoDispose<List<OfferRequestRecord>>((ref) async {
  final client = ref.watch(appDependenciesProvider).apiClient;
  return (await client.get('admin/offer-requests')).decodeList(OfferRequestRecord.fromJson);
});

/// The "Operator requests" tab: what operators asked for, and the decision.
class AdminOfferRequestsTab extends ConsumerWidget {
  const AdminOfferRequestsTab({required this.surfaceColor, required this.borderColor, super.key});

  final Color surfaceColor;
  final Color borderColor;

  Future<void> _decide(BuildContext context, WidgetRef ref, OfferRequestRecord request, {required bool approve}) async {
    final messenger = ScaffoldMessenger.of(context);
    final l10n = AbraLocalizations.of(context);
    final note = TextEditingController();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(approve ? 'Approve ${request.code}?' : 'Reject ${request.code}?'),
        content: SizedBox(
          width: 420,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Text(
                approve
                    ? '${request.operatorName} pays for this offer. It will work only on their trips, from now until ${request.endsAt.day}/${request.endsAt.month}/${request.endsAt.year}.'
                    : 'Tell ${request.operatorName} why. They can read this in their portal.',
              ),
              const SizedBox(height: 12),
              TextField(
                controller: note,
                maxLines: 2,
                decoration: InputDecoration(labelText: approve ? 'Note (optional)' : 'Reason *'),
              ),
            ],
          ),
        ),
        actions: <Widget>[
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: Text(approve ? 'Approve' : 'Reject')),
        ],
      ),
    );
    final text = note.text.trim();
    note.dispose();
    if (confirmed != true) return;
    if (!approve && text.length < 3) {
      messenger.showSnackBar(const SnackBar(content: Text('Write a reason of at least 3 letters.')));
      return;
    }
    try {
      await ref
          .read(appDependenciesProvider)
          .apiClient
          .post(
            'admin/offer-requests/${Uri.encodeComponent(request.id)}/${approve ? 'approve' : 'reject'}',
            body: <String, Object?>{if (text.isNotEmpty) 'note': text},
          );
      ref.invalidate(adminOfferRequestsProvider);
      if (approve) ref.invalidate(adminCouponsProvider);
      messenger.showSnackBar(SnackBar(content: Text(approve ? '${request.code} is now an offer.' : '${request.code} was rejected.')));
    } on Object catch (error) {
      messenger.showSnackBar(SnackBar(content: Text(failureText(l10n, error))));
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Container(
      decoration: BoxDecoration(color: surfaceColor, borderRadius: BorderRadius.circular(10), border: Border.all(color: borderColor)),
      child: ref
          .watch(adminOfferRequestsProvider)
          .when(
            loading: () => const Center(child: CircularProgressIndicator()),
            error: (_, _) => Center(
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: <Widget>[
                  const Text('The requests could not be loaded.', style: TextStyle(fontWeight: FontWeight.w700)),
                  TextButton(onPressed: () => ref.invalidate(adminOfferRequestsProvider), child: const Text('Try again')),
                ],
              ),
            ),
            data: (all) {
              if (all.isEmpty) {
                return const Center(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: <Widget>[
                      Icon(Icons.inbox_outlined, size: 48, color: AbraColors.textDisabled),
                      SizedBox(height: AbraSpacing.md),
                      Text('No requests from operators yet.', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                    ],
                  ),
                );
              }
              // Waiting ones first: they need a decision
              final rows = <OfferRequestRecord>[
                ...all.where((r) => r.status == 'PENDING'),
                ...all.where((r) => r.status != 'PENDING'),
              ];
              return SingleChildScrollView(
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: DataTable(
                    columns: const <DataColumn>[
                      DataColumn(label: Text('Operator', style: TextStyle(fontWeight: FontWeight.w700))),
                      DataColumn(label: Text('Code', style: TextStyle(fontWeight: FontWeight.w700))),
                      DataColumn(label: Text('Discount', style: TextStyle(fontWeight: FontWeight.w700))),
                      DataColumn(label: Text('Uses', style: TextStyle(fontWeight: FontWeight.w700))),
                      DataColumn(label: Text('Valid till', style: TextStyle(fontWeight: FontWeight.w700))),
                      DataColumn(label: Text('Why', style: TextStyle(fontWeight: FontWeight.w700))),
                      DataColumn(label: Text('Status', style: TextStyle(fontWeight: FontWeight.w700))),
                      DataColumn(label: Text('')),
                    ],
                    rows: <DataRow>[
                      for (final r in rows)
                        DataRow(
                          cells: <DataCell>[
                            DataCell(Text(r.operatorName)),
                            DataCell(
                              Column(
                                mainAxisAlignment: MainAxisAlignment.center,
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: <Widget>[
                                  Text(r.code, style: const TextStyle(fontWeight: FontWeight.w800)),
                                  Text(r.title, style: const TextStyle(fontSize: 11)),
                                ],
                              ),
                            ),
                            DataCell(Text(r.discountText)),
                            DataCell(Text(r.usageLimit == 0 ? 'No limit' : '${r.usageLimit}')),
                            DataCell(Text('${r.endsAt.day}/${r.endsAt.month}/${r.endsAt.year}')),
                            DataCell(SizedBox(width: 220, child: Text(r.reason ?? '-', maxLines: 2, overflow: TextOverflow.ellipsis))),
                            DataCell(Tooltip(message: r.decisionNote ?? '', child: Text(r.status[0] + r.status.substring(1).toLowerCase()))),
                            DataCell(
                              r.status == 'PENDING'
                                  ? Row(
                                      children: <Widget>[
                                        FilledButton(onPressed: () => _decide(context, ref, r, approve: true), child: const Text('Approve')),
                                        const SizedBox(width: 8),
                                        OutlinedButton(onPressed: () => _decide(context, ref, r, approve: false), child: const Text('Reject')),
                                      ],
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
          ),
    );
  }
}
