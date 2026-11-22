import 'dart:math';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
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

/// The phone's speech engine for the assistant. None yet: on-device speech
/// (speech_to_text and flutter_tts) needs the plugins and the microphone
/// permission (an owner step, see handoff/ai-assistant/REPORT.md). Without an
/// engine the voice buttons are hidden. Tests put a fake here.
final customerAssistantVoiceProvider = Provider<AssistantVoice?>((ref) => null);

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
    );

    state = [...state, userMessage];

    final client = ref.read(appDependenciesProvider).apiClient;

    try {
      // Only the new question: the backend remembers this chat by its session id
      final res = await client.post(
        'assistant/chat',
        body: <String, Object?>{
          'messages': <Map<String, String>>[
            <String, String>{'role': 'user', 'content': trimmed.length > 2000 ? trimmed.substring(0, 2000) : trimmed},
          ],
          'sessionId': _sessionId,
          'language': ?language,
        },
      );

      final data = res.data is Map ? Map<String, Object?>.from(res.data as Map) : <String, Object?>{};
      final replyText = data['reply'] as String? ?? 'No response received.';
      final turnId = data['turnId'] as String?;
      final rawProposals = data['proposals'] is List ? data['proposals'] as List : const <Object?>[];

      final proposals = rawProposals
          .whereType<Map<Object?, Object?>>()
          .map((p) => AiActionProposal(
                id: p['id'] as String? ?? '',
                description: p['description'] as String? ?? '',
              ))
          .toList();

      final aiMessage = AiChatMessage(
        sender: 'ai',
        text: replyText,
        timestamp: DateTime.now(),
        turnId: turnId,
        proposals: proposals,
      );

      state = [...state, aiMessage];
    } on AppException catch (e) {
      final msg = e.failure is ApiFailure
          ? (e.failure as ApiFailure).message
          : 'Unable to reach the assistant. Please try again.';
      state = [
        ...state,
        AiChatMessage(
          sender: 'ai',
          text: msg,
          timestamp: DateTime.now(),
          isDanger: true,
        ),
      ];
    } catch (e) {
      state = [
        ...state,
        AiChatMessage(
          sender: 'ai',
          text: 'Unable to reach the assistant. Please try again.',
          timestamp: DateTime.now(),
          isDanger: true,
        ),
      ];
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
