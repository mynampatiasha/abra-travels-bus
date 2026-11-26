import 'package:flutter/material.dart';
import 'package:shared_localization/shared_localization.dart';

/// Table or List: how a screen shows its rows.
enum AbraView { table, list }

/// The one "Table | List" switch of every Abra screen.
///
/// The screen keeps the viewer's choice (`AbraView?`, null until they pick one)
/// and passes [AbraViewSwitch.resolve] of it here AND to the code that draws the
/// rows, so the highlighted segment is always the view on screen. A choice is
/// never overruled by the window width: before the first choice, narrow windows
/// start in List and wide ones in Table; after it, the chosen view stays at every
/// width and while searching, filtering or paging.
class AbraViewSwitch extends StatelessWidget {
  const AbraViewSwitch({
    super.key,
    required this.view,
    required this.onChanged,
  });

  /// The view shown now.
  final AbraView view;
  final ValueChanged<AbraView> onChanged;

  /// Below this width a screen starts in List (until the viewer picks a view).
  static const double listBelowWidth = 700;

  /// The view to show: the viewer's [chosen] one, else List when [width] is narrow.
  static AbraView resolve(AbraView? chosen, double width) =>
      chosen ?? (width < listBelowWidth ? AbraView.list : AbraView.table);

  /// [resolve] by the screen's width (MediaQuery), for screens without a LayoutBuilder.
  static AbraView resolveFor(BuildContext context, AbraView? chosen) =>
      resolve(chosen, MediaQuery.sizeOf(context).width);

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    return Semantics(
      label: l10n.text(AbraStrings.commonViewSwitchLabel),
      container: true,
      child: SegmentedButton<AbraView>(
        showSelectedIcon: false,
        style: const ButtonStyle(visualDensity: VisualDensity.compact),
        segments: <ButtonSegment<AbraView>>[
          ButtonSegment<AbraView>(
            value: AbraView.table,
            icon: const Icon(Icons.table_rows_outlined, size: 18),
            label: Text(
              l10n.text(AbraStrings.commonViewTable),
              key: const ValueKey<String>('abraViewTable'),
            ),
          ),
          ButtonSegment<AbraView>(
            value: AbraView.list,
            icon: const Icon(Icons.view_agenda_outlined, size: 18),
            label: Text(
              l10n.text(AbraStrings.commonViewList),
              key: const ValueKey<String>('abraViewList'),
            ),
          ),
        ],
        selected: <AbraView>{view},
        // Tapping the segment already shown keeps it (never an empty selection)
        emptySelectionAllowed: false,
        onSelectionChanged: (value) {
          if (value.isNotEmpty && value.first != view) onChanged(value.first);
        },
      ),
    );
  }
}
