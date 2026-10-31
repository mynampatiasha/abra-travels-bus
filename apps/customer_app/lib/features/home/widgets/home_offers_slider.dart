import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../../app/providers.dart';
import '../../../l10n/customer_strings.dart';

/// One offer a customer can use (`GET /offers`).
@immutable
class HomeOffer {
  const HomeOffer({
    required this.code,
    required this.title,
    required this.description,
    required this.validTill,
    required this.terms,
  });

  factory HomeOffer.fromJson(JsonMap json) {
    final terms = json['terms'];
    return HomeOffer(
      code: '${json['code']}',
      title: '${json['title']}',
      description: '${json['description'] ?? ''}',
      validTill: DateTime.tryParse('${json['validTill']}')?.toLocal(),
      terms: terms is List
          ? <String>[for (final term in terms) '$term']
          : const <String>[],
    );
  }

  final String code;
  final String title;
  final String description;
  final DateTime? validTill;
  final List<String> terms;

  /// `30 Nov` (with the year when it is not this one).
  String get validTillText {
    final date = validTill;
    if (date == null) return '';
    const months = <String>[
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
    final year = date.year == DateTime.now().year ? '' : ' ${date.year}';
    return '${date.day} ${months[date.month - 1]}$year';
  }
}

/// Where Home gets its offers from; replaced in tests so that Home makes no request of its own.
abstract interface class HomeOffersRepository {
  Future<List<HomeOffer>> offers();
}

/// `GET /offers`: public, so a guest sees them too.
class ApiHomeOffersRepository implements HomeOffersRepository {
  const ApiHomeOffersRepository(this._client);

  final ApiClient _client;

  @override
  Future<List<HomeOffer>> offers() async =>
      (await _client.get('offers', authenticated: false)).decodeList(HomeOffer.fromJson);
}

final homeOffersRepositoryProvider = Provider<HomeOffersRepository>(
  (ref) => ApiHomeOffersRepository(ref.watch(appDependenciesProvider).apiClient),
);

/// The offers on now. A failure or no offers hides the row: Home never shows an error for it.
final homeOffersProvider = FutureProvider.autoDispose<List<HomeOffer>>(
  (ref) => ref.watch(homeOffersRepositoryProvider).offers(),
);

/// The home screen's "Offers" row: the offers the admin and operators made, with the code to copy.
class HomeOffersSlider extends ConsumerWidget {
  const HomeOffersSlider({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AbraLocalizations.of(context);
    final offers = ref.watch(homeOffersProvider).value ?? const <HomeOffer>[];
    if (offers.isEmpty) return const SizedBox.shrink();
    final title = l10n.text(CustomerStrings.homeOffersTitle);
    final viewAll = l10n.text(CustomerStrings.homeOffersViewAll);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: AbraSpacing.xs),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Flexible(
                child: Text(
                  title,
                  style: const TextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.bold,
                    color: AbraColors.navy,
                  ),
                ),
              ),
              OutlinedButton(
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size(0, 48),
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(10),
                  ),
                  side: const BorderSide(color: AbraColors.divider),
                  foregroundColor: AbraColors.navy,
                ),
                onPressed: () => _showAll(context, offers),
                child: Text(
                  viewAll,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: AbraSpacing.sm),
        SizedBox(
          height: 132,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: offers.length,
            separatorBuilder: (_, _) => const SizedBox(width: AbraSpacing.sm),
            itemBuilder: (context, index) => OfferCard(offer: offers[index]),
          ),
        ),
      ],
    );
  }

  void _showAll(BuildContext context, List<HomeOffer> offers) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (_) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.7,
        builder: (context, controller) => ListView(
          controller: controller,
          padding: const EdgeInsets.all(AbraSpacing.lg),
          children: [
            for (final offer in offers) ...[
              OfferCard(offer: offer, width: double.infinity, showTerms: true),
              const SizedBox(height: AbraSpacing.md),
            ],
          ],
        ),
      ),
    );
  }
}

/// One offer: what it gives, the code to copy, and when it ends.
class OfferCard extends StatelessWidget {
  const OfferCard({
    required this.offer,
    this.width = 260,
    this.showTerms = false,
    super.key,
  });

  final HomeOffer offer;
  final double width;
  final bool showTerms;

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final card = Container(
      width: width,
      padding: const EdgeInsets.all(AbraSpacing.md),
      decoration: BoxDecoration(
        color: AbraColors.lightBlue,
        borderRadius: AbraRadius.medium,
        border: Border.all(color: AbraColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: showTerms ? MainAxisSize.min : MainAxisSize.max,
        children: [
          Text(
            offer.title,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontWeight: FontWeight.w700,
              color: AbraColors.navy,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            offer.description,
            maxLines: showTerms ? 4 : 2,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 12, color: AbraColors.deepBlue),
          ),
          if (showTerms)
            for (final term in offer.terms)
              Padding(
                padding: const EdgeInsets.only(top: 2),
                child: Text(
                  '- $term',
                  style: const TextStyle(
                    fontSize: 11,
                    color: AbraColors.deepBlue,
                  ),
                ),
              ),
          if (showTerms)
            const SizedBox(height: AbraSpacing.sm)
          else
            const Spacer(),
          Row(
            children: [
              Flexible(
                child: InkWell(
                  onTap: () async {
                    final messenger = ScaffoldMessenger.of(context);
                    final said = l10n.text(
                      CustomerStrings.homeOfferCopied,
                      <String, Object?>{'code': offer.code},
                    );
                    await Clipboard.setData(ClipboardData(text: offer.code));
                    messenger.showSnackBar(SnackBar(content: Text(said)));
                  },
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 6,
                    ),
                    decoration: BoxDecoration(
                      border: Border.all(color: AbraColors.blue),
                      borderRadius: BorderRadius.circular(6),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Flexible(
                          child: Text(
                            offer.code,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontWeight: FontWeight.w800,
                              color: AbraColors.blue,
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),
                        const Icon(
                          Icons.copy_outlined,
                          size: 14,
                          color: AbraColors.blue,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              const SizedBox(width: AbraSpacing.sm),
              if (offer.validTillText.isNotEmpty)
                Flexible(
                  child: Text(
                    l10n.text(
                      CustomerStrings.homeOfferValidTill,
                      <String, Object?>{'date': offer.validTillText},
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 11,
                      color: AbraColors.deepBlue,
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
    return card;
  }
}

/// A light card that says a home section has no server data yet.
class HomeNotConnectedCard extends StatelessWidget {
  const HomeNotConnectedCard({
    required this.icon,
    required this.text,
    super.key,
  });

  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(AbraSpacing.md),
      decoration: const BoxDecoration(
        color: AbraColors.lightBlue,
        borderRadius: AbraRadius.medium,
      ),
      child: Row(
        children: [
          Icon(icon, color: AbraColors.deepBlue, size: 20),
          const SizedBox(width: AbraSpacing.sm),
          Expanded(
            child: Text(
              text,
              style: const TextStyle(fontSize: 13, color: AbraColors.deepBlue),
            ),
          ),
        ],
      ),
    );
  }
}
