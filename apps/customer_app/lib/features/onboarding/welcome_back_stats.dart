import 'package:flutter/material.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../l10n/customer_strings.dart';

/// The customer's own numbers for the "welcome back" screen, from the list
/// My trips already reads (`GET /customer/bookings`, one item per tab, so
/// only the total is fetched). A number that cannot be read is left out.
Future<List<AbraWelcomeStat>> customerWelcomeStats(
  ApiClient client,
  AbraLocalizations l10n,
) async {
  Future<int?> total(String tab) async {
    try {
      final response = await client.get(
        'customer/bookings',
        query: <String, Object?>{'tab': tab, 'pageSize': 1},
      );
      final fromMeta = response.page?.total;
      if (fromMeta != null) return fromMeta;
      final data = response.data;
      final fromBody = data is Map ? data['total'] : null;
      return fromBody is num ? fromBody.toInt() : null;
    } on Object {
      return null;
    }
  }

  final results = await Future.wait(<Future<int?>>[
    total('upcoming'),
    total('completed'),
  ]);
  final upcoming = results[0];
  final completed = results[1];
  return <AbraWelcomeStat>[
    if (upcoming != null)
      AbraWelcomeStat(
        label: l10n.text(CustomerStrings.welcomeStatUpcoming),
        value: upcoming,
        icon: Icons.confirmation_number_rounded,
      ),
    if (completed != null)
      AbraWelcomeStat(
        label: l10n.text(CustomerStrings.welcomeStatCompleted),
        value: completed,
        icon: Icons.check_circle_rounded,
      ),
  ];
}
