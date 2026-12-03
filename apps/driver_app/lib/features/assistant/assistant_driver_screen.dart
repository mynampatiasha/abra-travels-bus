import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../app/providers.dart';
import '../../core/l10n/driver_strings.dart';
import '../../routing/driver_routes.dart';
import 'driver_speech.dart';

/// The driver's assistant. It runs on the backend for the trips this driver is
/// assigned to: today's trips, the next stop with its time, who boards there,
/// who has not checked in, and reporting a delay. A delay is only proposed: it
/// is reported (and passengers are told) when the driver presses Confirm. In
/// danger it always points to the SOS button and 112. With a speech engine
/// ([driverSpeechProvider]) the driver can ask by voice and hear the answer.
JsonAssistantBackend driverAssistantBackend(ApiClient client) => JsonAssistantBackend(
  get: (path) async => (await client.get(path)).data,
  post: (path, body) async => (await client.post(path, body: body)).data,
  put: (path, body) async => (await client.put(path, body: body)).data,
  delete: (path) async => (await client.delete(path)).data,
  // The answer as it is written (server-sent events); the whole answer when there is no stream
  postStream: (path, body) => client.postStream(path, body: body),
  messageOf: (error) =>
      error is AppException && error.failure is ApiFailure ? (error.failure as ApiFailure).message : null,
);

class AssistantDriverSheet extends ConsumerWidget {
  const AssistantDriverSheet({super.key, this.backend});

  /// Replaced by tests; the driver app's API client otherwise.
  final AssistantBackend? backend;

  static Future<void> show(BuildContext context) {
    return showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => const AssistantDriverSheet(),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final lang = ref.watch(driverLanguageProvider);
    final speech = ref.watch(driverSpeechProvider);
    // The driver's texts in the chosen language (ARB files and admin-edited
    // texts), read here so the sheet works wherever it is shown
    final texts = ref.watch(driverTextsProvider(lang)).value;
    if (texts == null) {
      return const SizedBox(height: 200, child: Center(child: CircularProgressIndicator()));
    }
    return Container(
      height: MediaQuery.of(context).size.height * 0.8,
      clipBehavior: Clip.antiAlias,
      decoration: const BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: AbraAssistantPanel(
        backend: backend ?? driverAssistantBackend(ref.read(driverApiClientProvider)),
        language: lang,
        greeting: texts.text(DriverStrings.aiGreeting),
        suggestions: <String>[
          texts.text(DriverStrings.aiNextStop),
          texts.text(DriverStrings.aiWhoMissing),
          texts.text(DriverStrings.aiHowManyBoard),
          texts.text(DriverStrings.aiTripSummary),
        ],
        // Hidden while the assistant may not propose changes (Settings)
        actionSuggestions: <String>[texts.text(DriverStrings.aiReportDelay)],
        text: const AssistantPanelText(title: 'Driver assistant'),
        onClose: () => Navigator.of(context).pop(),
        // Voice: ask by speaking (sent at once, no typing on the road) and hear
        // the answer; a change still needs the on-screen Confirm
        voice: speech,
        // On by default when the phone can speak; the driver's own choice (saved on the
        // server) replaces it when the panel opens
        speakReplies: speech.canSpeak,
        sendVoiceAtOnce: true,
        // An inbox message about a trip opens the trip screen
        onOpenInboxItem: (item) {
          final router = GoRouter.maybeOf(context);
          Navigator.of(context).pop();
          router?.go(item.tripId != null ? DriverRoutes.trip : DriverRoutes.home);
        },
      ),
    );
  }
}
