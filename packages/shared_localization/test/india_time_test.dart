import 'package:flutter_test/flutter_test.dart';
import 'package:shared_localization/shared_localization.dart';

void main() {
  group('India Time Formatters', () {
    test('converts UTC instant 16:00 to IST 21:30', () {
      final utc = DateTime.utc(2026, 11, 24, 16, 0);
      expect(formatIndiaYmdHm(utc), '2026-11-24 21:30');
      expect(formatIndiaDayTime(utc), '24 Nov 2026, 9:30 pm');
      expect(formatIndiaTime12(utc), '9:30 pm');
      expect(formatIndiaTime24(utc), '21:30');
      expect(formatIndiaDate(utc), '24 Nov 2026');
    });

    test('parses ISO string in UTC to IST', () {
      const iso = '2026-11-24T16:00:00.000Z';
      expect(formatIndiaYmdHm(iso), '2026-11-24 21:30');
      expect(formatIndiaDayTime(iso), '24 Nov 2026, 9:30 pm');
      expect(formatIndiaTime12(iso), '9:30 pm');
      expect(formatIndiaTime24(iso), '21:30');
    });

    test('handles date crossing midnight (UTC 19:30 becomes next day 01:00)', () {
      final utc = DateTime.utc(2026, 11, 24, 19, 30);
      expect(formatIndiaYmdHm(utc), '2026-11-25 01:00');
      expect(formatIndiaDate(utc), '25 Nov 2026');
    });

    test('handles null and invalid inputs gracefully', () {
      expect(formatIndiaYmdHm(null), '-');
      expect(formatIndiaDayTime(null), '-');
      expect(formatIndiaDate(null), '-');
      expect(formatIndiaTime12(null), '-');
      expect(formatIndiaTime24(null), '-');
      expect(formatIndiaYmdHm(''), '-');
      expect(formatIndiaYmdHm('invalid-date'), '-');
    });
  });
}
