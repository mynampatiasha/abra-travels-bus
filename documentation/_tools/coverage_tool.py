#!/usr/bin/env python3
"""Coverage helper for rule R13.

Reads line ranges of documentation/abra-master-plan.md, takes every table row in them, finds the
endpoints each row names (METHOD /path), and checks them against:
  * the routes really declared in backend/src (@Controller prefix + @Get/@Post/... path), and
  * the e2e specs (*.e2e-spec.ts) that call that route (request(...).get('/path') etc.).

Usage: python3 documentation/_tools/coverage_tool.py <start>-<end>[,<start>-<end>...] [label]
Prints a markdown table: item | plan line | endpoint | status | file | test.
Status for an endpoint row: "done and tested" when the route exists and an e2e spec calls it,
"built, not yet tested" when only the route exists, "not done" when the route does not exist.
Rows without an endpoint (UI only) are printed with status "check" for the session to fill in.
"""
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PLAN = os.path.join(ROOT, 'documentation', 'abra-master-plan.md')
SRC = os.path.join(ROOT, 'backend', 'src')

ENDPOINT = re.compile(r'\b(GET|POST|PATCH|PUT|DELETE)\s+(/[A-Za-z0-9_\-/:{}.]*)')
DECOR = re.compile(r"@(Get|Post|Patch|Put|Delete)\(\s*(?:'([^']*)'|\"([^\"]*)\")?\s*\)")
CTRL = re.compile(r"@Controller\(\s*(?:'([^']*)'|\"([^\"]*)\"|\{[^}]*path:\s*'([^']*)')?")


def norm(path):
    path = '/' + path.strip('/')
    path = path.split('?')[0]
    segs = []
    for s in path.split('/'):
        if s.startswith(':') or (s.startswith('{') and s.endswith('}')):
            segs.append(':p')
        else:
            segs.append(s)
    return '/'.join(segs).rstrip('/') or '/'


def load_routes():
    routes = {}
    for dirpath, _, files in os.walk(SRC):
        for f in files:
            if not f.endswith('.ts') or f.endswith('.spec.ts') or f.endswith('e2e-spec.ts'):
                continue
            p = os.path.join(dirpath, f)
            text = open(p, encoding='utf-8', errors='replace').read()
            if '@Controller' not in text:
                continue
            prefix = ''
            for line in text.splitlines():
                m = CTRL.search(line)
                if m:
                    prefix = m.group(1) or m.group(2) or m.group(3) or ''
                    continue
                d = DECOR.search(line)
                if d:
                    sub = d.group(2) or d.group(3) or ''
                    key = (d.group(1).upper(), norm(prefix + '/' + sub))
                    routes.setdefault(key, os.path.relpath(p, ROOT))
    return routes


def load_e2e():
    calls = {}
    call = re.compile(r"\b(get|post|patch|put|del|delete)\w*\(\s*(?:[A-Za-z_.()]+\s*,\s*)?[`'\"]([^`'\"]+)[`'\"]", re.I)
    for dirpath, _, files in os.walk(SRC):
        for f in files:
            if not f.endswith('e2e-spec.ts'):
                continue
            p = os.path.join(dirpath, f)
            text = open(p, encoding='utf-8', errors='replace').read()
            for m in call.finditer(text):
                raw = m.group(2)
                for pre in ('${API}', '${API_PREFIX}', '${api}', '${prefix}'):
                    raw = raw.replace(pre, '')
                if raw.startswith('/api/v1'):
                    raw = raw[len('/api/v1'):]
                raw = re.sub(r'\$\{[^}]*\}', ':p', raw)
                if not raw.startswith('/'):
                    continue
                method = m.group(1).upper()
                method = 'DELETE' if method == 'DEL' else method
                key = (method, norm(raw))
                calls.setdefault(key, os.path.basename(p))
    return calls


def match(key, table):
    if key in table:
        return table[key]
    method, path = key
    want = path.split('/')
    for (m, p), v in table.items():
        if m != method:
            continue
        have = p.split('/')
        if len(have) == len(want) and all(a == b or a == ':p' or b == ':p' for a, b in zip(have, want)):
            return v
    return None


GENERIC_CONFIRM = 'confirm of a delete or revoke'


def main():
    ui_status = 'check'
    ui_file = ''
    args = sys.argv[1:]
    if '--ui-status' in args:
        k = args.index('--ui-status')
        ui_status = args[k + 1]
        del args[k:k + 2]
    if '--ui-file' in args:
        k = args.index('--ui-file')
        ui_file = args[k + 1]
        del args[k:k + 2]
    ui_text = ''
    if '--ui-glob' in args:
        import glob
        k = args.index('--ui-glob')
        for pattern in args[k + 1].split(','):
            for f in glob.glob(os.path.join(ROOT, pattern), recursive=True):
                ui_text += open(f, encoding='utf-8', errors='replace').read() + '\n'
        del args[k:k + 2]
    sys.argv[1:] = args
    generic = {
        'row (open the record)': ['onTap'],
        '(icon)': ['IconButton', 'Switch('],
        'table': ['Table view', 'DataTable'],
        'list': ['List view', 'ListView'],
        'answer items': ['ChoiceChip', 'TextField'],
    }

    def ui_found(label):
        if not ui_text:
            return True
        key = label.strip().lower()
        tokens = generic.get(key, [label.strip()])
        return any(t.lower() in ui_text.lower() for t in tokens)
    ranges = []
    for part in sys.argv[1].split(','):
        a, b = part.split('-')
        ranges.append((int(a), int(b)))
    lines = open(PLAN, encoding='utf-8').read().splitlines()
    routes, e2e = load_routes(), load_e2e()
    print('| # | item | plan line | endpoint | status | built in | e2e test |')
    print('|---|---|---|---|---|---|---|')
    n = 0
    seen = set()
    counts = {}
    section = ''
    for a, b in ranges:
        for i in range(a, b + 1):
            line = lines[i - 1]
            if line.startswith('#'):
                section = line.lstrip('# ').strip()
            if not line.startswith('|') or set(line.replace('|', '').strip()) <= set('-: '):
                continue
            cells = [c.strip() for c in line.replace('\\|', '/').strip().strip('|').split('|')]
            if cells and cells[0] in ('Item', 'Button / element', 'Area', 'Where', 'Feature', 'Event', 'Collection'):
                continue
            item = ' / '.join(c for c in cells[:2] if c)[:110].replace('|', '/')
            eps = ENDPOINT.findall(line)
            if not eps:
                n += 1
                st = ui_status
                label = cells[1] if len(cells) >= 6 else (cells[0] if len(cells) == 5 else '')
                if label and not ui_found(label):
                    st = f'not done: "{label}" is not on the screen'
                    counts['not done (UI)'] = counts.get('not done (UI)', 0) + 1
                else:
                    counts[ui_status] = counts.get(ui_status, 0) + 1
                print(f'| {n} | {section[:30]}: {item} | {i} | - | {st} | {ui_file} | |')
                continue
            if GENERIC_CONFIRM in line:
                n += 1
                st = 'not done: master plan difference (generic confirm row; the dialog calls the endpoint of the button that opened it, listed on the row above)'
                counts['not done (plan difference)'] = counts.get('not done (plan difference)', 0) + 1
                print(f'| {n} | {section[:30]}: {item} | {i} | {eps[0][0]} {eps[0][1]} | {st} | | |')
                continue
            for method, path in eps:
                key = (method, norm(path))
                if (key, item) in seen:
                    continue
                seen.add((key, item))
                n += 1
                built = match(key, routes)
                tested = match(key, e2e) if built else None
                status = 'done and tested' if tested else ('built, not yet tested' if built else 'not done')
                counts[status] = counts.get(status, 0) + 1
                print(f'| {n} | {section[:30]}: {item} | {i} | {method} {path} | {status} | {built or ""} | {tested or ""} |')
    print()
    print('Counts: ' + ', '.join(f'{k}: {v}' for k, v in sorted(counts.items())) + f' (total {n})')


if __name__ == '__main__':
    main()
