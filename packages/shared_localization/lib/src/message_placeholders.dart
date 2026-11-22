/// The placeholders of a message: its ICU argument names.
///
/// `Reference: {requestId}` has `requestId`; `{count, plural, one{# seat}
/// other{# seats}}` has `count` (the words inside the branches are text,
/// not placeholders); an argument inside a branch counts too. A translation
/// must have exactly the placeholders of the English message. The
/// translation pack tool and the backend's translation editor use the same
/// rule.
abstract final class MessagePlaceholders {
  static final RegExp _argument = RegExp(
    r'^\s*(\w+)\s*(?:,\s*(\w+)\s*(?:,([\s\S]*))?)?$',
  );

  static Set<String> of(String message) {
    final found = <String>{};
    _collect(message, found);
    return found;
  }

  static void _collect(String text, Set<String> found) {
    var i = 0;
    while (i < text.length) {
      if (text[i] != '{') {
        i++;
        continue;
      }
      final end = _closing(text, i);
      if (end < 0) {
        found.add('{unclosed');
        return;
      }
      final inner = text.substring(i + 1, end);
      final match = _argument.firstMatch(inner);
      if (match == null) {
        found.add('{$inner');
      } else {
        found.add(match.group(1)!);
        final type = match.group(2);
        final branches = match.group(3);
        if (branches != null &&
            (type == 'plural' || type == 'select' || type == 'selectordinal')) {
          var j = 0;
          while (j < branches.length) {
            if (branches[j] == '{') {
              final close = _closing(branches, j);
              if (close < 0) {
                found.add('{unclosed');
                break;
              }
              _collect(branches.substring(j + 1, close), found);
              j = close + 1;
            } else {
              j++;
            }
          }
        }
      }
      i = end + 1;
    }
  }

  static int _closing(String text, int open) {
    var depth = 0;
    for (var i = open; i < text.length; i++) {
      if (text[i] == '{') depth++;
      if (text[i] == '}' && --depth == 0) return i;
    }
    return -1;
  }
}
