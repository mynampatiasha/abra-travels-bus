import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../../app/providers.dart';
import '../../../l10n/customer_strings.dart';
import '../../discovery/controllers/search_form_controller.dart';
import '../../discovery/models/discovery_models.dart';
import '../../discovery/widgets/discovery_text.dart';

/// One popular route (`GET /popular-routes`), the same list the website shows.
@immutable
class PopularRoute {
  const PopularRoute({
    required this.origin,
    required this.destination,
    required this.originCityId,
    required this.destinationCityId,
    required this.busesThisWeek,
    this.minFarePaise,
  });

  factory PopularRoute.fromJson(JsonMap json) {
    final reader = JsonReader(json);
    return PopularRoute(
      origin: reader.string('origin'),
      destination: reader.string('destination'),
      originCityId: reader.stringOrNull('originCityId') ?? '',
      destinationCityId: reader.stringOrNull('destinationCityId') ?? '',
      busesThisWeek: (json['busesThisWeek'] as num?)?.toInt() ?? 0,
      minFarePaise: (json['minFarePaise'] as num?)?.toInt(),
    );
  }

  final String origin;
  final String destination;
  final String originCityId;
  final String destinationCityId;
  final int busesThisWeek;

  /// Lowest seat price a customer pays this week; null when no bus runs this week.
  final int? minFarePaise;

  /// Only a route with both city ids can start a search.
  bool get canSearch => originCityId.isNotEmpty && destinationCityId.isNotEmpty;
}

/// Where Home gets its popular routes from; replaced in tests so Home makes no request of its own.
abstract interface class PopularRoutesRepository {
  Future<List<PopularRoute>> popularRoutes();
}

/// `GET /popular-routes`: public, so a guest sees them too.
class ApiPopularRoutesRepository implements PopularRoutesRepository {
  const ApiPopularRoutesRepository(this._client);

  final ApiClient _client;

  @override
  Future<List<PopularRoute>> popularRoutes() async =>
      (await _client.get('popular-routes', authenticated: false)).decodeList(PopularRoute.fromJson);
}

final popularRoutesRepositoryProvider = Provider<PopularRoutesRepository>(
  (ref) => ApiPopularRoutesRepository(ref.watch(appDependenciesProvider).apiClient),
);

/// The popular routes. A failure or an empty list hides the section: Home never shows an error for it.
final popularRoutesProvider = FutureProvider.autoDispose<List<PopularRoute>>(
  (ref) => ref.watch(popularRoutesRepositoryProvider).popularRoutes(),
);

/// The home screen's "Popular routes": the routes Abra lists, each starting a search when tapped.
class PopularRoutesSection extends ConsumerWidget {
  const PopularRoutesSection({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final routes = (ref.watch(popularRoutesProvider).value ?? const <PopularRoute>[])
        .where((route) => route.canSearch)
        .toList();
    if (routes.isEmpty) return const SizedBox.shrink();
    final l10n = AbraLocalizations.of(context);
    final text = DiscoveryText(l10n);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: AbraSpacing.xs),
          child: Text(
            l10n.text(CustomerStrings.homePopularRoutesTitle),
            style: const TextStyle(
              fontSize: 17,
              fontWeight: FontWeight.bold,
              color: AbraColors.navy,
            ),
          ),
        ),
        const SizedBox(height: AbraSpacing.sm),
        Wrap(
          spacing: AbraSpacing.sm,
          runSpacing: AbraSpacing.sm,
          children: [
            for (final route in routes)
              _PopularRouteChip(
                key: Key('popular-route-${route.originCityId}-${route.destinationCityId}'),
                title: text.route(route.origin, route.destination),
                fare: route.minFarePaise == null
                    ? null
                    : l10n.text(
                        CustomerStrings.tripFareFrom,
                        <String, Object?>{'fare': text.fare(route.minFarePaise!, 'INR')},
                      ),
                onTap: () => ref.read(searchFormControllerProvider.notifier).useRecent(
                      RecentSearch(
                        from: City(id: route.originCityId, name: route.origin),
                        to: City(id: route.destinationCityId, name: route.destination),
                      ),
                    ),
              ),
          ],
        ),
      ],
    );
  }
}

class _PopularRouteChip extends StatelessWidget {
  const _PopularRouteChip({required this.title, required this.onTap, this.fare, super.key});

  final String title;
  final String? fare;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AbraColors.white,
      borderRadius: AbraRadius.medium,
      child: InkWell(
        borderRadius: AbraRadius.medium,
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 48),
          padding: const EdgeInsets.symmetric(horizontal: AbraSpacing.md, vertical: AbraSpacing.sm),
          decoration: BoxDecoration(
            borderRadius: AbraRadius.medium,
            border: Border.all(color: AbraColors.divider),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.alt_route, color: AbraColors.deepBlue, size: 20),
              const SizedBox(width: AbraSpacing.sm),
              Flexible(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: const TextStyle(fontWeight: FontWeight.w600, color: AbraColors.navy),
                    ),
                    if (fare != null)
                      Text(
                        fare!,
                        style: const TextStyle(fontSize: 12, color: AbraColors.textSecondary),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
