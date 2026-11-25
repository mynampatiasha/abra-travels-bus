import 'package:flutter/material.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../l10n/admin_strings.dart';

/// The admin's numbers for the "welcome back" screen, from the dashboard
/// the app already reads (`GET /admin/dashboard?range=today`): bookings
/// today, KYC waiting for review and open SOS alerts. Only for staff who may
/// open the dashboard ([canReadDashboard]); a number the server does not
/// send, or a dashboard that cannot be read, is left out.
Future<List<AbraWelcomeStat>> adminWelcomeStats(
  ApiClient client,
  AbraLocalizations l10n, {
  required bool canReadDashboard,
}) async {
  if (!canReadDashboard) return const <AbraWelcomeStat>[];
  final JsonMap dashboard;
  try {
    final data = (await client.get(
      'admin/dashboard',
      query: <String, Object?>{'range': 'today'},
    )).data;
    if (data is! Map) return const <AbraWelcomeStat>[];
    dashboard = asJsonMap(data);
  } on Object {
    return const <AbraWelcomeStat>[];
  }

  num? find(String list, String key, String field) {
    final items = dashboard[list] is List
        ? dashboard[list]! as List
        : const <Object?>[];
    for (final item in items) {
      if (item is Map && item['key'] == key && item[field] is num) {
        return item[field]! as num;
      }
    }
    return null;
  }

  final bookings = find('cards', 'bookings', 'value');
  final kyc = find('attention', 'kyc', 'count');
  final sos = find('attention', 'sos', 'count');
  return <AbraWelcomeStat>[
    if (bookings != null)
      AbraWelcomeStat(
        label: l10n.text(AdminStrings.welcomeStatBookingsToday),
        value: bookings,
        icon: Icons.confirmation_number_rounded,
      ),
    if (kyc != null)
      AbraWelcomeStat(
        label: l10n.text(AdminStrings.welcomeStatKyc),
        value: kyc,
        icon: Icons.fact_check_rounded,
      ),
    if (sos != null)
      AbraWelcomeStat(
        label: l10n.text(AdminStrings.welcomeStatSos),
        value: sos,
        icon: Icons.sos_rounded,
      ),
  ];
}
