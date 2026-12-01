import 'package:customer_app/features/booking/repositories/ticket_repository.dart';
import 'package:customer_app/features/tracking/women_safety_screen.dart';
import 'package:customer_app/l10n/customer_strings.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  Map<String, Object?> ticket(Map<String, Object?> extra) => <String, Object?>{
    'bookingId': 'b1',
    'tripId': 't1',
    'pnr': 'ABRTEST',
    'departureAt': '2026-11-30T10:59:00.000Z',
    'arrivalAt': '2026-11-30T18:59:00.000Z',
    ...extra,
  };

  test('the real arrival time is read once the driver has ended the trip', () {
    expect(ticketFromJson(ticket(<String, Object?>{})).arrivedAt, isNull);
    expect(
      ticketFromJson(ticket(<String, Object?>{'arrivedAt': '2026-11-30T14:21:00.000Z'})).arrivedAt,
      DateTime.utc(2026, 11, 30, 14, 21),
    );
  });

  test("the Abra safety desk dials the owner's number", () {
    final desk = helplines.singleWhere((h) => h.$1 == CustomerStrings.helplineAbra);
    expect(desk.$2, '+919686774946');
    expect(desk.$3, '96867 74946');
    expect(helplines.map((h) => h.$2).join(' '), isNot(contains('18001234567')));
  });
}
