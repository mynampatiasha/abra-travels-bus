import 'package:flutter/material.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';

/// The documents of one bus, as the server sends them (`BusDocumentView`:
/// docType, validTill, daysLeft, status, files). Every required type that is
/// not there is listed as missing; an expired or expiring one says so. Used
/// by the admin app and the bus owner portal, so both show the same thing.
class AbraBusDocumentList extends StatelessWidget {
  const AbraBusDocumentList({
    required this.documents,
    this.requiredTypes = defaultRequiredTypes,
    this.onOpenFile,
    super.key,
  });

  /// The documents every bus must have (the backend's REQUIRED_BUS_DOC_TYPES).
  static const defaultRequiredTypes = <String>['RC', 'INSURANCE', 'PERMIT', 'FITNESS'];

  final List<Map<String, Object?>> documents;
  final List<String> requiredTypes;

  /// Opens one file of a document; no button when null.
  final void Function(Map<String, Object?> document, Map<String, Object?> file)? onOpenFile;

  static String typeLabel(AbraLocalizations l10n, String type) => l10n.text(switch (type) {
    'RC' => AbraStrings.busDocTypeRc,
    'INSURANCE' => AbraStrings.busDocTypeInsurance,
    'PERMIT' => AbraStrings.busDocTypePermit,
    'FITNESS' => AbraStrings.busDocTypeFitness,
    'POLLUTION' => AbraStrings.busDocTypePollution,
    'ROAD_TAX' => AbraStrings.busDocTypeRoadTax,
    _ => AbraStrings.busDocTypeOther,
  });

  static String _date(String iso) {
    final parts = iso.split('T').first.split('-');
    return parts.length == 3 ? '${parts[2]}/${parts[1]}/${parts[0]}' : iso;
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final text = Theme.of(context).textTheme;
    final present = <String>{for (final doc in documents) '${doc['docType']}'};
    final rows = <Widget>[
      for (final doc in documents) _row(context, l10n, doc),
      for (final type in requiredTypes)
        if (!present.contains(type))
          _line(
            context,
            icon: Icons.error_outline,
            color: AbraColors.danger,
            title: typeLabel(l10n, type),
            subtitle: l10n.text(AbraStrings.busDocMissing),
          ),
    ];
    if (documents.isEmpty && requiredTypes.isEmpty) {
      return Text(l10n.text(AbraStrings.busDocsNone), style: text.bodyMedium);
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (documents.isEmpty)
          Padding(
            padding: const EdgeInsets.only(bottom: AbraSpacing.sm),
            child: Text(l10n.text(AbraStrings.busDocsNone), style: text.bodyMedium),
          ),
        for (var i = 0; i < rows.length; i++) ...[
          if (i > 0) const Divider(height: 12),
          rows[i],
        ],
      ],
    );
  }

  Widget _row(BuildContext context, AbraLocalizations l10n, Map<String, Object?> doc) {
    final status = '${doc['status']}';
    final validTill = '${doc['validTill'] ?? ''}';
    final daysLeft = (doc['daysLeft'] as num?)?.toInt() ?? 0;
    final files = (doc['files'] as List?)?.whereType<Map<Object?, Object?>>().toList() ?? const [];
    final (IconData icon, Color color, String subtitle) = switch (status) {
      'EXPIRED' => (
        Icons.cancel_outlined,
        AbraColors.danger,
        l10n.text(AbraStrings.busDocExpired, {'date': _date(validTill)}),
      ),
      'EXPIRING' => (
        Icons.warning_amber_rounded,
        AbraColors.orange,
        daysLeft == 0
            ? l10n.text(AbraStrings.busDocExpiresToday)
            : l10n.text(AbraStrings.busDocExpiring, {'date': _date(validTill), 'days': daysLeft}),
      ),
      _ => (
        Icons.check_circle,
        AbraColors.teal,
        l10n.text(AbraStrings.busDocValid, {'date': _date(validTill)}),
      ),
    };
    final name = '${doc['docName'] ?? ''}';
    final type = '${doc['docType']}';
    return _line(
      context,
      icon: icon,
      color: color,
      title: type == 'OTHER' && name.isNotEmpty ? name : typeLabel(l10n, type),
      subtitle: '$subtitle · ${l10n.text(AbraStrings.busDocFiles, {'count': files.length})}',
      trailing: onOpenFile == null
          ? null
          : Wrap(
              spacing: 4,
              children: [
                for (final file in files)
                  IconButton(
                    tooltip: '${file['originalName'] ?? ''}',
                    icon: const Icon(Icons.description_outlined),
                    onPressed: () => onOpenFile!(doc, Map<String, Object?>.from(file)),
                  ),
              ],
            ),
    );
  }

  Widget _line(
    BuildContext context, {
    required IconData icon,
    required Color color,
    required String title,
    required String subtitle,
    Widget? trailing,
  }) {
    final text = Theme.of(context).textTheme;
    return Row(
      children: [
        Icon(icon, color: color, size: 20),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(title, style: text.titleSmall),
              Text(subtitle, style: text.bodyMedium?.copyWith(color: color)),
            ],
          ),
        ),
        ?trailing,
      ],
    );
  }
}

/// The seat map exactly as the operator drew it (`map` and `upperDeckMap`
/// of a saved layout: one string per row, `S` seat, `B` sleeper, `L` ladies,
/// `X` not for sale, `_` or `.` empty), with the seat numbers the server
/// gave each place. [saved] false adds a note that the standard map is shown.
class AbraSeatMap extends StatelessWidget {
  const AbraSeatMap({required this.layout, this.saved = true, super.key});

  final Map<String, Object?> layout;
  final bool saved;

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final text = Theme.of(context).textTheme;
    final lower = _rows(layout['map']);
    final upper = _rows(layout['upperDeckMap']);
    final numbers = <(int, int, int), String>{
      for (final seat in (layout['seats'] as List?)?.whereType<Map<Object?, Object?>>() ?? const <Map<Object?, Object?>>[])
        (
          (seat['deck'] as num?)?.toInt() ?? 1,
          (seat['row'] as num?)?.toInt() ?? 0,
          (seat['col'] as num?)?.toInt() ?? 0,
        ): '${seat['seatNumber'] ?? ''}',
    };
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (!saved)
          Padding(
            padding: const EdgeInsets.only(bottom: AbraSpacing.sm),
            child: Text(
              l10n.text(AbraStrings.seatMapNotSaved, {'layout': '${layout['layoutType'] ?? ''}'}),
              style: text.bodyMedium,
            ),
          ),
        Wrap(
          spacing: AbraSpacing.lg,
          runSpacing: AbraSpacing.md,
          alignment: WrapAlignment.center,
          children: [
            _deck(context, l10n, upper.isEmpty ? null : l10n.text(AbraStrings.seatMapLowerDeck), lower, 1, numbers),
            if (upper.isNotEmpty)
              _deck(context, l10n, l10n.text(AbraStrings.seatMapUpperDeck), upper, 2, numbers),
          ],
        ),
        const SizedBox(height: AbraSpacing.sm),
        Wrap(
          spacing: AbraSpacing.md,
          children: [
            _legend(context, AbraColors.blue, l10n.text(AbraStrings.seatMapSeat)),
            _legend(context, AbraColors.navy, l10n.text(AbraStrings.seatMapSleeper)),
            _legend(context, AbraColors.orange, l10n.text(AbraStrings.seatMapLadies)),
            _legend(context, AbraColors.textSecondary, l10n.text(AbraStrings.seatMapBlocked)),
          ],
        ),
      ],
    );
  }

  static List<String> _rows(Object? value) =>
      value is List ? [for (final row in value) '$row'] : const <String>[];

  Widget _deck(
    BuildContext context,
    AbraLocalizations l10n,
    String? title,
    List<String> rows,
    int deck,
    Map<(int, int, int), String> numbers,
  ) {
    final text = Theme.of(context).textTheme;
    return Container(
      padding: const EdgeInsets.all(AbraSpacing.md),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(AbraRadius.md),
        border: Border.all(color: AbraColors.border),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (title != null) Text(title, style: text.titleSmall),
          Padding(
            padding: const EdgeInsets.symmetric(vertical: AbraSpacing.xs),
            child: Text(l10n.text(AbraStrings.seatMapFront), style: text.bodySmall),
          ),
          for (var r = 0; r < rows.length; r++)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 2),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  for (var c = 0; c < rows[r].length; c++)
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 2),
                      child: _cell(context, rows[r][c], numbers[(deck, r, c)] ?? ''),
                    ),
                ],
              ),
            ),
        ],
      ),
    );
  }

  Widget _cell(BuildContext context, String code, String number) {
    final Color? color = switch (code) {
      'S' => AbraColors.blue,
      'B' => AbraColors.navy,
      'L' => AbraColors.orange,
      'X' => AbraColors.textSecondary,
      _ => null,
    };
    const width = 34.0;
    final height = code == 'B' ? 56.0 : 34.0;
    if (color == null) return const SizedBox(width: width, height: 34);
    return Container(
      key: ValueKey<String>('seat-$code-$number'),
      width: width,
      height: height,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(AbraRadius.sm),
        border: Border.all(color: color, width: 1.5),
      ),
      child: Text(number, style: Theme.of(context).textTheme.labelMedium?.copyWith(color: color)),
    );
  }

  Widget _legend(BuildContext context, Color color, String label) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Container(
        width: 12,
        height: 12,
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.12),
          border: Border.all(color: color),
          borderRadius: BorderRadius.circular(3),
        ),
      ),
      const SizedBox(width: 4),
      Text(label, style: Theme.of(context).textTheme.bodySmall),
    ],
  );
}
