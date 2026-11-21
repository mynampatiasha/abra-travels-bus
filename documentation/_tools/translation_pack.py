#!/usr/bin/env python3
"""Translation pack for the 8 launch languages (master plan Appendix K, documentation/multilingual.md).

  export:  python3 documentation/_tools/translation_pack.py export documentation/translations/abra-translation-pack.csv
  import:  python3 documentation/_tools/translation_pack.py import <filled.csv> [--dry-run]
  status:  python3 documentation/_tools/translation_pack.py status

Export writes one row per English message of every app (shared, customer, admin, client portal) and the
driver app's own table, with one empty column per language (the driver app's existing Telugu and Hindi
are filled in for review). Import reads a filled pack back and writes the ARB files, refusing a row whose
{placeholders} differ from the English message or whose language is not one of the 8. Nothing is machine
translated: the text comes only from the people who fill the pack.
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
}
DRIVER = ROOT / 'apps/driver_app/lib/core/l10n/driver_strings.dart'
PLACEHOLDER = re.compile(r'\{(\w+)')


def placeholders(text: str) -> list[str]:
    return sorted(set(PLACEHOLDER.findall(text)))


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}


def messages(d: dict) -> dict:
    return {k: v for k, v in d.items() if not k.startswith('@')}


def driver_table() -> dict:
    """The driver app keeps its strings in Dart: {'key': {'en': ..., 'te': ..., 'hi': ...}}."""
    text = DRIVER.read_text(encoding='utf-8')
    table = {}
    for key, body in re.findall(r"'(\w+)':\s*\{(.*?)\},", text, re.S):
        values = dict(re.findall(r"'(\w\w)':\s*'((?:[^'\\]|\\.)*)'", body))
        if 'en' in values:
            table[key] = values
    return table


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
                writer.writerow([app, key, ' '.join(placeholders(text)), text, *[done[l].get(key, '') for l in LANGS], ''])
                rows += 1
        for key, values in driver_table().items():
            writer.writerow(['driver_app', key, '', values['en'], *[values.get(l, '') for l in LANGS],
                             'te and hi already in the app: please review' if ('te' in values or 'hi' in values) else ''])
            rows += 1
    print(f'{rows} messages written to {target}')


def import_pack(source: Path, dry_run: bool) -> int:
    problems = []
    changes: dict[tuple[str, str], dict] = {}
    with source.open(encoding='utf-8') as handle:
        for line, row in enumerate(csv.DictReader(handle), start=2):
            app = row.get('app', '')
            if app == 'driver_app':
                continue  # the driver table is Dart code: copy reviewed text into driver_strings.dart by hand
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
    table = driver_table()
    print(f"{'driver_app':14} {len(table):>5} " + ' '.join(f'{sum(1 for v in table.values() if l in v):>5}' for l in LANGS))


if __name__ == '__main__':
    if len(sys.argv) >= 3 and sys.argv[1] == 'export':
        export(Path(sys.argv[2]))
    elif len(sys.argv) >= 3 and sys.argv[1] == 'import':
        sys.exit(import_pack(Path(sys.argv[2]), '--dry-run' in sys.argv))
    elif len(sys.argv) >= 2 and sys.argv[1] == 'status':
        status()
    else:
        print(__doc__)
        sys.exit(2)
