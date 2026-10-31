import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';
import '../../core/async_value_view.dart';
import '../../core/failure_text.dart';
import '../../core/widgets/portal_section_title.dart';
import '../../core/widgets/portal_status_chip.dart';
import '../bookings/client_bookings_screen.dart' show dayTime, money, readable;

/// One offer this company asked Abra for, with the coupon once Abra approved it.
@immutable
class OfferRequest {
  const OfferRequest({
    required this.id,
    required this.code,
    required this.title,
    required this.description,
    required this.discountType,
    required this.value,
    required this.maxDiscountPaise,
    required this.usageLimit,
    required this.endsAt,
    required this.status,
    required this.decisionNote,
    required this.usedCount,
  });

  final String id;
  final String code;
  final String title;
  final String? description;
  final String discountType;

  /// Percent (1 to 100) or paise.
  final int value;
  final int? maxDiscountPaise;
  final int usageLimit;
  final String endsAt;
  final String status;
  final String? decisionNote;

  /// How many times customers used the coupon (only once approved).
  final int? usedCount;

  bool get isPercent => discountType == 'PERCENT';

  String get discountText {
    if (!isPercent) return money(value);
    final cap = maxDiscountPaise;
    return cap == null ? '$value%' : '$value% up to ${money(cap)}';
  }

  static OfferRequest fromJson(JsonMap json) {
    final coupon = json['coupon'];
    return OfferRequest(
      id: '${json['id']}',
      code: '${json['code']}',
      title: '${json['title']}',
      description: json['description'] as String?,
      discountType: '${json['discountType']}',
      value: (json['value'] as num?)?.toInt() ?? 0,
      maxDiscountPaise: (json['maxDiscountPaise'] as num?)?.toInt(),
      usageLimit: (json['usageLimit'] as num?)?.toInt() ?? 0,
      endsAt: '${json['endsAt']}',
      status: '${json['status']}',
      decisionNote: json['decisionNote'] as String?,
      usedCount: coupon is Map ? (coupon['usedCount'] as num?)?.toInt() : null,
    );
  }
}

final offerRequestsProvider = FutureProvider.autoDispose<List<OfferRequest>>((ref) async {
  final client = ref.watch(appDependenciesProvider).apiClient;
  return (await client.get('client/offer-requests')).decodeList(OfferRequest.fromJson);
});

/// Offers this company pays for. It asks, Abra approves; an approved offer is a coupon that works on
/// this company's trips only.
class ClientOffersScreen extends ConsumerWidget {
  const ClientOffersScreen({super.key});

  Future<void> _request(BuildContext context, WidgetRef ref) async {
    final sent = await showDialog<bool>(context: context, builder: (_) => const _RequestDialog());
    if (sent == true) ref.invalidate(offerRequestsProvider);
  }

  Future<void> _cancel(BuildContext context, WidgetRef ref, OfferRequest request) async {
    final l10n = AbraLocalizations.of(context);
    final messenger = ScaffoldMessenger.of(context);
    final sure = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Take back this request?'),
        content: Text('${request.code} will not be sent to Abra for a decision.'),
        actions: <Widget>[
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Keep it')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Take back')),
        ],
      ),
    );
    if (sure != true) return;
    try {
      await ref.read(appDependenciesProvider).apiClient.delete('client/offer-requests/${Uri.encodeComponent(request.id)}');
      ref.invalidate(offerRequestsProvider);
    } on Object catch (error) {
      messenger.showSnackBar(SnackBar(content: Text(failureText(l10n, error))));
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final requests = ref.watch(offerRequestsProvider);
    return SingleChildScrollView(
      padding: const EdgeInsets.all(AbraSpacing.xxl),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          PortalSectionTitle(
            title: 'Offers',
            subtitle: 'Discounts you pay for, shown to customers on your buses. Abra approves each one.',
            breadcrumbs: const <String>['Sales', 'Offers'],
            actions: <Widget>[
              FilledButton.icon(
                icon: const Icon(Icons.add, size: 16),
                label: const Text('Request an offer'),
                style: FilledButton.styleFrom(backgroundColor: AbraColors.blue),
                onPressed: () => _request(context, ref),
              ),
            ],
          ),
          const SizedBox(height: AbraSpacing.xl),
          Container(
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(AbraRadius.lg),
              border: Border.all(color: AbraColors.border),
              boxShadow: AbraShadows.soft,
            ),
            child: AsyncValueView<List<OfferRequest>>(
              value: requests,
              onRetry: () => ref.invalidate(offerRequestsProvider),
              data: (context, items) => items.isEmpty
                  ? const Padding(
                      padding: EdgeInsets.symmetric(vertical: 48, horizontal: 24),
                      child: Center(
                        child: Column(
                          children: <Widget>[
                            Icon(Icons.discount_outlined, size: 48, color: AbraColors.textDisabled),
                            SizedBox(height: 12),
                            Text('No offers yet', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: AbraColors.textPrimary)),
                            SizedBox(height: 4),
                            Text('Press "Request an offer" to ask Abra for a discount on your buses.', style: TextStyle(fontSize: 13, color: AbraColors.textSecondary)),
                          ],
                        ),
                      ),
                    )
                  : SizedBox(
                      width: double.infinity,
                      child: SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: DataTable(
                          headingTextStyle: const TextStyle(fontWeight: FontWeight.w700, color: AbraColors.textPrimary, fontSize: 13),
                          dataTextStyle: const TextStyle(color: AbraColors.textPrimary, fontSize: 13),
                          columns: const <DataColumn>[
                            DataColumn(label: Text('Code')),
                            DataColumn(label: Text('Discount')),
                            DataColumn(label: Text('Valid till')),
                            DataColumn(label: Text('Used')),
                            DataColumn(label: Text('Status')),
                            DataColumn(label: Text('')),
                          ],
                          rows: <DataRow>[
                            for (final o in items)
                              DataRow(
                                cells: <DataCell>[
                                  DataCell(
                                    Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      mainAxisAlignment: MainAxisAlignment.center,
                                      children: <Widget>[
                                        Text(o.code, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13)),
                                        Text(o.title, style: const TextStyle(fontSize: 11, color: AbraColors.textSecondary)),
                                      ],
                                    ),
                                  ),
                                  DataCell(Text(o.discountText, style: const TextStyle(fontWeight: FontWeight.w700, color: AbraColors.tealDark))),
                                  DataCell(Text(dayTime(o.endsAt).split(',').first)),
                                  DataCell(Text(o.usedCount == null ? '-' : (o.usageLimit > 0 ? '${o.usedCount} / ${o.usageLimit}' : '${o.usedCount}'))),
                                  DataCell(
                                    Tooltip(
                                      message: o.decisionNote ?? '',
                                      child: PortalStatusChip(status: o.status, label: readable(o.status)),
                                    ),
                                  ),
                                  DataCell(
                                    o.status == 'PENDING'
                                        ? TextButton(onPressed: () => _cancel(context, ref, o), child: const Text('Take back'))
                                        : Text(o.status == 'REJECTED' ? (o.decisionNote ?? '') : '', style: const TextStyle(fontSize: 12, color: AbraColors.textSecondary)),
                                  ),
                                ],
                              ),
                          ],
                        ),
                      ),
                    ),
            ),
          ),
        ],
      ),
    );
  }
}

class _RequestDialog extends ConsumerStatefulWidget {
  const _RequestDialog();

  @override
  ConsumerState<_RequestDialog> createState() => _RequestDialogState();
}

class _RequestDialogState extends ConsumerState<_RequestDialog> {
  final _code = TextEditingController();
  final _title = TextEditingController();
  final _value = TextEditingController();
  final _maxDiscount = TextEditingController();
  final _limit = TextEditingController(text: '500');
  final _reason = TextEditingController();
  DateTime _till = DateTime.now().add(const Duration(days: 30));
  String _type = 'FLAT';
  bool _sending = false;
  String? _error;

  @override
  void dispose() {
    for (final controller in <TextEditingController>[_code, _title, _value, _maxDiscount, _limit, _reason]) {
      controller.dispose();
    }
    super.dispose();
  }

  int? _rupeesToPaise(String text) {
    final rupees = double.tryParse(text.trim());
    return rupees == null ? null : (rupees * 100).round();
  }

  Future<void> _pickDate() async {
    final picked = await showDatePicker(
      context: context,
      initialDate: _till,
      firstDate: DateTime.now(),
      lastDate: DateTime.now().add(const Duration(days: 365)),
    );
    if (picked != null) setState(() => _till = picked);
  }

  Future<void> _send() async {
    final l10n = AbraLocalizations.of(context);
    final percent = _type == 'PERCENT';
    final amount = percent ? int.tryParse(_value.text.trim()) : _rupeesToPaise(_value.text);
    final cap = percent && _maxDiscount.text.trim().isNotEmpty ? _rupeesToPaise(_maxDiscount.text) : null;
    final limit = int.tryParse(_limit.text.trim());
    if (_code.text.trim().length < 3 || _title.text.trim().length < 2 || amount == null || amount < 1 || limit == null || limit < 0) {
      setState(() => _error = 'Fill in the code (at least 3 letters), the title, the discount and the number of uses.');
      return;
    }
    setState(() {
      _sending = true;
      _error = null;
    });
    final start = DateTime.now().subtract(const Duration(minutes: 1));
    final end = DateTime(_till.year, _till.month, _till.day, 23, 59, 59);
    try {
      await ref.read(appDependenciesProvider).apiClient.post(
        'client/offer-requests',
        body: <String, Object?>{
          'code': _code.text.trim(),
          'title': _title.text.trim(),
          'discountType': _type,
          'value': amount,
          if (cap != null && cap > 0) 'maxDiscountPaise': cap,
          'usageLimit': limit,
          'startsAt': start.toUtc().toIso8601String(),
          'endsAt': end.toUtc().toIso8601String(),
          if (_reason.text.trim().isNotEmpty) 'reason': _reason.text.trim(),
        },
      );
      if (mounted) Navigator.pop(context, true);
    } on Object catch (error) {
      if (mounted) {
        setState(() {
          _sending = false;
          _error = failureText(l10n, error);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final percent = _type == 'PERCENT';
    return AlertDialog(
      title: const Text('Request an offer'),
      content: SizedBox(
        width: 480,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              TextField(controller: _code, textCapitalization: TextCapitalization.characters, decoration: const InputDecoration(labelText: 'Offer code *', hintText: 'e.g. FESTIVE10')),
              const SizedBox(height: 12),
              TextField(controller: _title, decoration: const InputDecoration(labelText: 'Title (customers see it) *', hintText: 'e.g. 10% off weekend trips')),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: _type,
                decoration: const InputDecoration(labelText: 'Discount type'),
                items: const <DropdownMenuItem<String>>[
                  DropdownMenuItem<String>(value: 'FLAT', child: Text('Flat amount (₹)')),
                  DropdownMenuItem<String>(value: 'PERCENT', child: Text('Percentage (%)')),
                ],
                onChanged: (v) => setState(() => _type = v ?? _type),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _value,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(labelText: percent ? 'Percent (1 to 100) *' : 'Amount off (₹) *'),
              ),
              if (percent) ...<Widget>[
                const SizedBox(height: 12),
                TextField(controller: _maxDiscount, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Highest discount (₹)', hintText: 'e.g. 200')),
              ],
              const SizedBox(height: 12),
              InkWell(
                onTap: _pickDate,
                child: InputDecorator(
                  decoration: const InputDecoration(labelText: 'Valid till', suffixIcon: Icon(Icons.calendar_today_outlined, size: 18)),
                  child: Text('${_till.day}/${_till.month}/${_till.year}'),
                ),
              ),
              const SizedBox(height: 12),
              TextField(controller: _limit, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Total uses (0 = no limit)')),
              const SizedBox(height: 12),
              TextField(controller: _reason, maxLines: 2, decoration: const InputDecoration(labelText: 'Why do you want it? (Abra reads this)')),
              const SizedBox(height: 16),
              Container(
                padding: const EdgeInsets.all(AbraSpacing.sm),
                decoration: BoxDecoration(
                  color: AbraColors.skyContainer,
                  borderRadius: BorderRadius.circular(AbraRadius.md),
                  border: Border.all(color: AbraColors.blue.withValues(alpha: 0.2)),
                ),
                child: const Row(
                  children: <Widget>[
                    Icon(Icons.info_outline, size: 16, color: AbraColors.deepBlue),
                    SizedBox(width: 8),
                    Expanded(child: Text('You pay the discount. Abra checks the terms and switches it on.', style: TextStyle(fontSize: 12, color: AbraColors.deepBlue))),
                  ],
                ),
              ),
              if (_error != null) ...<Widget>[
                const SizedBox(height: 12),
                Text(_error!, style: const TextStyle(color: AbraColors.danger, fontSize: 13)),
              ],
            ],
          ),
        ),
      ),
      actions: <Widget>[
        TextButton(onPressed: _sending ? null : () => Navigator.pop(context, false), child: const Text('Cancel')),
        FilledButton(onPressed: _sending ? null : _send, child: Text(_sending ? 'Sending...' : 'Send to Abra')),
      ],
    );
  }
}
