import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../../core/async_value_view.dart';
import '../../../l10n/customer_strings.dart';
import '../controllers/trip_search_controller.dart';
import '../models/discovery_models.dart';
import 'discovery_text.dart';

/// Combined result returned when the customer taps Apply in the Filter & Sorting sheet.
@immutable
class TripFilterResult {
  const TripFilterResult({required this.filters, required this.sort});

  final TripFilters filters;
  final TripSort sort;
}

/// Opens the Filter & Sorting sheet. Returns the chosen filters and sort order,
/// or null when dismissed without applying.
Future<TripFilterResult?> showTripFilterSheet(
  BuildContext context, {
  required TripSearchCriteria criteria,
  required TripFilters current,
  TripSort currentSort = TripSort.departureEarliest,
}) =>
    showModalBottomSheet<TripFilterResult>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (context) => _FilterSheet(
        criteria: criteria,
        initialFilters: current,
        initialSort: currentSort,
      ),
    );

class _FilterSheet extends ConsumerStatefulWidget {
  const _FilterSheet({
    required this.criteria,
    required this.initialFilters,
    required this.initialSort,
  });

  final TripSearchCriteria criteria;
  final TripFilters initialFilters;
  final TripSort initialSort;

  @override
  ConsumerState<_FilterSheet> createState() => _FilterSheetState();
}

class _FilterSheetState extends ConsumerState<_FilterSheet> {
  late TripFilters _filters = widget.initialFilters;
  late TripSort _sort = widget.initialSort;
  bool _showAllBoarding = false;
  bool _showAllDropping = false;

  Set<String> _toggled(Set<String> values, String key) =>
      values.contains(key) ? ({...values}..remove(key)) : {...values, key};

  static const _sheetSortOptions = <TripSort>[
    TripSort.fareLowest,
    TripSort.durationShortest,
    TripSort.departureEarliest,
    TripSort.departureLatest,
  ];

  String _sortLabel(AbraLocalizations l10n, TripSort option) {
    return switch (option) {
      TripSort.fareLowest => l10n.text(CustomerStrings.sortCheapestFirst),
      TripSort.durationShortest => l10n.text(CustomerStrings.sortFastestFirst),
      TripSort.departureEarliest => l10n.text(CustomerStrings.sortEarlyDeparture),
      TripSort.departureLatest => l10n.text(CustomerStrings.sortLateDeparture),
      TripSort.fareHighest => l10n.text(CustomerStrings.sortFareHighest),
    };
  }

  String _seatTypeLabel(AbraLocalizations l10n, String key) {
    return switch (key.toUpperCase()) {
      'SEATER' => l10n.text(CustomerStrings.filterSeatSeater),
      'SLEEPER' => l10n.text(CustomerStrings.filterSeatSleeper),
      _ => key,
    };
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final text = DiscoveryText(l10n);
    final options = ref.watch(searchFilterOptionsProvider(widget.criteria));
    final canClear = !_filters.isEmpty || _sort != TripSort.departureEarliest;

    return FractionallySizedBox(
      heightFactor: 0.88,
      child: Column(
        children: <Widget>[
          Padding(
            padding: const EdgeInsetsDirectional.only(
              start: AbraSpacing.lg,
              end: AbraSpacing.sm,
            ),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: Semantics(
                    header: true,
                    child: Text(
                      l10n.text(CustomerStrings.filterSortTitle),
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                  ),
                ),
                TextButton(
                  key: const Key('filter-remove-all'),
                  onPressed: !canClear
                      ? null
                      : () => setState(() {
                            _filters = TripFilters.none;
                            _sort = TripSort.departureEarliest;
                          }),
                  child: Text(l10n.text(CustomerStrings.filterRemoveAll)),
                ),
              ],
            ),
          ),
          Expanded(
            child: AsyncValueView<SearchFilterOptions>(
              value: options,
              onRetry: () =>
                  ref.invalidate(searchFilterOptionsProvider(widget.criteria)),
              data: (context, available) {
                final seatOptions = available.seatTypes.isNotEmpty
                    ? available.seatTypes
                    : const <FilterOption>[
                        FilterOption(key: 'SEATER', label: 'SEATER', count: 0),
                        FilterOption(key: 'SLEEPER', label: 'SLEEPER', count: 0),
                      ];
                return SingleChildScrollView(
                  padding: const EdgeInsets.symmetric(horizontal: AbraSpacing.lg),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                    _Section(
                      title: l10n.text(CustomerStrings.filterSortSection),
                      child: Wrap(
                        spacing: AbraSpacing.sm,
                        runSpacing: AbraSpacing.xs,
                        children: <Widget>[
                          for (final option in _sheetSortOptions)
                            ChoiceChip(
                              key: Key('sort-option-${option.wireValue}'),
                              label: Text(_sortLabel(l10n, option)),
                              selected: _sort == option,
                              onSelected: (_) => setState(() => _sort = option),
                            ),
                        ],
                      ),
                    ),
                    _Section(
                      title: l10n.text(CustomerStrings.filterSeatType),
                      child: Wrap(
                        spacing: AbraSpacing.sm,
                        children: <Widget>[
                          for (final option in seatOptions)
                            FilterChip(
                              key: Key('seat-type-${option.key}'),
                              label: Text(
                                option.count > 0
                                    ? l10n.text(
                                        CustomerStrings.filterOption,
                                        <String, Object?>{
                                          'label':
                                              _seatTypeLabel(l10n, option.key),
                                          'count': l10n.formatters
                                              .number(option.count),
                                        },
                                      )
                                    : _seatTypeLabel(l10n, option.key),
                              ),
                              selected: _filters.seatTypes.contains(option.key),
                              onSelected: (_) => setState(
                                () => _filters = _filters.copyWith(
                                  seatTypes: _toggled(
                                    _filters.seatTypes,
                                    option.key,
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.only(top: AbraSpacing.md),
                      child: SwitchListTile(
                        key: const Key('filter-single-seats'),
                        contentPadding: EdgeInsets.zero,
                        title: Text(l10n.text(CustomerStrings.filterSingleSeats)),
                        subtitle: Text(
                          l10n.text(CustomerStrings.filterSingleSeatsHint),
                        ),
                        value: _filters.singleSeatsOnly,
                        onChanged: (value) => setState(
                          () => _filters =
                              _filters.copyWith(singleSeatsOnly: value),
                        ),
                      ),
                    ),
                    _ChipGroup(
                      title: l10n.text(CustomerStrings.filterDeparture),
                      options: available.departureWindows
                          .where((option) => option.count > 0)
                          .toList(),
                      label: (option) => text.departureWindow(option.key),
                      selected: _filters.departureWindows,
                      onToggle: (key) => setState(
                        () => _filters = _filters.copyWith(
                          departureWindows: _toggled(
                            _filters.departureWindows,
                            key,
                          ),
                        ),
                      ),
                    ),
                    _ChipGroup(
                      title: l10n.text(CustomerStrings.filterBusType),
                      options: available.busTypes,
                      label: (option) => option.label,
                      selected: _filters.busTypes,
                      onToggle: (key) => setState(
                        () => _filters = _filters.copyWith(
                          busTypes: _toggled(_filters.busTypes, key),
                        ),
                      ),
                    ),
                    _Section(
                      title: l10n.text(CustomerStrings.filterAirConditioning),
                      child: Wrap(
                        spacing: AbraSpacing.sm,
                        children: <Widget>[
                          for (final isAc in const <bool>[true, false])
                            FilterChip(
                              key: Key('ac-filter-${isAc ? 'ac' : 'nonac'}'),
                              label: Text(text.airConditioning(isAc: isAc)),
                              selected: _filters.isAc == isAc,
                              onSelected: (selected) => setState(
                                () => _filters = _filters.copyWith(
                                  isAc: () => selected ? isAc : null,
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                    _ChipGroup(
                      title: l10n.text(CustomerStrings.filterArrival),
                      options: available.arrivalWindows
                          .where((option) => option.count > 0)
                          .toList(),
                      label: (option) => text.departureWindow(option.key),
                      selected: _filters.arrivalWindows,
                      onToggle: (key) => setState(
                        () => _filters = _filters.copyWith(
                          arrivalWindows: _toggled(
                            _filters.arrivalWindows,
                            key,
                          ),
                        ),
                      ),
                    ),
                    _ExpandablePointGroup(
                      keyPrefix: 'boarding',
                      title: l10n.text(CustomerStrings.filterBoardingPoints),
                      options: available.boardingPoints,
                      selected: _filters.boardingPointIds,
                      expanded: _showAllBoarding,
                      onExpand: () => setState(() => _showAllBoarding = true),
                      onToggle: (key) => setState(
                        () => _filters = _filters.copyWith(
                          boardingPointIds: _toggled(
                            _filters.boardingPointIds,
                            key,
                          ),
                        ),
                      ),
                    ),
                    _ExpandablePointGroup(
                      keyPrefix: 'dropping',
                      title: l10n.text(CustomerStrings.filterDroppingPoints),
                      options: available.droppingPoints,
                      selected: _filters.droppingPointIds,
                      expanded: _showAllDropping,
                      onExpand: () => setState(() => _showAllDropping = true),
                      onToggle: (key) => setState(
                        () => _filters = _filters.copyWith(
                          droppingPointIds: _toggled(
                            _filters.droppingPointIds,
                            key,
                          ),
                        ),
                      ),
                    ),
                    _ChipGroup(
                      title: l10n.text(CustomerStrings.filterOperator),
                      options: available.operators,
                      label: (option) => option.label,
                      selected: _filters.operatorIds,
                      onToggle: (key) => setState(
                        () => _filters = _filters.copyWith(
                          operatorIds: _toggled(_filters.operatorIds, key),
                        ),
                      ),
                    ),
                    _ChipGroup(
                      title: l10n.text(CustomerStrings.filterAmenities),
                      options: available.amenities,
                      label: (option) => text.amenity(option.key),
                      selected: _filters.amenities,
                      onToggle: (key) => setState(
                        () => _filters = _filters.copyWith(
                          amenities: _toggled(_filters.amenities, key),
                        ),
                      ),
                    ),
                    if (available.minFarePaise != null &&
                        available.maxFarePaise != null &&
                        available.maxFarePaise! > available.minFarePaise!)
                      _MaxFare(
                        minPaise: available.minFarePaise!,
                        maxPaise: available.maxFarePaise!,
                        value: _filters.maxFarePaise,
                        text: text,
                        onChanged: (value) => setState(
                          () => _filters = _filters.copyWith(
                            maxFarePaise: () => value,
                          ),
                        ),
                      ),
                    const SizedBox(height: AbraSpacing.lg),
                  ],
                ),
              );
              },
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(AbraSpacing.lg),
            child: AbraButton(
              key: const Key('filter-apply-button'),
              label: _filters.activeCount > 0
                  ? l10n.text(
                      CustomerStrings.filterApplyCount,
                      <String, Object?>{'count': _filters.activeCount},
                    )
                  : l10n.text(CustomerStrings.filterApply),
              variant: AbraButtonVariant.callToAction,
              expand: true,
              onPressed: () => Navigator.of(context).pop(
                TripFilterResult(filters: _filters, sort: _sort),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Section extends StatelessWidget {
  const _Section({required this.title, required this.child});

  final String title;
  final Widget child;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: AbraSpacing.lg),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Semantics(
              header: true,
              child: Text(title, style: Theme.of(context).textTheme.titleSmall),
            ),
            const SizedBox(height: AbraSpacing.sm),
            child,
          ],
        ),
      );
}

class _ChipGroup extends StatelessWidget {
  const _ChipGroup({
    required this.title,
    required this.options,
    required this.label,
    required this.selected,
    required this.onToggle,
  });

  final String title;
  final List<FilterOption> options;
  final String Function(FilterOption option) label;
  final Set<String> selected;
  final ValueChanged<String> onToggle;

  @override
  Widget build(BuildContext context) {
    if (options.isEmpty) return const SizedBox.shrink();
    final l10n = AbraLocalizations.of(context);
    return _Section(
      title: title,
      child: Wrap(
        spacing: AbraSpacing.sm,
        runSpacing: AbraSpacing.xs,
        children: <Widget>[
          for (final option in options)
            FilterChip(
              label: Text(
                l10n.text(CustomerStrings.filterOption, <String, Object?>{
                  'label': label(option),
                  'count': l10n.formatters.number(option.count),
                }),
              ),
              selected: selected.contains(option.key),
              onSelected: (_) => onToggle(option.key),
            ),
        ],
      ),
    );
  }
}

/// Boarding / Dropping point list showing up to 4 items initially with a "View N more" button.
class _ExpandablePointGroup extends StatelessWidget {
  const _ExpandablePointGroup({
    required this.keyPrefix,
    required this.title,
    required this.options,
    required this.selected,
    required this.expanded,
    required this.onExpand,
    required this.onToggle,
  });

  static const _initialLimit = 4;

  final String keyPrefix;
  final String title;
  final List<FilterOption> options;
  final Set<String> selected;
  final bool expanded;
  final VoidCallback onExpand;
  final ValueChanged<String> onToggle;

  @override
  Widget build(BuildContext context) {
    if (options.isEmpty) return const SizedBox.shrink();
    final l10n = AbraLocalizations.of(context);
    final hiddenCount = expanded || options.length <= _initialLimit
        ? 0
        : options.length - _initialLimit;
    final visible =
        hiddenCount > 0 ? options.take(_initialLimit).toList() : options;

    return _Section(
      title: title,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Wrap(
            spacing: AbraSpacing.sm,
            runSpacing: AbraSpacing.xs,
            children: <Widget>[
              for (final option in visible)
                FilterChip(
                  key: Key('$keyPrefix-point-${option.key}'),
                  label: Text(
                    option.count > 0
                        ? l10n.text(
                            CustomerStrings.filterOption,
                            <String, Object?>{
                              'label': option.label,
                              'count': l10n.formatters.number(option.count),
                            },
                          )
                        : option.label,
                  ),
                  selected: selected.contains(option.key),
                  onSelected: (_) => onToggle(option.key),
                ),
            ],
          ),
          if (hiddenCount > 0)
            Padding(
              padding: const EdgeInsets.only(top: AbraSpacing.xs),
              child: TextButton(
                key: Key('$keyPrefix-view-more'),
                onPressed: onExpand,
                child: Text(
                  l10n.text(
                    CustomerStrings.filterViewMore,
                    <String, Object?>{'count': hiddenCount},
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _MaxFare extends StatelessWidget {
  const _MaxFare({
    required this.minPaise,
    required this.maxPaise,
    required this.value,
    required this.text,
    required this.onChanged,
  });

  final int minPaise;
  final int maxPaise;
  final int? value;
  final DiscoveryText text;
  final ValueChanged<int?> onChanged;

  static const _stepPaise = 5000;

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final low = (minPaise ~/ _stepPaise) * _stepPaise;
    final high = ((maxPaise + _stepPaise - 1) ~/ _stepPaise) * _stepPaise;
    final current = (value ?? high).clamp(low, high);
    final label = l10n.text(
      CustomerStrings.filterMaxFareValue,
      <String, Object?>{'fare': text.fare(current, 'INR')},
    );
    return _Section(
      title: l10n.text(CustomerStrings.filterMaxFare),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(label),
          Slider(
            value: current.toDouble(),
            min: low.toDouble(),
            max: high.toDouble(),
            divisions: ((high - low) ~/ _stepPaise).clamp(1, 200),
            label: label,
            semanticFormatterCallback: (value) => l10n.text(
              CustomerStrings.filterMaxFareValue,
              <String, Object?>{'fare': text.fare(value.round(), 'INR')},
            ),
            onChanged: (value) =>
                onChanged(value.round() >= high ? null : value.round()),
          ),
        ],
      ),
    );
  }
}
