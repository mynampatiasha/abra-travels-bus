#!/usr/bin/env python3
"""Removes the duplicate page title and subtitle from admin pages.

The admin shell's top bar already shows each page's title, so these pages
print it a second time. This script deletes only that title and subtitle and
keeps buttons, tabs, filters and breadcrumbs.

Usage (from anywhere):
    python remove_duplicate_headings.py path/to/lib/features
    python remove_duplicate_headings.py path/to/lib/features --dry-run

Every changed file is first saved next to itself as <name>.bak.
A page that is missing, or already changed, is reported and left alone.
"""
import re
import shutil
import sys
from pathlib import Path


def loose(text: str) -> "re.Pattern[str]":
    """A pattern for `text` that ignores indentation and line breaks."""
    tokens = text.split()
    return re.compile(r"\s*".join(re.escape(t) for t in tokens))


EDITS = {
    # ---- 1. Feature flags -------------------------------------------------
    "settings/admin_feature_flags_page.dart": [
        (
            """
            // Page Header
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  'Feature flags and maintenance',
                  style: TextStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.bold,
                    color: isDark ? const Color(0xFFE6EEF5) : AbraColors.navy,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  'Switch features on and off, or put an app into maintenance.',
                  style: TextStyle(
                    fontSize: 13,
                    color: isDark ? const Color(0xFF9FB6C9) : Colors.grey.shade600,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 20),
""",
            "\n",
        ),
    ],
    # ---- 2. Staff and roles -----------------------------------------------
    "staff/staff_admin_manage_screen.dart": [
        (
            """
            // Page Header
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Staff and roles',
                  style: TextStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.bold,
                    color: AbraColors.navy,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  'Who can do what in the admin portal.',
                  style: TextStyle(
                    fontSize: 13,
                    color: Colors.grey.shade600,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 20),
""",
            "\n",
        ),
    ],
    # ---- 3. Safety settings -----------------------------------------------
    "safety/admin_safety_settings_page.dart": [
        (
            """
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Safety settings',
                        style: TextStyle(
                          fontSize: 24,
                          fontWeight: FontWeight.bold,
                          color: isDark ? Colors.white : const Color(0xFF0F172A),
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'How SOS alerts are handled. Legal review is still needed for these contacts.',
                        style: TextStyle(
                          fontSize: 14,
                          color: isDark ? const Color(0xFF8BA2B9) : const Color(0xFF64748B),
                        ),
                      ),
                    ],
                  ),
                ),
""",
            """
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
""",
        ),
    ],
    # ---- 4. Incidents ------------------------------------------------------
    "safety/admin_incidents_page.dart": [
        (
            """
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Incidents and trip sharing',
                        style: TextStyle(
                          fontSize: 24,
                          fontWeight: FontWeight.bold,
                          color: isDark ? Colors.white : const Color(0xFF0F172A),
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Safety complaints and who customers share their trips with.',
                        style: TextStyle(
                          fontSize: 14,
                          color: isDark ? const Color(0xFF8BA2B9) : const Color(0xFF64748B),
                        ),
                      ),
                    ],
                  ),
                ),
""",
            """
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
""",
        ),
    ],
    # ---- 5. Announcements --------------------------------------------------
    "marketing/admin_announcements_page.dart": [
        (
            """
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Announcements',
                      style: TextStyle(
                        fontSize: 24,
                        fontWeight: FontWeight.bold,
                        color: isDark ? Colors.white : const Color(0xFF0F172A),
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Send a message to customers by push and WhatsApp.',
                      style: TextStyle(
                        fontSize: 14,
                        color: isDark
                            ? const Color(0xFF8BA2B9)
                            : const Color(0xFF64748B),
                      ),
                    ),
                  ],
                ),
""",
            """
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
""",
        ),
    ],
    # ---- 6. Offers and coupons --------------------------------------------
    "marketing/admin_offers_page.dart": [
        (
            """
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Offers and coupons',
                      style: TextStyle(
                        fontSize: 24,
                        fontWeight: FontWeight.bold,
                        color: isDark ? Colors.white : const Color(0xFF0F172A),
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Discount codes. They are checked on the server when a booking is made.',
                      style: TextStyle(
                        fontSize: 14,
                        color: isDark ? const Color(0xFF8BA2B9) : const Color(0xFF64748B),
                      ),
                    ),
                  ],
                )),
""",
            """
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
""",
        ),
    ],
    # ---- 7. Support tickets -----------------------------------------------
    "support/admin_tickets_page.dart": [
        (
            """
          Text('Support tickets', style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: AbraSpacing.xs),
          Text(
            'Questions and problems customers raised. Staff have a day to answer each one.',
            style: Theme.of(context).textTheme.bodySmall?.copyWith(color: AbraColors.textSecondary),
          ),
          const SizedBox(height: AbraSpacing.md),
""",
            "\n",
        ),
    ],
    # ---- 8. SOS alerts -----------------------------------------------------
    "safety/admin_sos_page.dart": [
        (
            """
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'SOS board',
                        style: TextStyle(
                          fontSize: 24,
                          fontWeight: FontWeight.bold,
                          color: isDark ? Colors.white : const Color(0xFF0F172A),
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Alerts customers sent from the app. Act on the newest first.',
                        style: TextStyle(
                          fontSize: 14,
                          color: isDark ? const Color(0xFF8BA2B9) : const Color(0xFF64748B),
                        ),
                      ),
                    ],
                  ),
                ),
""",
            """
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
""",
        ),
    ],
}


def patch(root: Path, dry_run: bool) -> int:
    problems = 0
    for rel, edits in EDITS.items():
        path = root / rel
        if not path.exists():
            print(f"MISSING  {rel}")
            problems += 1
            continue
        with open(path, encoding="utf-8", newline="") as fh:
            text = fh.read()
        crlf = "\r\n" in text
        new_text = text
        done = 0
        for old, new in edits:
            pattern = loose(old)
            matches = list(pattern.finditer(new_text))
            if not matches:
                print(f"NOT FOUND  {rel}  (already changed, or the text differs)")
                problems += 1
                continue
            if len(matches) > 1:
                print(f"AMBIGUOUS  {rel}  ({len(matches)} places match; left alone)")
                problems += 1
                continue
            replacement = new.replace("\n", "\r\n") if crlf else new
            m = matches[0]
            new_text = new_text[: m.start()] + replacement + new_text[m.end():]
            done += 1
        if done and new_text != text:
            if dry_run:
                print(f"WOULD CHANGE  {rel}")
            else:
                shutil.copyfile(path, str(path) + ".bak")
                with open(path, "w", encoding="utf-8", newline="") as fh:
                    fh.write(new_text)
                print(f"CHANGED  {rel}  (backup: {path.name}.bak)")
    return problems


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        print(__doc__)
        sys.exit(2)
    sys.exit(1 if patch(Path(args[0]), "--dry-run" in sys.argv) else 0)
