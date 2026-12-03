import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../routing/app_routes.dart';
import 'controllers/ai_assistant_controller.dart';

class AiAssistantSheet extends ConsumerStatefulWidget {
  const AiAssistantSheet({super.key});

  static Future<void> show(BuildContext context) {
    return showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (context) => const AiAssistantSheet(),
    );
  }

  @override
  ConsumerState<AiAssistantSheet> createState() => _AiAssistantSheetState();
}

class _AiAssistantSheetState extends ConsumerState<AiAssistantSheet> {
  // Voice (when the phone has a speech engine): speak the question, hear the answer
  bool _speakReplies = false;
  bool _listening = false;
  String? _voiceNote;

  AssistantVoice? get _voice => ref.read(customerAssistantVoiceProvider);
  String get _locale => speechLocaleOf(Localizations.maybeLocaleOf(context)?.languageCode);

  Future<void> _listen() async {
    final voice = _voice;
    if (voice == null || !voice.canListen || _listening) return;
    setState(() {
      _listening = true;
      _voiceNote = null;
    });
    final hearing = await voice.listen(_locale);
    if (!mounted) return;
    setState(() {
      _listening = false;
      final heard = hearing.text?.trim() ?? '';
      if (heard.isEmpty) {
        _voiceNote = hearing.problem ?? 'Nothing was heard. Tap the microphone and speak again.';
      } else {
        // Shown in the box first: the customer checks it, edits it, then sends
        _inputController.text = heard;
        _voiceNote = 'Heard: $heard';
      }
    });
  }

  Future<void> _say(String text) async {
    final voice = _voice;
    if (voice == null || !voice.canSpeak) return;
    try {
      await voice.speak(text, _locale);
    } on AssistantVoiceProblem catch (problem) {
      // No voice for this language on this phone: the answer stays on the screen
      if (mounted) setState(() => _voiceNote = problem.message);
    } catch (_) {
      if (mounted) setState(() => _voiceNote = 'Voice is not working on this phone. Please read the answer.');
    }
  }

  /// Answers already read aloud (each once, when complete).
  final Set<int> _spoken = <int>{};
  bool _speakChosenHere = false;

  // ----- inbox -----
  AssistantInbox _inbox = AssistantInbox.empty;
  bool _showInbox = false;
  bool _inboxLoading = false;

  @override
  void initState() {
    super.initState();
    // What is on screen already is not read out when "Speak replies" is switched on later
    _spoken.addAll(ref.read(aiAssistantMessagesProvider).map((m) => m.id));
    _loadSettings();
    _loadInbox();
  }

  Future<void> _loadSettings() async {
    if (!(ref.read(customerAssistantVoiceProvider)?.canSpeak ?? false)) return;
    final saved = await ref.read(customerAssistantBackendProvider).speakReplies();
    if (mounted && saved != null && !_speakChosenHere) setState(() => _speakReplies = saved);
  }

  void _setSpeakReplies(bool on) {
    _speakChosenHere = true;
    setState(() => _speakReplies = on);
    if (!on) _voice?.stop();
    // Remembered for this person on every phone they sign in on
    ref.read(customerAssistantBackendProvider).saveSpeakReplies(on);
  }

  Future<void> _loadInbox() async {
    setState(() => _inboxLoading = true);
    try {
      final inbox = await ref.read(customerAssistantBackendProvider).inbox();
      if (mounted) setState(() => _inbox = inbox);
    } catch (_) {
      // The inbox is extra help: the chat works without it
    } finally {
      if (mounted) setState(() => _inboxLoading = false);
    }
  }

  void _toggleInbox() {
    setState(() => _showInbox = !_showInbox);
    if (_showInbox) _loadInbox();
  }

  /// Marks the message read and opens what it is about: the booking, or My trips.
  Future<void> _openInboxItem(AssistantInboxItem item) async {
    final router = GoRouter.of(context);
    final navigator = Navigator.of(context);
    if (!item.read) {
      setState(() => _inbox = _inbox.markRead(item.id));
      try {
        await ref.read(customerAssistantBackendProvider).markInboxRead(item.id);
      } catch (_) {
        // Shown as read here; marked on the server the next time
      }
    }
    if (!mounted) return;
    navigator.pop();
    final bookingId = item.bookingId;
    router.go(bookingId != null ? AppRoutes.myTrip(bookingId) : AppRoutes.myTrips);
  }
  final _inputController = TextEditingController();
  final _scrollController = ScrollController();

  @override
  void dispose() {
    _inputController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  void _send(String text) {
    final query = text.trim();
    if (query.isEmpty) return;
    _inputController.clear();
    ref.read(aiAssistantMessagesProvider.notifier).sendMessage(query);
    Future.delayed(const Duration(milliseconds: 200), () {
      if (_scrollController.hasClients) {
        _scrollController.animateTo(
          _scrollController.position.maxScrollExtent,
          duration: const Duration(milliseconds: 300),
          curve: Curves.easeOut,
        );
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final messages = ref.watch(aiAssistantMessagesProvider);
    final voice = ref.watch(customerAssistantVoiceProvider);
    final canListen = voice?.canListen ?? false;
    final canSpeak = voice?.canSpeak ?? false;
    // Read each answer aloud once, when it is complete, if "Speak replies" is on (a change
    // still needs Confirm on the screen)
    ref.listen(aiAssistantMessagesProvider, (before, after) {
      final fresh = after.where((m) => m.sender != 'user' && !m.streaming && !_spoken.contains(m.id)).toList();
      _spoken.addAll(fresh.map((m) => m.id));
      if (!_speakReplies) return;
      for (final m in fresh) {
        _say(<String>[
          assistantPlainReply(m.text),
          for (final p in m.proposals) '${p.description}. Nothing changes until you confirm.',
        ].join(' '));
      }
    });
    final emergency = messages.any((m) => m.sender == 'user' && looksLikeEmergency(m.text)) ||
        looksLikeEmergency(_inputController.text);
    final statusAsync = ref.watch(aiAssistantStatusProvider);
    final actionsOff = ref.watch(aiAssistantActionsAllowedProvider).value == false;
    final isAvailable = statusAsync.value ?? true;
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;

    return Container(
      height: MediaQuery.of(context).size.height * 0.85,
      decoration: const BoxDecoration(
        color: AbraColors.lightGray,
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      child: Column(
        children: [
          // Header
          Container(
            padding: const EdgeInsets.symmetric(
              horizontal: AbraSpacing.md,
              vertical: AbraSpacing.sm,
            ),
            decoration: const BoxDecoration(
              color: AbraColors.white,
              borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
              border: Border(bottom: BorderSide(color: AbraColors.border)),
            ),
            child: Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(6),
                  decoration: const BoxDecoration(
                    color: AbraColors.lightBlue,
                    borderRadius: AbraRadius.small,
                  ),
                  child: const Icon(Icons.auto_awesome, color: AbraColors.blue, size: 20),
                ),
                const SizedBox(width: AbraSpacing.sm),
                const Expanded(
                  child: Text(
                    'Abra AI Assistant',
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontWeight: FontWeight.bold,
                      fontSize: 16,
                      color: AbraColors.deepBlue,
                    ),
                  ),
                ),
                if (canSpeak) ...[
                  const Icon(Icons.volume_up_outlined, size: 18, color: AbraColors.textSecondary),
                  Switch(
                    key: const Key('assistant-speak-replies'),
                    value: _speakReplies,
                    onChanged: _setSpeakReplies,
                  ),
                ],
                AssistantInboxButton(
                  unread: _inbox.unread,
                  selected: _showInbox,
                  onPressed: _toggleInbox,
                ),
                IconButton(
                  icon: const Icon(Icons.refresh),
                  tooltip: 'New chat',
                  onPressed: () => ref.read(aiAssistantMessagesProvider.notifier).clearHistory(),
                ),
                IconButton(
                  icon: const Icon(Icons.close),
                  onPressed: () => Navigator.of(context).pop(),
                ),
              ],
            ),
          ),

          if (emergency)
            Container(
              key: const Key('assistant-emergency'),
              width: double.infinity,
              color: AbraColors.danger,
              padding: const EdgeInsets.all(AbraSpacing.md),
              child: const Text(
                'If you are in danger, hold the SOS button in the app now and call 112. The assistant cannot call for help.',
                style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700),
              ),
            ),
          if (_voiceNote != null)
            Container(
              key: const Key('assistant-voice-note'),
              width: double.infinity,
              color: AbraColors.lightBlue,
              padding: const EdgeInsets.symmetric(horizontal: AbraSpacing.md, vertical: 8),
              child: Text(_voiceNote!, style: const TextStyle(fontSize: 12)),
            ),
          // Server unavailable banner if applicable
          if (!isAvailable)
            Container(
              width: double.infinity,
              color: const Color(0xFFFEF2F2),
              padding: const EdgeInsets.symmetric(horizontal: AbraSpacing.md, vertical: 8),
              child: const Row(
                children: [
                  Icon(Icons.info_outline, size: 18, color: Color(0xFFDC2626)),
                  SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'AI Assistant is currently unavailable on this server.',
                      style: TextStyle(fontSize: 12, color: Color(0xFFDC2626)),
                    ),
                  ),
                ],
              ),
            ),

          if (_showInbox)
            Expanded(
              // Material (not a coloured box): the list's tap splashes stay visible
              child: Material(
                color: AbraColors.white,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Padding(
                      padding: const EdgeInsets.fromLTRB(AbraSpacing.md, AbraSpacing.sm, AbraSpacing.sm, 0),
                      child: Row(
                        children: [
                          const Expanded(
                            child: Text('Messages', style: TextStyle(fontWeight: FontWeight.bold)),
                          ),
                          TextButton.icon(
                            key: const Key('assistant-back-to-chat'),
                            onPressed: _toggleInbox,
                            icon: const Icon(Icons.chat_bubble_outline, size: 18),
                            label: const Text('Back to chat'),
                          ),
                        ],
                      ),
                    ),
                    Expanded(
                      child: AssistantInboxList(
                        inbox: _inbox,
                        loading: _inboxLoading,
                        onOpen: _openInboxItem,
                        onAsk: isAvailable
                            ? (question) {
                                setState(() => _showInbox = false);
                                _send(question);
                              }
                            : null,
                      ),
                    ),
                  ],
                ),
              ),
            )
          else
          // Message history
          Expanded(
            child: ListView.builder(
              controller: _scrollController,
              padding: const EdgeInsets.all(AbraSpacing.md),
              itemCount: messages.length,
              itemBuilder: (context, index) {
                final m = messages[index];
                final isUser = m.sender == 'user';

                return Column(
                  crossAxisAlignment:
                      isUser ? CrossAxisAlignment.end : CrossAxisAlignment.start,
                  children: [
                    Container(
                      margin: const EdgeInsets.symmetric(vertical: 4),
                      padding: const EdgeInsets.all(AbraSpacing.md),
                      constraints: BoxConstraints(
                        maxWidth: MediaQuery.of(context).size.width * 0.85,
                      ),
                      decoration: BoxDecoration(
                        color: isUser
                            ? AbraColors.blue
                            : m.isDanger
                                ? AbraColors.dangerContainer
                                : AbraColors.white,
                        borderRadius: BorderRadius.circular(16),
                        border: isUser
                            ? null
                            : Border.all(
                                color: m.isDanger
                                    ? AbraColors.danger.withValues(alpha: 0.4)
                                    : AbraColors.border,
                              ),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          // The assistant writes **bold** and lists: shown formatted, never
                          // with the stars (the person's own words stay as typed)
                          Text.rich(
                            TextSpan(
                              children: isUser
                                  ? <TextSpan>[TextSpan(text: m.text)]
                                  : assistantReplySpans(m.text),
                            ),
                            style: TextStyle(
                              fontSize: 14,
                              color: isUser
                                  ? Colors.white
                                  : m.isDanger
                                      ? AbraColors.danger
                                      : AbraColors.textPrimary,
                              height: 1.35,
                            ),
                          ),
                          if (!isUser && canSpeak && !m.streaming)
                            IconButton(
                              tooltip: 'Read aloud',
                              visualDensity: VisualDensity.compact,
                              icon: const Icon(Icons.volume_up_outlined, size: 16),
                              onPressed: () => _say(assistantPlainReply(m.text)),
                            ),
                          if (!isUser && m.turnId != null) ...[
                            const SizedBox(height: 6),
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                InkWell(
                                  onTap: () => ref
                                      .read(aiAssistantMessagesProvider.notifier)
                                      .sendFeedback(m.turnId!, 'UP'),
                                  child: Icon(
                                    m.feedback == 'UP'
                                        ? Icons.thumb_up
                                        : Icons.thumb_up_alt_outlined,
                                    size: 16,
                                    color: m.feedback == 'UP'
                                        ? AbraColors.blue
                                        : AbraColors.textSecondary,
                                  ),
                                ),
                                const SizedBox(width: 12),
                                InkWell(
                                  onTap: () => ref
                                      .read(aiAssistantMessagesProvider.notifier)
                                      .sendFeedback(m.turnId!, 'DOWN'),
                                  child: Icon(
                                    m.feedback == 'DOWN'
                                        ? Icons.thumb_down
                                        : Icons.thumb_down_alt_outlined,
                                    size: 16,
                                    color: m.feedback == 'DOWN'
                                        ? AbraColors.danger
                                        : AbraColors.textSecondary,
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ],
                      ),
                    ),

                    // Proposed Actions
                    if (m.proposals.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      for (final p in m.proposals)
                        Container(
                          width: MediaQuery.of(context).size.width * 0.85,
                          margin: const EdgeInsets.only(bottom: 6),
                          padding: const EdgeInsets.all(AbraSpacing.sm + 2),
                          decoration: BoxDecoration(
                            color: AbraColors.white,
                            borderRadius: AbraRadius.medium,
                            border: Border.all(color: AbraColors.skyContainer),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  const Icon(Icons.rule_rounded, size: 16, color: AbraColors.blue),
                                  const SizedBox(width: 6),
                                  Expanded(
                                    child: Text(
                                      p.description,
                                      style: const TextStyle(
                                        fontSize: 13,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              if (p.status == 'WAITING') ...[
                                const SizedBox(height: 8),
                                Row(
                                  mainAxisAlignment: MainAxisAlignment.end,
                                  children: [
                                    OutlinedButton(
                                      style: OutlinedButton.styleFrom(
                                        visualDensity: VisualDensity.compact,
                                        foregroundColor: AbraColors.textSecondary,
                                      ),
                                      onPressed: () => ref
                                          .read(aiAssistantMessagesProvider.notifier)
                                          .declineAction(p.id),
                                      child: const Text('Decline', style: TextStyle(fontSize: 12)),
                                    ),
                                    const SizedBox(width: 8),
                                    FilledButton(
                                      style: FilledButton.styleFrom(
                                        visualDensity: VisualDensity.compact,
                                        backgroundColor: AbraColors.blue,
                                      ),
                                      onPressed: () => ref
                                          .read(aiAssistantMessagesProvider.notifier)
                                          .confirmAction(p.id),
                                      child: const Text('Confirm', style: TextStyle(fontSize: 12)),
                                    ),
                                  ],
                                ),
                              ] else ...[
                                const SizedBox(height: 4),
                                Row(
                                  children: [
                                    Icon(
                                      p.status == 'DONE'
                                          ? Icons.check_circle_outline
                                          : p.status == 'DECLINED'
                                              ? Icons.cancel_outlined
                                              : Icons.error_outline,
                                      size: 14,
                                      color: p.status == 'DONE'
                                          ? const Color(0xFF16A34A)
                                          : p.status == 'DECLINED'
                                              ? AbraColors.textSecondary
                                              : AbraColors.danger,
                                    ),
                                    const SizedBox(width: 4),
                                    Text(
                                      p.resultMessage ?? p.status,
                                      style: TextStyle(
                                        fontSize: 12,
                                        color: p.status == 'DONE'
                                            ? const Color(0xFF16A34A)
                                            : p.status == 'DECLINED'
                                                ? AbraColors.textSecondary
                                                : AbraColors.danger,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ],
                          ),
                        ),
                    ],

                    // Suggestion Chips
                    if (m.chips.isNotEmpty) ...[
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: m.chips
                            .where((chip) => !(actionsOff && aiAssistantActionChips.contains(chip)))
                            .map((chipText) {
                          return ActionChip(
                            label: Text(
                              chipText,
                              style: const TextStyle(
                                fontSize: 11,
                                color: AbraColors.blueDark,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            backgroundColor: AbraColors.lightBlue,
                            side: BorderSide.none,
                            onPressed: isAvailable ? () => _send(chipText) : null,
                          );
                        }).toList(),
                      ),
                      const SizedBox(height: 8),
                    ],
                  ],
                );
              },
            ),
          ),

          // Prompt input bar
          Container(
            padding: EdgeInsets.fromLTRB(
              AbraSpacing.md,
              AbraSpacing.sm,
              AbraSpacing.md,
              AbraSpacing.sm + bottomInset,
            ),
            decoration: const BoxDecoration(
              color: AbraColors.white,
              border: Border(top: BorderSide(color: AbraColors.border)),
            ),
            child: Row(
              children: [
                if (canListen) ...[
                  IconButton.filled(
                    key: const Key('assistant-mic'),
                    tooltip: 'Speak',
                    style: IconButton.styleFrom(
                      backgroundColor: _listening ? AbraColors.danger : AbraColors.blue,
                    ),
                    icon: Icon(_listening ? Icons.mic : Icons.mic_none, size: 22),
                    onPressed: isAvailable ? _listen : null,
                  ),
                  const SizedBox(width: AbraSpacing.sm),
                ],
                Expanded(
                  child: TextField(
                    key: const Key('assistant-input'),
                    onChanged: (_) => setState(() {}),
                    controller: _inputController,
                    enabled: isAvailable,
                    decoration: InputDecoration(
                      hintText: isAvailable
                          ? 'Ask Abra Assistant...'
                          : 'Assistant not available...',
                      hintStyle: const TextStyle(fontSize: 13),
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: AbraSpacing.md,
                        vertical: AbraSpacing.sm,
                      ),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(AbraRadius.pill),
                        borderSide: const BorderSide(color: AbraColors.border),
                      ),
                      filled: true,
                      fillColor: AbraColors.lightGray,
                    ),
                    onSubmitted: isAvailable ? (val) => _send(val) : null,
                  ),
                ),
                const SizedBox(width: AbraSpacing.sm),
                IconButton.filled(
                  style: IconButton.styleFrom(backgroundColor: AbraColors.blue),
                  icon: const Icon(Icons.arrow_upward, size: 18),
                  onPressed: isAvailable ? () => _send(_inputController.text) : null,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
