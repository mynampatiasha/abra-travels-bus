import 'package:flutter/material.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

/// The assistant for operator staff (client portal). It runs on the backend
/// for the signed-in operator only: bookings today, occupancy by trip, trips in
/// the next 48 hours without a driver, the active drivers, and the daily
/// summary (the same numbers as the dashboard). Assigning a driver is only
/// proposed; it happens when the person presses Confirm.

const List<String> clientAssistantSuggestions = <String>[
  'Daily summary',
  'Bookings today',
  'Occupancy today',
  'Trips without a driver',
  'My drivers',
];

AssistantBackend clientAssistantBackend(ApiClient client) => JsonAssistantBackend(
  get: (path) async => (await client.get(path)).data,
  post: (path, body) async => (await client.post(path, body: body)).data,
  delete: (path) async => (await client.delete(path)).data,
  messageOf: (error) =>
      error is AppException && error.failure is ApiFailure ? (error.failure as ApiFailure).message : null,
);

Future<void> openClientAssistant(BuildContext context, ApiClient client) {
  return AbraAssistantPanel.show(
    context,
    backend: clientAssistantBackend(client),
    suggestions: clientAssistantSuggestions,
    greeting:
        'Ask about your bookings, trips, drivers and today\'s numbers. To assign a driver, say for example "assign Ravi Kumar to TRP-1042"; nothing changes until you confirm.',
    language: Localizations.localeOf(context).languageCode,
  );
}
