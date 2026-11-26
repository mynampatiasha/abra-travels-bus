import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../app/providers.dart';
import '../../l10n/portal_strings.dart';

class PortalRatingsFilter {
  const PortalRatingsFilter({this.from, this.to, this.stars});

  final DateTime? from;
  final DateTime? to;
  final int? stars;

  PortalRatingsFilter copyWith({
    DateTime? from,
    DateTime? to,
    int? stars,
    bool clearStars = false,
  }) =>
      PortalRatingsFilter(
        from: from ?? this.from,
        to: to ?? this.to,
        stars: clearStars ? null : (stars ?? this.stars),
      );

  @override
  bool operator ==(Object other) =>
      other is PortalRatingsFilter &&
      other.from == from &&
      other.to == to &&
      other.stars == stars;

  @override
  int get hashCode => Object.hash(from, to, stars);
}

String _apiDate(DateTime dt) {
  final m = dt.month.toString().padLeft(2, '0');
  final d = dt.day.toString().padLeft(2, '0');
  return '${dt.year}-$m-$d';
}

final clientRatingsProvider = FutureProvider.autoDispose
    .family<AbraRatingsPageData, PortalRatingsFilter>((ref, filter) async {
  final client = ref.watch(appDependenciesProvider).apiClient;
  final query = <String, Object?>{
    'page': 1,
    'pageSize': 50,
    if (filter.from != null) 'from': _apiDate(filter.from!),
    if (filter.to != null) 'to': _apiDate(filter.to!),
    if (filter.stars != null) 'stars': filter.stars,
  };
  final response = await client.get('client/ratings', query: query);
  return AbraRatingsPageData.fromJson(
    Map<String, Object?>.from(response.data as Map),
  );
});

/// Operator portal ratings page (tenant-isolated by the backend).
class ClientRatingsScreen extends ConsumerStatefulWidget {
  const ClientRatingsScreen({super.key});

  @override
  ConsumerState<ClientRatingsScreen> createState() =>
      _ClientRatingsScreenState();
}

class _ClientRatingsScreenState extends ConsumerState<ClientRatingsScreen> {
  PortalRatingsFilter _filter = const PortalRatingsFilter();

  Future<void> _pickDateRange() async {
    final now = DateTime.now();
    final picked = await showDateRangePicker(
      context: context,
      firstDate: DateTime(now.year - 2),
      lastDate: DateTime(now.year + 1),
      initialDateRange: _filter.from != null && _filter.to != null
          ? DateTimeRange(start: _filter.from!, end: _filter.to!)
          : null,
    );
    if (picked != null && mounted) {
      setState(() {
        _filter = _filter.copyWith(from: picked.start, to: picked.end);
      });
    }
  }

  Future<void> _markComplete(String id, String? note) async {
    final client = ref.read(appDependenciesProvider).apiClient;
    await client.patch(
      'client/ratings/$id/complete',
      body: <String, Object?>{
        if (note != null && note.isNotEmpty) 'note': note,
      },
    );
    if (!mounted) return;
    ref.invalidate(clientRatingsProvider(_filter));
    ScaffoldMessenger.of(context)
      ..clearSnackBars()
      ..showSnackBar(
        SnackBar(
          content: Text(
            AbraLocalizations.of(context).text(
              PortalStrings.ratingsFollowUpSaved,
            ),
          ),
        ),
      );
  }

  AbraRatingsLabels _labels(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    return AbraRatingsLabels(
      averageTitle: l10n.text(PortalStrings.ratingsAverageTitle),
      noRatingsYet: l10n.text(PortalStrings.ratingsNoRatings),
      ratingsCount: (count) => l10n.text(
        PortalStrings.ratingsCountLabel,
        <String, Object?>{'count': count},
      ),
      fromDate: l10n.text(PortalStrings.ratingsFromDate),
      toDate: l10n.text(PortalStrings.ratingsToDate),
      clearFilters: l10n.text(PortalStrings.ratingsClearFilters),
      emptyTitle: l10n.text(PortalStrings.ratingsEmptyTitle),
      emptyMessage: l10n.text(PortalStrings.ratingsEmptyMessage),
      viewAction: l10n.text(PortalStrings.ratingsView),
      markCompleteAction: l10n.text(PortalStrings.ratingsMarkComplete),
      followUpCompleted: l10n.text(PortalStrings.ratingsFollowUpCompleted),
      followUpPending: l10n.text(PortalStrings.ratingsFollowUpPending),
      followUpDialogTitle: l10n.text(PortalStrings.ratingsFollowUpDialogTitle),
      followUpNoteLabel: l10n.text(PortalStrings.ratingsFollowUpNoteLabel),
      confirmComplete: l10n.text(PortalStrings.ratingsFollowUpConfirm),
      cancel: l10n.text(AbraStrings.commonCancel),
      close: l10n.text(AbraStrings.commonClose),
      customerLabel: l10n.text(PortalStrings.ratingsCustomerLabel),
      pnrLabel: l10n.text(PortalStrings.ratingsPnrLabel),
      commentLabel: l10n.text(PortalStrings.ratingsCommentLabel),
      noteLabel: l10n.text(PortalStrings.ratingsNoteLabel),
      allStarsFilter: l10n.text(PortalStrings.campaignsTabAll),
      tagLabels: {
        'CLEANLINESS': l10n.text(PortalStrings.ratingsTagCleanliness),
        'PUNCTUALITY': l10n.text(PortalStrings.ratingsTagPunctuality),
        'STAFF_BEHAVIOUR': l10n.text(PortalStrings.ratingsTagStaffBehaviour),
        'OVERALL_EXPERIENCE':
            l10n.text(PortalStrings.ratingsTagOverallExperience),
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final access = ref.watch(accessProvider);
    final state = ref.watch(clientRatingsProvider(_filter));

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(
            AbraSpacing.md,
            AbraSpacing.md,
            AbraSpacing.md,
            0,
          ),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      l10n.text(PortalStrings.ratingsTitle),
                      style: Theme.of(context).textTheme.headlineSmall,
                    ),
                    const SizedBox(height: 2),
                    Text(
                      l10n.text(PortalStrings.ratingsSubtitle),
                      style: Theme.of(context)
                          .textTheme
                          .bodyMedium
                          ?.copyWith(color: AbraColors.textSecondary),
                    ),
                  ],
                ),
              ),
              IconButton(
                tooltip: l10n.text(AbraStrings.commonRetry),
                onPressed: () =>
                    ref.invalidate(clientRatingsProvider(_filter)),
                icon: const Icon(Icons.refresh),
              ),
            ],
          ),
        ),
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
                      onPressed: () =>
                          ref.invalidate(clientRatingsProvider(_filter)),
                      child: Text(l10n.text(AbraStrings.commonRetry)),
                    ),
                  ],
                ),
              ),
            ),
            data: (data) => AbraRatingsBoard(
              data: data,
              labels: _labels(context),
              canManage: access.can(PermissionKeys.ratingsManage),
              fromDate: _filter.from,
              toDate: _filter.to,
              selectedStar: _filter.stars,
              onPickDateRange: _pickDateRange,
              onClearFilters: () =>
                  setState(() => _filter = const PortalRatingsFilter()),
              onSelectStar: (star) => setState(
                () => _filter = star == null
                    ? _filter.copyWith(clearStars: true)
                    : _filter.copyWith(stars: star),
              ),
              onMarkComplete: _markComplete,
            ),
          ),
        ),
      ],
    );
  }
}
