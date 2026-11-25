import 'package:flutter/material.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../core/l10n/driver_strings.dart';

/// The driver's own numbers for the "welcome back" screen, counted from the
/// trip list the home screen already reads (`GET /driver/trips`): trips
/// that leave today, the passengers booked on them, and trips after today.
/// When the list cannot be read there are no numbers; a trip without a
/// departure time or seat count is not guessed at.
Future<List<AbraWelcomeStat>> driverWelcomeStats(
  ApiClient client,
  AbraLocalizations l10n, {
  DateTime Function() clock = DateTime.now,
}) async {
  final List<Object?> trips;
  try {
    final data = (await client.get('/driver/trips')).data;
    if (data is! List) return const <AbraWelcomeStat>[];
    trips = data;
  } on Object {
    return const <AbraWelcomeStat>[];
  }

  final now = toIndiaTime(clock());
  final startOfToday = DateTime(now.year, now.month, now.day);
  final startOfTomorrow = DateTime(now.year, now.month, now.day + 1);
  var today = 0;
  var upcoming = 0;
  int? passengers;
  for (final trip in trips) {
    if (trip is! Map) continue;
    final departure = parseIndiaTime(
      trip['departureAt'] ?? trip['scheduledDeparture'] ?? trip['departureTime'],
    );
    if (departure == null) continue;
    if (!departure.isBefore(startOfToday) &&
        departure.isBefore(startOfTomorrow)) {
      today++;
      final booked = trip['bookedSeats'] ?? trip['bookedSeatsCount'];
      if (booked is num) passengers = (passengers ?? 0) + booked.toInt();
    } else if (!departure.isBefore(startOfTomorrow)) {
      upcoming++;
    }
  }
  return <AbraWelcomeStat>[
    AbraWelcomeStat(
      label: l10n.text(DriverStrings.welcomeStatTripsToday),
      value: today,
      icon: Icons.today_rounded,
    ),
    if (passengers != null)
      AbraWelcomeStat(
        label: l10n.text(DriverStrings.welcomeStatPassengersToday),
        value: passengers,
        icon: Icons.groups_rounded,
      ),
    AbraWelcomeStat(
      label: l10n.text(DriverStrings.welcomeStatUpcoming),
      value: upcoming,
      icon: Icons.event_rounded,
    ),
  ];
}
