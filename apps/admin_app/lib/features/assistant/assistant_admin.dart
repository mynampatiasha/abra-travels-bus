import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../routing/admin_routes.dart';

/// The assistant for Abra staff (admin app). It runs on the backend with the
/// staff member's own permissions: find a booking by PNR or phone (phone
/// masked), refunds waiting, KYC waiting and today's sales (the same numbers as
/// the dashboard). It can only propose changes; each one waits for Confirm.

/// The questions offered as chips; every one is answered from real data.
const List<String> adminAssistantSuggestions = <String>[
  "Today's sales",
  'Refunds waiting',
  'KYC waiting',
  'Find booking ABR...',
];

/// [AssistantBackend] over the admin app's API client.
JsonAssistantBackend adminAssistantBackend(ApiClient client) => JsonAssistantBackend(
  get: (path) async => (await client.get(path)).data,
  post: (path, body) async => (await client.post(path, body: body)).data,
  put: (path, body) async => (await client.put(path, body: body)).data,
  delete: (path) async => (await client.delete(path)).data,
  // The answer as it is written (server-sent events); the whole answer when there is no stream
  postStream: (path, body) => client.postStream(path, body: body),
  messageOf: (error) =>
      error is AppException && error.failure is ApiFailure ? (error.failure as ApiFailure).message : null,
);

/// The speech engine of the assistant on this app. None yet: the browser's
/// speech recognition and synthesis (Web Speech API) still need a binding and
/// a check in real browsers (see handoff/ai-assistant/REPORT.md); without an
/// engine the voice buttons are hidden. Tests put a fake here.
final adminAssistantVoiceProvider = Provider<AssistantVoice?>((ref) => null);

/// Where an inbox message opens in the admin app: its booking or its trip.
String adminInboxTarget(AssistantInboxItem item) =>
    item.bookingId != null ? AdminRoutes.bookings : item.tripId != null ? AdminRoutes.trips : AdminRoutes.dashboard;

Future<void> openAdminAssistant(BuildContext context, ApiClient client, {AssistantVoice? voice}) {
  final router = GoRouter.maybeOf(context);
  return AbraAssistantPanel.show(
    context,
    backend: adminAssistantBackend(client),
    suggestions: adminAssistantSuggestions,
    greeting:
        'Ask about bookings, refunds, KYC or today\'s sales. I only show what your role may see, and I never change anything without your confirmation.',
    language: Localizations.localeOf(context).languageCode,
    voice: voice,
    onOpenInboxItem: router == null ? null : (item) => router.go(adminInboxTarget(item)),
  );
}
