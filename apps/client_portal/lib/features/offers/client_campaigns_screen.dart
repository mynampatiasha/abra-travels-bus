import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';
import '../../l10n/portal_strings.dart';
import '../../routing/portal_routes.dart';

enum CampaignTab { all, active, onHold, expired }

class OperatorCampaign {
  const OperatorCampaign({
    required this.id,
    required this.source,
    this.couponId,
    this.requestId,
    required this.code,
    required this.title,
    this.description,
    required this.discountType,
    required this.value,
    this.maxDiscountPaise,
    required this.fundedBy,
    required this.routeNames,
    required this.startsAt,
    required this.endsAt,
    required this.usedCount,
    required this.usageLimit,
    this.couponStatus,
    this.requestStatus,
    this.decisionNote,
    required this.state,
    required this.canPauseResume,
  });

  factory OperatorCampaign.fromJson(Map<String, Object?> json) =>
      OperatorCampaign(
        id: '${json['id'] ?? ''}',
        source: '${json['source'] ?? 'COUPON'}',
        couponId: json['couponId'] as String?,
        requestId: json['requestId'] as String?,
        code: '${json['code'] ?? ''}',
        title: '${json['title'] ?? ''}',
        description: json['description'] as String?,
        discountType: '${json['discountType'] ?? 'FLAT'}',
        value: (json['value'] as num?)?.toInt() ?? 0,
        maxDiscountPaise: (json['maxDiscountPaise'] as num?)?.toInt(),
        fundedBy: '${json['fundedBy'] ?? 'OPERATOR'}',
        routeNames: ((json['routeNames'] as List?) ?? const <Object?>[])
            .map((e) => '$e')
            .toList(growable: false),
        startsAt:
            DateTime.tryParse('${json['startsAt'] ?? ''}') ?? DateTime.now(),
        endsAt: DateTime.tryParse('${json['endsAt'] ?? ''}') ?? DateTime.now(),
        usedCount: (json['usedCount'] as num?)?.toInt() ?? 0,
        usageLimit: (json['usageLimit'] as num?)?.toInt() ?? 0,
        couponStatus: json['couponStatus'] as String?,
        requestStatus: json['requestStatus'] as String?,
        decisionNote: json['decisionNote'] as String?,
        state: '${json['state'] ?? 'ACTIVE'}',
        canPauseResume: json['canPauseResume'] as bool? ?? false,
      );

  final String id;
  final String source;
  final String? couponId;
  final String? requestId;
  final String code;
  final String title;
  final String? description;
  final String discountType;
  final int value;
  final int? maxDiscountPaise;
  final String fundedBy;
  final List<String> routeNames;
  final DateTime startsAt;
  final DateTime endsAt;
  final int usedCount;
  final int usageLimit;
  final String? couponStatus;
  final String? requestStatus;
  final String? decisionNote;
  final String state;
  final bool canPauseResume;

  String get discountBadge {
    if (discountType == 'PERCENT') {
      return '$value% OFF';
    }
    final rupees = value % 100 == 0
        ? '${value ~/ 100}'
        : (value / 100).toStringAsFixed(2);
    return 'Flat ₹$rupees';
  }
}

final clientCampaignsProvider =
    FutureProvider.autoDispose<List<OperatorCampaign>>((ref) async {
  final client = ref.watch(appDependenciesProvider).apiClient;
  final response = await client.get('client/campaigns');
  final raw = response.data is List ? response.data as List : const <Object?>[];
  return raw
      .whereType<Map<Object?, Object?>>()
      .map((e) => OperatorCampaign.fromJson(Map<String, Object?>.from(e)))
      .toList(growable: false);
});

/// Operator portal "My campaigns" page with All, Active, On hold, Expired tabs.
class ClientCampaignsScreen extends ConsumerStatefulWidget {
  const ClientCampaignsScreen({super.key});

  @override
  ConsumerState<ClientCampaignsScreen> createState() =>
      _ClientCampaignsScreenState();
}

class _ClientCampaignsScreenState extends ConsumerState<ClientCampaignsScreen> {
  CampaignTab _tab = CampaignTab.all;
  String? _busyId;

  String _formatDate(DateTime dt) {
    final local = dt.toLocal();
    const months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    return '${local.day} ${months[local.month - 1]} ${local.year}';
  }

  List<OperatorCampaign> _filtered(List<OperatorCampaign> all) {
    return switch (_tab) {
      CampaignTab.all => all,
      CampaignTab.active =>
        all.where((c) => c.state == 'ACTIVE').toList(growable: false),
      CampaignTab.onHold =>
        all.where((c) => c.state == 'ON_HOLD').toList(growable: false),
      CampaignTab.expired =>
        all.where((c) => c.state == 'EXPIRED').toList(growable: false),
    };
  }

  Future<void> _toggleStatus(OperatorCampaign campaign) async {
    final l10n = AbraLocalizations.of(context);
    final nextStatus = campaign.couponStatus == 'PAUSED' ? 'ACTIVE' : 'PAUSED';
    setState(() => _busyId = campaign.id);
    try {
      await ref.read(appDependenciesProvider).apiClient.patch(
            'client/campaigns/${campaign.couponId ?? campaign.id}/status',
            body: <String, Object?>{'status': nextStatus},
          );
      if (!mounted) return;
      ref.invalidate(clientCampaignsProvider);
      ScaffoldMessenger.of(context)
        ..clearSnackBars()
        ..showSnackBar(
          SnackBar(
            content: Text(
              nextStatus == 'PAUSED'
                  ? l10n.text(PortalStrings.campaignsPausedToast)
                  : l10n.text(PortalStrings.campaignsResumedToast),
            ),
          ),
        );
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final access = ref.watch(accessProvider);
    final canToggle = access.can(PermissionKeys.offersRequest);
    final state = ref.watch(clientCampaignsProvider);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(
            AbraSpacing.md,
            AbraSpacing.md,
            AbraSpacing.md,
            AbraSpacing.sm,
          ),
          child: Wrap(
            spacing: AbraSpacing.md,
            runSpacing: AbraSpacing.sm,
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    l10n.text(PortalStrings.campaignsTitle),
                    style: Theme.of(context).textTheme.headlineSmall,
                  ),
                  const SizedBox(height: 2),
                  Text(
                    l10n.text(PortalStrings.campaignsSubtitle),
                    style: Theme.of(context)
                        .textTheme
                        .bodyMedium
                        ?.copyWith(color: AbraColors.textSecondary),
                  ),
                ],
              ),
              if (canToggle)
                ConstrainedBox(
                  constraints: const BoxConstraints(minHeight: 48),
                  child: FilledButton.icon(
                    onPressed: () => context.go(PortalRoutes.offers),
                    icon: const Icon(Icons.add),
                    label: Text(l10n.text(PortalStrings.campaignsRequestNew)),
                  ),
                ),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: AbraSpacing.md),
          child: Wrap(
            spacing: AbraSpacing.xs,
            runSpacing: AbraSpacing.xs,
            children: [
              for (final entry in [
                (CampaignTab.all, l10n.text(PortalStrings.campaignsTabAll)),
                (
                  CampaignTab.active,
                  l10n.text(PortalStrings.campaignsTabActive),
                ),
                (
                  CampaignTab.onHold,
                  l10n.text(PortalStrings.campaignsTabOnHold),
                ),
                (
                  CampaignTab.expired,
                  l10n.text(PortalStrings.campaignsTabExpired),
                ),
              ])
                ChoiceChip(
                  key: Key('campaign-tab-${entry.$1.name}'),
                  label: Text(entry.$2),
                  selected: _tab == entry.$1,
                  onSelected: (_) => setState(() => _tab = entry.$1),
                ),
            ],
          ),
        ),
        const SizedBox(height: AbraSpacing.sm),
        Expanded(
          child: state.when(
            loading: () => const Center(child: CircularProgressIndicator()),
            error: (err, _) => Center(
              child: Padding(
                padding: const EdgeInsets.all(AbraSpacing.lg),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(err.toString(), textAlign: TextAlign.center),
                    const SizedBox(height: AbraSpacing.sm),
                    ElevatedButton(
                      onPressed: () => ref.invalidate(clientCampaignsProvider),
                      child: Text(l10n.text(AbraStrings.commonRetry)),
                    ),
                  ],
                ),
              ),
            ),
            data: (all) {
              final items = _filtered(all);
              if (items.isEmpty) {
                return Center(
                  child: Padding(
                    padding: const EdgeInsets.all(AbraSpacing.xl),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(
                          Icons.campaign_outlined,
                          size: 48,
                          color: AbraColors.textSecondary,
                        ),
                        const SizedBox(height: AbraSpacing.sm),
                        Text(
                          l10n.text(PortalStrings.campaignsEmptyTitle),
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        const SizedBox(height: AbraSpacing.xs),
                        Text(
                          l10n.text(PortalStrings.campaignsEmptyMessage),
                          textAlign: TextAlign.center,
                          style: Theme.of(context)
                              .textTheme
                              .bodyMedium
                              ?.copyWith(color: AbraColors.textSecondary),
                        ),
                      ],
                    ),
                  ),
                );
              }
              return ListView.separated(
                padding: const EdgeInsets.all(AbraSpacing.md),
                itemCount: items.length,
                separatorBuilder: (_, _) =>
                    const SizedBox(height: AbraSpacing.sm),
                itemBuilder: (context, index) {
                  final item = items[index];
                  final servicesText = item.routeNames.isEmpty
                      ? l10n.text(PortalStrings.campaignsAllServices)
                      : item.routeNames.join(', ');
                  final statusLabel = switch (item.state) {
                    'ACTIVE' => l10n.text(PortalStrings.campaignsStatusActive),
                    'ON_HOLD' => l10n.text(PortalStrings.campaignsStatusOnHold),
                    _ => l10n.text(PortalStrings.campaignsStatusExpired),
                  };
                  final (Color badgeBg, Color badgeFg) = switch (item.state) {
                    'ACTIVE' => (AbraColors.tealContainer, AbraColors.tealDark),
                    'ON_HOLD' => (
                        AbraColors.orangeContainer,
                        AbraColors.orangeDark,
                      ),
                    _ => (AbraColors.lightGray, AbraColors.textSecondary),
                  };
                  final isPaused = item.couponStatus == 'PAUSED';
                  return Card(
                    key: Key('campaign-card-${item.id}'),
                    child: Padding(
                      padding: const EdgeInsets.all(AbraSpacing.md),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: AbraSpacing.sm,
                                  vertical: 4,
                                ),
                                decoration: BoxDecoration(
                                  color: AbraColors.lightBlue,
                                  borderRadius: AbraRadius.small,
                                ),
                                child: Text(
                                  item.discountBadge,
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w800,
                                    color: AbraColors.blueDark,
                                  ),
                                ),
                              ),
                              const SizedBox(width: AbraSpacing.sm),
                              Expanded(
                                child: Text(
                                  item.title,
                                  style: Theme.of(context)
                                      .textTheme
                                      .titleSmall
                                      ?.copyWith(fontWeight: FontWeight.w700),
                                ),
                              ),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: AbraSpacing.sm,
                                  vertical: 4,
                                ),
                                decoration: BoxDecoration(
                                  color: badgeBg,
                                  borderRadius: AbraRadius.small,
                                ),
                                child: Text(
                                  statusLabel,
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w700,
                                    color: badgeFg,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: AbraSpacing.xs),
                          Text(
                            '${item.code} • $servicesText',
                            style: Theme.of(context)
                                .textTheme
                                .bodyMedium
                                ?.copyWith(fontWeight: FontWeight.w600),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            '${_formatDate(item.startsAt)} – ${_formatDate(item.endsAt)}',
                            style: Theme.of(context)
                                .textTheme
                                .bodySmall
                                ?.copyWith(color: AbraColors.textSecondary),
                          ),
                          if (item.source == 'REQUEST' &&
                              item.requestStatus == 'PENDING') ...[
                            const SizedBox(height: AbraSpacing.xs),
                            Text(
                              l10n.text(
                                PortalStrings.campaignsPendingRequestNote,
                              ),
                              style: Theme.of(context)
                                  .textTheme
                                  .bodySmall
                                  ?.copyWith(color: AbraColors.orangeDark),
                            ),
                          ] else if (item.source == 'REQUEST' &&
                              item.requestStatus == 'REJECTED') ...[
                            const SizedBox(height: AbraSpacing.xs),
                            Text(
                              item.decisionNote?.isNotEmpty == true
                                  ? item.decisionNote!
                                  : l10n.text(
                                      PortalStrings.campaignsRejectedNote,
                                    ),
                              style: Theme.of(context)
                                  .textTheme
                                  .bodySmall
                                  ?.copyWith(color: AbraColors.danger),
                            ),
                          ] else if (item.fundedBy == 'ABRA') ...[
                            const SizedBox(height: AbraSpacing.xs),
                            Text(
                              l10n.text(
                                PortalStrings.campaignsPlatformFundedNote,
                              ),
                              style: Theme.of(context)
                                  .textTheme
                                  .bodySmall
                                  ?.copyWith(color: AbraColors.textSecondary),
                            ),
                          ],
                          if (canToggle && item.canPauseResume) ...[
                            const SizedBox(height: AbraSpacing.sm),
                            Align(
                              alignment: Alignment.centerRight,
                              child: ConstrainedBox(
                                constraints: const BoxConstraints(minHeight: 48),
                                child: OutlinedButton(
                                  key: Key('campaign-toggle-${item.id}'),
                                  onPressed: _busyId == item.id
                                      ? null
                                      : () => _toggleStatus(item),
                                  child: Text(
                                    isPaused
                                        ? l10n.text(PortalStrings.campaignsResume)
                                        : l10n.text(PortalStrings.campaignsPause),
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  );
                },
              );
            },
          ),
        ),
      ],
    );
  }
}
