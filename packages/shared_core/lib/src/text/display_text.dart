/// Turns a value from an API answer into text for the screen.
///
/// Backend answers often carry an object where a screen wants a word: an
/// operator `{id, name}`, a route `{from, to}`, an actor `{userId, ...}`.
/// Interpolating such a value (`'${row['operator']}'`) prints Dart's
/// `{name: null, ...}`; this reads the readable part instead.
///
/// - `null`, an empty string and the text `null` give [fallback].
/// - A map with `from` and `to` gives `from → to`.
/// - Any other map gives its first non-empty name-like field
///   ([nameKeys], in that order), or [fallback] when it has none. It never
///   prints the map itself.
/// - A list gives its readable items joined with `, `.
/// - Anything else gives its text, trimmed.
String displayText(Object? value, {String fallback = ''}) {
  final text = _read(value, 0);
  return text == null || text.isEmpty ? fallback : text;
}

/// The fields of an object that name it, most specific first.
const List<String> nameKeys = <String>[
  'name',
  'displayName',
  'fullName',
  'companyName',
  'title',
  'label',
  'registrationNumber',
  'code',
  'tripCode',
];

String? _read(Object? value, int depth) {
  if (value == null || depth > 3) return null;
  if (value is String) {
    final text = value.trim();
    return text.isEmpty || text == 'null' ? null : text;
  }
  if (value is Map) {
    final from = _read(value['from'], depth + 1);
    final to = _read(value['to'], depth + 1);
    if (from != null && to != null) return '$from → $to';
    for (final key in nameKeys) {
      final text = _read(value[key], depth + 1);
      if (text != null) return text;
    }
    return null;
  }
  if (value is Iterable) {
    final parts = <String>[
      for (final item in value) ?_read(item, depth + 1),
    ];
    return parts.isEmpty ? null : parts.join(', ');
  }
  return _read(value.toString(), depth + 1);
}
