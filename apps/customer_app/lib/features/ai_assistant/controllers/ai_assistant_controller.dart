import 'dart:math';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_device_voice/shared_device_voice.dart';
import 'package:shared_ui/shared_ui.dart';
import '../../../app/providers.dart';
import '../models/ai_models.dart';

final aiAssistantStatusProvider =
    FutureProvider.autoDispose<bool>((ref) async {
  try {
    final client = ref.watch(appDependenciesProvider).apiClient;
    final res = await client.get('assistant/status');
    if (res.data is Map) {
      return (res.data as Map)['available'] == true;
    }
    return false;
  } catch (_) {
    return false;
  }
});

/// Whether the assistant may propose changes (Settings > Integrations > AI
/// assistant). Null when unknown; [aiAssistantActionChips] are hidden only
/// when this is false, so nobody taps a button that can only answer "I
/// cannot do that here".
final aiAssistantActionsAllowedProvider = FutureProvider.autoDispose<bool?>((ref) async {
  try {
    final client = ref.watch(appDependenciesProvider).apiClient;
    final res = await client.get('assistant/status');
    final allowed = res.data is Map ? (res.data as Map)['actionsAllowed'] : null;
    return allowed is bool ? allowed : null;
  } catch (_) {
    return null;
  }
});

/// Suggestions that ask for a change.
const Set<String> aiAssistantActionChips = <String>{'Cancel my booking'};

/// The speech engine for the assistant: the phone's own recogniser and voice
/// (speech_to_text, flutter_tts; the microphone is asked for on the first tap
/// of the microphone), the browser's on the web; null elsewhere, which hides
/// the voice buttons. Tests put a fake here.
final customerAssistantVoiceProvider = Provider<AssistantVoice?>((ref) => deviceAssistantVoice());

/// The assistant API (`/assistant/*`) over the app's client: answers streamed
/// as they are written (whole-answer fallback), the inbox and the person's
/// "Speak replies" setting.
final customerAssistantBackendProvider = Provider<JsonAssistantBackend>((ref) {
  final client = ref.watch(appDependenciesProvider).apiClient;
  return JsonAssistantBackend(
    get: (path) async => (await client.get(path)).data,
    post: (path, body) async => (await client.post(path, body: body)).data,
    put: (path, body) async => (await client.put(path, body: body)).data,
    delete: (path) async => (await client.delete(path)).data,
    postStream: (path, body) => client.postStream(path, body: body),
    messageOf: (error) =>
        error is AppException && error.failure is ApiFailure ? (error.failure as ApiFailure).message : null,
  );
});

final aiAssistantMessagesProvider =
    NotifierProvider<AiAssistantNotifier, List<AiChatMessage>>(
  AiAssistantNotifier.new,
);

/// A random id for one chat: the backend remembers the last questions and
/// answers of this chat for 30 minutes (in memory only), so the app sends only
/// the new question.
String newAssistantSessionId() {
  const letters = 'abcdefghijklmnopqrstuvwxyz0123456789';
  final random = Random.secure();
  return List<String>.generate(24, (_) => letters[random.nextInt(letters.length)]).join();
}

class AiAssistantNotifier extends Notifier<List<AiChatMessage>> {
  String _sessionId = newAssistantSessionId();
  int _nextId = 1;

  void _putAnswer(int id, AiChatMessage message) {
    final index = state.indexWhere((m) => m.id == id && m.sender == 'ai');
    state = index < 0
        ? <AiChatMessage>[...state, message]
        : <AiChatMessage>[...state.sublist(0, index), message, ...state.sublist(index + 1)];
  }

  /// The id of the current chat (a new one after [clearHistory]).
  String get sessionId => _sessionId;

  @override
  List<AiChatMessage> build() {
    return <AiChatMessage>[
      AiChatMessage(
        sender: 'ai',
        text:
            'Hi! Ask me to find a bus, track your bus, check a refund, or cancel seats. I only see your own bookings, and I ask before changing anything. If you ever feel unsafe, hold the SOS button and call 112.',
        timestamp: DateTime.now(),
        chips: const <String>[
          'Where is my bus?',
          'What is my boarding point?',
          'Refund status',
          'My bookings',
          'Cancel my booking',
          'Women safety help',
        ],
      ),
    ];
  }

  /// Asks the assistant. [language] is the app's language; when null the
  /// backend uses the app's Accept-Language header, then the profile language.
  Future<void> sendMessage(String query, {String? language}) async {
    final trimmed = query.trim();
    if (trimmed.isEmpty) return;

    final userMessage = AiChatMessage(
      sender: 'user',
      text: trimmed,
      timestamp: DateTime.now(),
      id: _nextId++,
    );

    state = [...state, userMessage];
    final answerId = _nextId++;

    try {
      // Only the new question: the backend remembers this chat by its session id. The answer
      // is shown while it is written; without a stream the whole answer comes the usual way
      final reply = await ref.read(customerAssistantBackendProvider).askStreaming(
            question: trimmed.length > 2000 ? trimmed.substring(0, 2000) : trimmed,
            sessionId: _sessionId,
            language: language,
            onText: (soFar) => _putAnswer(
              answerId,
              AiChatMessage(sender: 'ai', text: soFar, timestamp: DateTime.now(), id: answerId, streaming: true),
            ),
          );
      _putAnswer(
        answerId,
        AiChatMessage(
          sender: 'ai',
          text: reply.text.isEmpty ? 'No response received.' : reply.text,
          timestamp: DateTime.now(),
          turnId: reply.turnId,
          id: answerId,
          proposals: reply.proposals
              .map((p) => AiActionProposal(id: p.id, description: p.description))
              .toList(),
        ),
      );
    } on AssistantFailure catch (failure) {
      _putAnswer(
        answerId,
        AiChatMessage(sender: 'ai', text: failure.message, timestamp: DateTime.now(), isDanger: true, id: answerId),
      );
    } catch (_) {
      _putAnswer(
        answerId,
        AiChatMessage(
          sender: 'ai',
          text: 'Unable to reach the assistant. Please try again.',
          timestamp: DateTime.now(),
          isDanger: true,
          id: answerId,
        ),
      );
    }
  }

  Future<void> confirmAction(String actionId) async {
    final client = ref.read(appDependenciesProvider).apiClient;
    try {
      final res = await client.post('assistant/actions/$actionId/confirm');
      final message = res.data is Map
          ? (res.data as Map)['message'] as String? ?? 'Confirmed'
          : 'Confirmed';

      _updateProposal(actionId, 'DONE', message);
    } on AppException catch (e) {
      final msg = e.failure is ApiFailure
          ? (e.failure as ApiFailure).message
          : 'Action confirmation failed.';
      _updateProposal(actionId, 'FAILED', msg);
    } catch (_) {
      _updateProposal(actionId, 'FAILED', 'Action confirmation failed.');
    }
  }

  Future<void> declineAction(String actionId) async {
    final client = ref.read(appDependenciesProvider).apiClient;
    try {
      await client.post('assistant/actions/$actionId/decline');
      _updateProposal(actionId, 'DECLINED', 'Declined');
    } catch (_) {
      _updateProposal(actionId, 'DECLINED', 'Declined');
    }
  }

  void _updateProposal(String actionId, String status, String message) {
    state = state.map((m) {
      if (m.proposals.any((p) => p.id == actionId)) {
        return m.copyWith(
          proposals: m.proposals
              .map((p) => p.id == actionId
                  ? p.copyWith(status: status, resultMessage: message)
                  : p)
              .toList(),
        );
      }
      return m;
    }).toList();
  }

  Future<void> sendFeedback(String turnId, String value) async {
    final client = ref.read(appDependenciesProvider).apiClient;
    try {
      await client.post(
        'assistant/messages/$turnId/feedback',
        body: <String, Object?>{'value': value},
      );
      state = state.map((m) {
        if (m.turnId == turnId) {
          return m.copyWith(feedback: value);
        }
        return m;
      }).toList();
    } catch (_) {}
  }

  /// Starts a new chat: the backend forgets the old one.
  void clearHistory() {
    final old = _sessionId;
    _sessionId = newAssistantSessionId();
    state = build();
    ref.read(appDependenciesProvider).apiClient.delete('assistant/sessions/$old').ignore();
  }
}
