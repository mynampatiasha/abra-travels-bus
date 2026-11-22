/**
 * The placeholders of a message: its ICU argument names. `Reference: {requestId}` has
 * `requestId`; `{count, plural, one{# seat} other{# seats}}` has `count` (the words inside the
 * branches are message text, not placeholders); an argument inside a branch counts too. A
 * translation must have exactly the placeholders of the English message.
 *
 * The same rule is used by documentation/_tools/translation_pack.py (import) and by
 * shared_localization's MessagePlaceholders (Flutter tests).
 */
const ARGUMENT = /^\s*(\w+)\s*(?:,\s*(\w+)\s*(?:,([\s\S]*))?)?$/;
const BRANCHING = new Set(['plural', 'select', 'selectordinal']);

function closing(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function collect(text: string, found: Set<string>): void {
  let i = 0;
  while (i < text.length) {
    if (text[i] !== '{') {
      i += 1;
      continue;
    }
    const end = closing(text, i);
    if (end < 0) {
      found.add('{unclosed');
      return;
    }
    const inner = text.slice(i + 1, end);
    const match = ARGUMENT.exec(inner);
    if (!match) {
      found.add(`{${inner}`);
    } else {
      found.add(match[1]!);
      const branches = match[3];
      if (branches !== undefined && BRANCHING.has(match[2] ?? '')) {
        let j = 0;
        while (j < branches.length) {
          if (branches[j] === '{') {
            const close = closing(branches, j);
            if (close < 0) {
              found.add('{unclosed');
              break;
            }
            collect(branches.slice(j + 1, close), found);
            j = close + 1;
          } else {
            j += 1;
          }
        }
      }
    }
    i = end + 1;
  }
}

/** Sorted argument names of [text]. A broken brace shows up as a name starting with `{`. */
export function placeholdersOf(text: string): string[] {
  const found = new Set<string>();
  collect(text, found);
  return [...found].sort();
}

export function samePlaceholders(text: string, english: string): boolean {
  const a = placeholdersOf(text);
  const b = placeholdersOf(english);
  return a.length === b.length && a.every((name, index) => name === b[index]);
}
