import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';
import '../../l10n/customer_strings.dart';

/// Admin-selected welcome offer displayed on the customer login and home screens.
class WelcomeOffer {
  const WelcomeOffer({
    required this.couponId,
    required this.code,
    required this.title,
    required this.description,
    required this.offerText,
    required this.discountType,
    required this.value,
    this.maxDiscountPaise,
    this.minBookingPaise = 0,
    this.newUsersOnly = true,
    this.validTill,
  });

  factory WelcomeOffer.fromJson(Map<String, Object?> json) => WelcomeOffer(
        couponId: '${json['couponId'] ?? ''}',
        code: '${json['code'] ?? ''}',
        title: '${json['title'] ?? ''}',
        description: '${json['description'] ?? ''}',
        offerText: '${json['offerText'] ?? ''}',
        discountType: '${json['discountType'] ?? 'FLAT'}',
        value: (json['value'] as num?)?.toInt() ?? 0,
        maxDiscountPaise: (json['maxDiscountPaise'] as num?)?.toInt(),
        minBookingPaise: (json['minBookingPaise'] as num?)?.toInt() ?? 0,
        newUsersOnly: json['newUsersOnly'] as bool? ?? true,
        validTill: DateTime.tryParse('${json['validTill'] ?? ''}'),
      );

  final String couponId;
  final String code;
  final String title;
  final String description;
  final String offerText;
  final String discountType;
  final int value;
  final int? maxDiscountPaise;
  final int minBookingPaise;
  final bool newUsersOnly;
  final DateTime? validTill;
}

/// Fetches the currently active welcome offer (`null` when none or inactive).
final welcomeOfferProvider =
    FutureProvider.autoDispose<WelcomeOffer?>((ref) async {
  try {
    final client = ref.watch(appDependenciesProvider).apiClient;
    final response = await client.get('offers/welcome', authenticated: false);
    final data = response.data;
    final raw = data is Map && data.containsKey('offer') ? data['offer'] : data;
    if (raw is! Map) return null;
    final map = Map<String, Object?>.from(raw);
    final code = '${map['code'] ?? ''}'.trim();
    if (code.isEmpty) return null;
    return WelcomeOffer.fromJson(map);
  } catch (_) {
    return null;
  }
});

/// Branded banner highlighting the active welcome coupon. Hidden when none.
class WelcomeOfferBanner extends ConsumerWidget {
  const WelcomeOfferBanner({
    super.key,
    this.overrideOffer,
    this.compact = false,
  });

  /// Direct offer used in tests; when `null`, loads from [welcomeOfferProvider].
  final WelcomeOffer? overrideOffer;
  final bool compact;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final offer = overrideOffer ??
        ref.watch(welcomeOfferProvider).maybeWhen(
              data: (value) => value,
              orElse: () => null,
            );
    if (offer == null) {
      return const SizedBox.shrink();
    }

    final l10n = AbraLocalizations.of(context);
    final code = <String, Object?>{'code': offer.code};
    final headline = offer.offerText.isNotEmpty ? offer.offerText : offer.title;
    final subtitle = offer.title.isNotEmpty && offer.title != headline
        ? offer.title
        : l10n.text(
            offer.newUsersOnly
                ? CustomerStrings.offerWelcomeFirstBooking
                : CustomerStrings.offerWelcomeGeneric,
          );

    return Semantics(
      container: true,
      label:
          '$subtitle. $headline. ${l10n.text(CustomerStrings.offerWelcomeCodeLabel, code)}',
      child: Container(
        key: const Key('welcome-offer-banner'),
        width: double.infinity,
        padding: EdgeInsets.symmetric(
          horizontal: AbraSpacing.md,
          vertical: compact ? AbraSpacing.sm : AbraSpacing.md,
        ),
        decoration: BoxDecoration(
          gradient: const LinearGradient(
            colors: [AbraColors.blueDark, AbraColors.blue],
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
          ),
          borderRadius: AbraRadius.medium,
          boxShadow: const [
            BoxShadow(
              color: Color(0x181565C0),
              blurRadius: 10,
              offset: Offset(0, 4),
            ),
          ],
        ),
        child: Row(
          children: [
            Container(
              width: 40,
              height: 40,
              decoration: BoxDecoration(
                color: Colors.white.withValues(alpha: 0.16),
                borderRadius: AbraRadius.small,
              ),
              child: const Icon(
                Icons.local_offer_outlined,
                color: Colors.white,
                size: 20,
              ),
            ),
            const SizedBox(width: AbraSpacing.sm),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    subtitle,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: AbraColors.lightBlue,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 0.3,
                        ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    headline,
                    style: Theme.of(context).textTheme.titleSmall?.copyWith(
                          color: Colors.white,
                          fontWeight: FontWeight.w700,
                        ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: AbraSpacing.sm),
            Semantics(
              button: true,
              label: l10n.text(CustomerStrings.offerWelcomeCopyCode, code),
              child: InkWell(
                borderRadius: AbraRadius.small,
                onTap: () async {
                  await Clipboard.setData(ClipboardData(text: offer.code));
                  if (!context.mounted) return;
                  ScaffoldMessenger.of(context)
                    ..clearSnackBars()
                    ..showSnackBar(
                      SnackBar(
                        content: Text(
                          l10n.text(CustomerStrings.offerWelcomeCodeCopied, code),
                        ),
                        duration: const Duration(seconds: 2),
                      ),
                    );
                },
                child: ConstrainedBox(
                  constraints: const BoxConstraints(minHeight: 48),
                  child: Center(
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: AbraSpacing.sm,
                        vertical: 6,
                      ),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: AbraRadius.small,
                        border: Border.all(
                          color: AbraColors.orange,
                          width: 1.2,
                        ),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            offer.code,
                            style: const TextStyle(
                              color: AbraColors.blueDark,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 0.8,
                              fontSize: 12,
                            ),
                          ),
                          const SizedBox(width: 4),
                          const Icon(
                            Icons.copy_rounded,
                            size: 14,
                            color: AbraColors.blue,
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
