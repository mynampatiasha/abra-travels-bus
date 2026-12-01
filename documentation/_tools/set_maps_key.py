"""Gives the web apps their Google Maps key without putting it in git.

Set ABRA_MAPS_WEB_KEY in the environment (on this computer or in the deploy job), then run

    python documentation/_tools/set_maps_key.py

It writes apps/<app>/web/maps_key.js, which git ignores. Run it before `flutter build web`.
A key used by a website is visible to its visitors: limit it in Google Cloud to your websites
and to the Maps JavaScript API.
"""
import os
import pathlib
import re
import sys

APPS = ('customer_app', 'driver_app', 'admin_app', 'client_portal')


def main() -> None:
    key = os.environ.get('ABRA_MAPS_WEB_KEY', '').strip()
    if not re.fullmatch(r'AIza[0-9A-Za-z_-]{35}', key):
        sys.exit('Set ABRA_MAPS_WEB_KEY to a Google browser key first. Nothing was written.')
    text = (
        '// Written by documentation/_tools/set_maps_key.py. Not in git.\n'
        "document.write('<script src=\"https://maps.googleapis.com/maps/api/js?key="
        + key
        + "\"></scr' + 'ipt>');\n"
    )
    root = pathlib.Path(__file__).resolve().parents[2]
    for app in APPS:
        (root / 'apps' / app / 'web' / 'maps_key.js').write_text(text, encoding='utf-8', newline='\n')
        print(app + ': maps_key.js written')


if __name__ == '__main__':
    main()
