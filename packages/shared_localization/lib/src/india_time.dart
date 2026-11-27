/// Helpers and formatters for India Standard Time (Asia/Kolkata, UTC+05:30).
/// India does not observe Daylight Saving Time, so the offset is always fixed.
library;

const String indiaTimezone = 'Asia/Kolkata';
const Duration indiaUtcOffset = Duration(hours: 5, minutes: 30);

const List<String> _monthsShort = <String>[
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/// Converts [instant] to a wall-clock [DateTime] in India Standard Time.
DateTime toIndiaTime(DateTime instant) {
  final shifted = instant.toUtc().add(indiaUtcOffset);
  return DateTime(
    shifted.year,
    shifted.month,
    shifted.day,
    shifted.hour,
    shifted.minute,
    shifted.second,
    shifted.millisecond,
  );
}

/// Parses [value] (either an ISO 8601 string or [DateTime]) into an India wall-clock [DateTime].
DateTime? parseIndiaTime(dynamic value) {
  if (value == null) return null;
  if (value is DateTime) {
    return toIndiaTime(value);
  }
  if (value is String) {
    final trimmed = value.trim();
    if (trimmed.isEmpty) return null;
    // Check if it's already a date-only "YYYY-MM-DD"
    if (RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(trimmed)) {
      final parts = trimmed.split('-').map(int.parse).toList();
      return DateTime(parts[0], parts[1], parts[2]);
    }
    final parsed = DateTime.tryParse(trimmed);
    if (parsed == null) return null;
    return toIndiaTime(parsed);
  }
  return null;
}

/// Formats into "YYYY-MM-DD HH:mm", e.g. "2026-11-24 21:30".
String formatIndiaYmdHm(dynamic value) {
  final dt = parseIndiaTime(value);
  if (dt == null) return '-';
  final y = dt.year.toString().padLeft(4, '0');
  final m = dt.month.toString().padLeft(2, '0');
  final d = dt.day.toString().padLeft(2, '0');
  final h = dt.hour.toString().padLeft(2, '0');
  final min = dt.minute.toString().padLeft(2, '0');
  return '$y-$m-$d $h:$min';
}

/// Formats into "24 Nov 2026, 9:30 pm" or a dash if null/invalid.
String formatIndiaDayTime(dynamic value) {
  final dt = parseIndiaTime(value);
  if (dt == null) return '-';
  final hour12 = dt.hour % 12 == 0 ? 12 : dt.hour % 12;
  final minute = dt.minute.toString().padLeft(2, '0');
  final suffix = dt.hour < 12 ? 'am' : 'pm';
  return '${dt.day} ${_monthsShort[dt.month - 1]} ${dt.year}, $hour12:$minute $suffix';
}

/// Formats into "24 Nov 2026" or a dash if null/invalid.
String formatIndiaDate(dynamic value) {
  final dt = parseIndiaTime(value);
  if (dt == null) return '-';
  return '${dt.day} ${_monthsShort[dt.month - 1]} ${dt.year}';
}

/// Formats into 12-hour time "9:30 pm" or a dash if null/invalid.
String formatIndiaTime12(dynamic value) {
  final dt = parseIndiaTime(value);
  if (dt == null) return '-';
  final hour12 = dt.hour % 12 == 0 ? 12 : dt.hour % 12;
  final minute = dt.minute.toString().padLeft(2, '0');
  final suffix = dt.hour < 12 ? 'am' : 'pm';
  return '$hour12:$minute $suffix';
}

/// Formats into 24-hour time "21:30" or a dash if null/invalid.
String formatIndiaTime24(dynamic value) {
  final dt = parseIndiaTime(value);
  if (dt == null) return '-';
  final h = dt.hour.toString().padLeft(2, '0');
  final m = dt.minute.toString().padLeft(2, '0');
  return '$h:$m';
}
