import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../app/providers.dart';
import '../../l10n/admin_strings.dart';

class RatingsFilter {
  const RatingsFilter({this.from, this.to, this.stars});

  final DateTime? from;
  final DateTime? to;
  final int? stars;

  RatingsFilter copyWith({
    DateTime? from,
    DateTime? to,
    int? stars,
    bool clearDates = false,
    bool clearStars = false,
  }) =>
      RatingsFilter(
        from: clearDates ? null : (from ?? this.from),
        to: clearDates ? null : (to ?? this.to),
        stars: clearStars ? null : (stars ?? this.stars),
      );

  @override
  bool operator ==(Object other) =>
      other is RatingsFilter &&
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

final adminRatingsProvider = FutureProvider.autoDispose
    .family<AbraRatingsPageData, RatingsFilter>((ref, filter) async {
  final client = ref.watch(appDependenciesProvider).apiClient;
  final query = <String, Object?>{
    'page': 1,
    'pageSize': 50,
    if (filter.from != null) 'from': _apiDate(filter.from!),
    if (filter.to != null) 'to': _apiDate(filter.to!),
    if (filter.stars != null) 'stars': filter.stars,
  };
  final response = await client.get('admin/ratings', query: query);
  return AbraRatingsPageData.fromJson(
    Map<String, Object?>.from(response.data as Map),
  );
});

/// Admin customer ratings list, average summary, 5..1 breakdown, and follow-up actions.
class AdminRatingsPage extends ConsumerStatefulWidget {
  const AdminRatingsPage({super.key});

  @override
  ConsumerState<AdminRatingsPage> createState() => _AdminRatingsPageState();
}

class _AdminRatingsPageState extends ConsumerState<AdminRatingsPage> {
  RatingsFilter _filter = const RatingsFilter();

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
      'admin/ratings/$id/complete',
      body: <String, Object?>{
        if (note != null && note.isNotEmpty) 'note': note,
      },
    );
    if (!mounted) return;
    ref.invalidate(adminRatingsProvider(_filter));
    ScaffoldMessenger.of(context)
      ..clearSnackBars()
      ..showSnackBar(
        SnackBar(
          content: Text(
            AbraLocalizations.of(context).text(AdminStrings.ratingsFollowUpSaved),
          ),
        ),
      );
  }

  AbraRatingsLabels _labels(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    return AbraRatingsLabels(
      averageTitle: l10n.text(AdminStrings.ratingsAverageTitle),
      noRatingsYet: l10n.text(AdminStrings.ratingsNoRatings),
      ratingsCount: (count) => l10n.text(
        AdminStrings.ratingsCountLabel,
        <String, Object?>{'count': count},
      ),
      fromDate: l10n.text(AdminStrings.ratingsFromDate),
      toDate: l10n.text(AdminStrings.ratingsToDate),
      clearFilters: l10n.text(AdminStrings.ratingsClearFilters),
      emptyTitle: l10n.text(AdminStrings.ratingsEmptyTitle),
      emptyMessage: l10n.text(AdminStrings.ratingsEmptyMessage),
      viewAction: l10n.text(AdminStrings.ratingsView),
      markCompleteAction: l10n.text(AdminStrings.ratingsMarkComplete),
      followUpCompleted: l10n.text(AdminStrings.ratingsFollowUpCompleted),
      followUpPending: l10n.text(AdminStrings.ratingsFollowUpPending),
      followUpDialogTitle: l10n.text(AdminStrings.ratingsFollowUpDialogTitle),
      followUpNoteLabel: l10n.text(AdminStrings.ratingsFollowUpNoteLabel),
      confirmComplete: l10n.text(AdminStrings.ratingsFollowUpConfirm),
      cancel: l10n.text(AbraStrings.commonCancel),
      close: l10n.text(AbraStrings.commonClose),
      customerLabel: l10n.text(AdminStrings.ratingsCustomerLabel),
      pnrLabel: l10n.text(AdminStrings.ratingsPnrLabel),
      commentLabel: l10n.text(AdminStrings.ratingsCommentLabel),
      noteLabel: l10n.text(AdminStrings.ratingsNoteLabel),
      allStarsFilter: l10n.text(AdminStrings.listAll),
      tagLabels: {
        'CLEANLINESS': l10n.text(AdminStrings.ratingsTagCleanliness),
        'PUNCTUALITY': l10n.text(AdminStrings.ratingsTagPunctuality),
        'STAFF_BEHAVIOUR': l10n.text(AdminStrings.ratingsTagStaffBehaviour),
        'OVERALL_EXPERIENCE':
            l10n.text(AdminStrings.ratingsTagOverallExperience),
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final access = ref.watch(accessProvider);
    final state = ref.watch(adminRatingsProvider(_filter));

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
                      l10n.text(AdminStrings.ratingsTitle),
                      style: Theme.of(context).textTheme.headlineSmall,
                    ),
                    const SizedBox(height: 2),
                    Text(
                      l10n.text(AdminStrings.ratingsSubtitle),
                      style: Theme.of(context)
                          .textTheme
                          .bodyMedium
                          ?.copyWith(color: AbraColors.textSecondary),
                    ),
                  ],
                ),
              ),
              IconButton(
                tooltip: l10n.text(AdminStrings.listRefresh),
                onPressed: () => ref.invalidate(adminRatingsProvider(_filter)),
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
                          ref.invalidate(adminRatingsProvider(_filter)),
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
              showOperatorName: true,
              onPickDateRange: _pickDateRange,
              onClearFilters: () => setState(() => _filter = const RatingsFilter()),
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
