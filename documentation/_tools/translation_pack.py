#!/usr/bin/env python3
"""Translation pack for the 8 launch languages (master plan Appendix K, documentation/multilingual.md).

  export:  python3 documentation/_tools/translation_pack.py export documentation/translations/abra-translation-pack.csv
  import:  python3 documentation/_tools/translation_pack.py import <filled.csv> [--dry-run] [--comment=TEXT]
  status:  python3 documentation/_tools/translation_pack.py status
  backend: python3 documentation/_tools/translation_pack.py backend-catalogue

Export writes one row per English message of every app (shared, customer, admin, client portal, driver)
with one column per language, filled with the bundled translation where there is one (the driver app's
Telugu and Hindi, moved unchanged from its old Dart table, are marked for review). Import reads a filled
pack back and writes the ARB files, refusing a row whose {placeholders} differ from the English message
or whose language is not one of the 8. --comment=TEXT sets "@@comment" at the top of every ARB file it
writes: the launch languages ship AI draft translations marked "AI draft translation, pending
native-speaker review" until a native reviewer re-imports their language with their own comment
(documentation/multilingual.md).

backend-catalogue writes backend/src/modules/translations/bundled-catalogue.generated.ts: the bundled
English messages and translations of every namespace, which the backend's translation editor needs to
check placeholders and report missing translations. A backend unit test fails when it is out of date.

Placeholders are the ICU argument names ({name}, {count, plural, ...}); words inside plural branches are
message text, not placeholders. The backend (translation-placeholders.ts) uses the same rule.
"""
import csv
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LANGS = ['hi', 'te', 'kn', 'ta', 'ml', 'mr', 'bn']
SOURCES = {
    'shared': ROOT / 'packages/shared_localization/l10n/app_{lang}.arb',
    'customer_app': ROOT / 'apps/customer_app/l10n/customer_{lang}.arb',
    'admin_app': ROOT / 'apps/admin_app/l10n/admin_{lang}.arb',
    'client_portal': ROOT / 'apps/client_portal/l10n/portal_{lang}.arb',
    'driver_app': ROOT / 'apps/driver_app/l10n/driver_{lang}.arb',
}
# The namespace of each app in the backend's `translations` collection (GET /translations).
NAMESPACES = {'shared': 'shared', 'customer_app': 'customer', 'admin_app': 'admin',
              'client_portal': 'portal', 'driver_app': 'driver'}
REVIEW_NOTE = {'driver_app': 'te and hi moved unchanged from the old driver table: please review'}
CATALOGUE = ROOT / 'backend/src/modules/translations/bundled-catalogue.generated.ts'
ARGUMENT = re.compile(r'\s*(\w+)\s*(?:,\s*(\w+)\s*(?:,(.*))?)?$', re.S)


def _closing(text: str, start: int) -> int:
    depth = 0
    for i in range(start, len(text)):
        if text[i] == '{':
            depth += 1
        elif text[i] == '}':
            depth -= 1
            if depth == 0:
                return i
    return -1


def _names(text: str, found: set) -> None:
    i = 0
    while i < len(text):
        if text[i] != '{':
            i += 1
            continue
        end = _closing(text, i)
        if end < 0:
            found.add('{unclosed')
            return
        match = ARGUMENT.match(text[i + 1:end])
        if not match:
            found.add('{' + text[i + 1:end])
        else:
            found.add(match.group(1))
            if match.group(2) in ('plural', 'select', 'selectordinal') and match.group(3):
                branches = match.group(3)
                j = 0
                while j < len(branches):
                    if branches[j] == '{':
                        close = _closing(branches, j)
                        if close < 0:
                            found.add('{unclosed')
                            break
                        _names(branches[j + 1:close], found)
                        j = close + 1
                    else:
                        j += 1
        i = end + 1


def placeholders(text: str) -> list[str]:
    """The ICU argument names of a message: `{name}` and `{count, plural, one{# seat} other{# seats}}`
    give ['name'] and ['count']; arguments inside plural branches count too."""
    found: set = set()
    _names(text, found)
    return sorted(found)


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}


def messages(d: dict) -> dict:
    return {k: v for k, v in d.items() if not k.startswith('@')}


def export(target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    rows = 0
    with target.open('w', newline='', encoding='utf-8') as out:
        writer = csv.writer(out)
        writer.writerow(['app', 'key', 'placeholders', 'en', *LANGS, 'note'])
        for app, pattern in SOURCES.items():
            english = messages(load(Path(str(pattern).format(lang='en'))))
            done = {lang: messages(load(Path(str(pattern).format(lang=lang)))) for lang in LANGS}
            for key, text in english.items():
                filled = [done[l].get(key, '') for l in LANGS]
                note = REVIEW_NOTE.get(app, '') if any(filled) else ''
                writer.writerow([app, key, ' '.join(placeholders(text)), text, *filled, note])
                rows += 1
    print(f'{rows} messages written to {target}')


def import_pack(source: Path, dry_run: bool, comment: str = '') -> int:
    problems = []
    changes: dict[tuple[str, str], dict] = {}
    with source.open(encoding='utf-8') as handle:
        for line, row in enumerate(csv.DictReader(handle), start=2):
            app = row.get('app', '')
            if app not in SOURCES:
                problems.append(f'line {line}: unknown app {app!r}')
                continue
            english = messages(load(Path(str(SOURCES[app]).format(lang='en'))))
            key = row.get('key', '')
            if key not in english:
                problems.append(f'line {line}: {app}.{key} is not an English message any more')
                continue
            for lang in LANGS:
                text = (row.get(lang) or '').strip()
                if not text:
                    continue
                # keep the leading/trailing spaces of messages joined to other text (' and ')
                lead = english[key][:len(english[key]) - len(english[key].lstrip())]
                trail = english[key][len(english[key].rstrip()):]
                text = lead + text + trail
                if placeholders(text) != placeholders(english[key]):
                    problems.append(f'line {line}: {app}.{key} [{lang}] must keep the placeholders {placeholders(english[key])}')
                    continue
                changes.setdefault((app, lang), {})[key] = text
    for problem in problems:
        print('REFUSED', problem)
    for (app, lang), new in sorted(changes.items()):
        path = Path(str(SOURCES[app]).format(lang=lang))
        current = load(path) or {'@@locale': lang}
        current.pop('@@comment', None)
        current.update(new)
        # @@locale and @@comment stay at the top so a re-import gives a small diff
        head = {'@@locale': current.pop('@@locale', lang)}
        if comment:
            head['@@comment'] = comment
        current = {**head, **current}
        print(f'{app} {lang}: {len(new)} messages' + (' (dry run)' if dry_run else ''))
        if not dry_run:
            path.write_text(json.dumps(current, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return 1 if problems else 0


def status() -> None:
    print(f"{'app':14} {'en':>5} " + ' '.join(f'{l:>5}' for l in LANGS))
    for app, pattern in SOURCES.items():
        english = messages(load(Path(str(pattern).format(lang='en'))))
        counts = [len(messages(load(Path(str(pattern).format(lang=l)))).keys() & english.keys()) for l in LANGS]
        print(f'{app:14} {len(english):>5} ' + ' '.join(f'{c:>5}' for c in counts))


def catalogue_data() -> dict:
    """{namespace: {'en': {key: text}, 'hi': {...}, ...}} from the bundled ARB files."""
    data = {}
    for app, pattern in SOURCES.items():
        english = messages(load(Path(str(pattern).format(lang='en'))))
        entry = {'en': dict(sorted(english.items()))}
        for lang in LANGS:
            done = messages(load(Path(str(pattern).format(lang=lang))))
            entry[lang] = {k: done[k] for k in sorted(done) if k in english}
        data[NAMESPACES[app]] = entry
    return data


def backend_catalogue() -> None:
    data = catalogue_data()
    body = json.dumps(data, ensure_ascii=False, indent=2)
    CATALOGUE.write_text(
        '/* eslint-disable */\n'
        '// Generated by documentation/_tools/translation_pack.py backend-catalogue. Do not edit by hand:\n'
        '// change the ARB files and run the command again (a unit test checks it is up to date).\n'
        'export const BUNDLED_CATALOGUE: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, string>>>>>> = '
        + body + ';\n', encoding='utf-8')
    total = sum(len(v['en']) for v in data.values())
    print(f'{total} English messages in {len(data)} namespaces written to {CATALOGUE.relative_to(ROOT)}')


if __name__ == '__main__':
    if len(sys.argv) >= 3 and sys.argv[1] == 'export':
        export(Path(sys.argv[2]))
    elif len(sys.argv) >= 3 and sys.argv[1] == 'import':
        note = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--comment=')), '')
        sys.exit(import_pack(Path(sys.argv[2]), '--dry-run' in sys.argv, note))
    elif len(sys.argv) >= 2 and sys.argv[1] == 'status':
        status()
    elif len(sys.argv) >= 2 and sys.argv[1] == 'backend-catalogue':
        backend_catalogue()
    else:
        print(__doc__)
        sys.exit(2)
