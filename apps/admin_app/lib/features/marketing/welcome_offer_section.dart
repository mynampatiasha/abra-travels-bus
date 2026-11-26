import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';
import '../../l10n/admin_strings.dart';
import 'admin_coupons_api.dart';

class AdminWelcomeOfferState {
  const AdminWelcomeOfferState({
    required this.couponId,
    required this.isActive,
  });

  factory AdminWelcomeOfferState.fromJson(Map<String, Object?> json) =>
      AdminWelcomeOfferState(
        couponId: json['couponId'] as String?,
        isActive: json['isActive'] as bool? ?? false,
      );

  final String? couponId;
  final bool isActive;
}

final adminWelcomeOfferProvider =
    FutureProvider.autoDispose<AdminWelcomeOfferState>((ref) async {
  final client = ref.watch(appDependenciesProvider).apiClient;
  final response = await client.get('admin/welcome-offer');
  return AdminWelcomeOfferState.fromJson(
    Map<String, Object?>.from(response.data as Map),
  );
});

/// Admin selector card for the current welcome offer coupon (or none).
class WelcomeOfferSection extends ConsumerStatefulWidget {
  const WelcomeOfferSection({super.key, this.couponsOverride});

  final List<CouponRecord>? couponsOverride;

  @override
  ConsumerState<WelcomeOfferSection> createState() =>
      _WelcomeOfferSectionState();
}

class _WelcomeOfferSectionState extends ConsumerState<WelcomeOfferSection> {
  String? _selectedCouponId;
  bool _dirty = false;
  bool _saving = false;
  String? _error;

  Future<void> _save(String? currentServerId) async {
    final targetId = _dirty ? _selectedCouponId : currentServerId;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await ref.read(appDependenciesProvider).apiClient.put(
        'admin/welcome-offer',
        body: <String, Object?>{'couponId': targetId},
      );
      if (!mounted) return;
      _dirty = false;
      ref.invalidate(adminWelcomeOfferProvider);
      ScaffoldMessenger.of(context)
        ..clearSnackBars()
        ..showSnackBar(
          SnackBar(
            content: Text(
              AbraLocalizations.of(context).text(AdminStrings.welcomeOfferSaved),
            ),
          ),
        );
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final canManage = ref.watch(accessProvider).can(PermissionKeys.offersManage);
    final settingAsync = ref.watch(adminWelcomeOfferProvider);
    final coupons = (widget.couponsOverride ??
            ref.watch(adminCouponsProvider).maybeWhen(
                  data: (value) => value,
                  orElse: () => const <CouponRecord>[],
                )) ??
        const <CouponRecord>[];

    return Card(
      key: const Key('admin-welcome-offer-card'),
      child: Padding(
        padding: const EdgeInsets.all(AbraSpacing.md),
        child: settingAsync.when(
          loading: () => const LinearProgressIndicator(),
          error: (err, _) => Text(err.toString()),
          data: (setting) {
            final knownIds = coupons.map((c) => c.id).toSet();
            final effectiveId = _dirty ? _selectedCouponId : setting.couponId;
            final dropdownValue =
                effectiveId != null && knownIds.contains(effectiveId)
                    ? effectiveId
                    : null;

            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  l10n.text(AdminStrings.welcomeOfferTitle),
                  style: Theme.of(context)
                      .textTheme
                      .titleMedium
                      ?.copyWith(fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 2),
                Text(
                  l10n.text(AdminStrings.welcomeOfferSubtitle),
                  style: Theme.of(context)
                      .textTheme
                      .bodySmall
                      ?.copyWith(color: AbraColors.textSecondary),
                ),
                const SizedBox(height: AbraSpacing.sm),
                Wrap(
                  spacing: AbraSpacing.sm,
                  runSpacing: AbraSpacing.sm,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    SizedBox(
                      width: 340,
                      child: DropdownButtonFormField<String?>(
                        key: const Key('welcome-offer-dropdown'),
                        isExpanded: true,
                        initialValue: dropdownValue,
                        decoration: InputDecoration(
                          labelText:
                              l10n.text(AdminStrings.welcomeOfferSelectLabel),
                          border: const OutlineInputBorder(),
                          isDense: true,
                        ),
                        items: [
                          DropdownMenuItem<String?>(
                            value: null,
                            child:
                                Text(l10n.text(AdminStrings.welcomeOfferNone)),
                          ),
                          for (final coupon in coupons)
                            DropdownMenuItem<String?>(
                              value: coupon.id,
                              child: Text(
                                '${coupon.code} — ${coupon.title}',
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                        ],
                        onChanged: canManage && !_saving
                            ? (value) => setState(() {
                                  _selectedCouponId = value;
                                  _dirty = true;
                                  _error = null;
                                })
                            : null,
                      ),
                    ),
                    if (canManage)
                      ConstrainedBox(
                        constraints: const BoxConstraints(minHeight: 48),
                        child: FilledButton(
                          key: const Key('welcome-offer-save'),
                          onPressed: _saving
                              ? null
                              : () => _save(setting.couponId),
                          child: Text(l10n.text(AdminStrings.welcomeOfferSave)),
                        ),
                      ),
                  ],
                ),
                if (setting.couponId != null && !setting.isActive && !_dirty) ...[
                  const SizedBox(height: AbraSpacing.xs),
                  Text(
                    l10n.text(AdminStrings.welcomeOfferInactiveNote),
                    style: Theme.of(context)
                        .textTheme
                        .bodySmall
                        ?.copyWith(color: AbraColors.orangeDark),
                  ),
                ],
                if (_error != null) ...[
                  const SizedBox(height: AbraSpacing.xs),
                  Text(
                    _error!,
                    style: const TextStyle(color: AbraColors.danger),
                  ),
                ],
              ],
            );
          },
        ),
      ),
    );
  }
}
