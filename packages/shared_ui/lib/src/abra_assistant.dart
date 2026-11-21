import 'dart:math';

import 'package:flutter/material.dart';
import 'package:shared_theme/shared_theme.dart';

/// The assistant panel of every Abra app (admin, client portal, driver).
///
/// The assistant runs on the backend (`/assistant/*`): it answers only from
/// the signed-in person's own data and cannot change anything by itself. A
/// change it proposes shows here as a card with Confirm and Decline; only
/// Confirm makes the change. The panel keeps one chat session id, so the
/// backend remembers the conversation for a short while; "New chat" forgets
/// it. Nothing here talks to the network directly: the app passes an
/// [AssistantBackend] (usually a [JsonAssistantBackend] over its API client).

/// A change the assistant proposed, waiting for the person.
@immutable
class AssistantProposal {
  const AssistantProposal({
    required this.id,
    required this.description,
    this.status = 'WAITING',
    this.result,
  });

  final String id;
  final String description;

  /// WAITING, DONE, DECLINED or FAILED.
  final String status;
  final String? result;

  AssistantProposal copyWith({String? status, String? result}) =>
      AssistantProposal(
        id: id,
        description: description,
        status: status ?? this.status,
        result: result ?? this.result,
      );
}

/// The answer to one question.
@immutable
class AssistantReply {
  const AssistantReply({
    required this.text,
    this.turnId,
    this.proposals = const <AssistantProposal>[],
  });

  final String text;
  final String? turnId;
  final List<AssistantProposal> proposals;
}

/// A sentence from the backend to show the person (rate limit, switched off).
class AssistantFailure implements Exception {
  const AssistantFailure(this.message);
  final String message;
  @override
  String toString() => message;
}

/// What the panel needs from the backend.
abstract interface class AssistantBackend {
  Future<bool> available();
  Future<AssistantReply> ask({
    required String question,
    required String sessionId,
    String? language,
  });
  Future<String> confirm(String proposalId);
  Future<void> decline(String proposalId);
  Future<void> feedback(String turnId, String value);
  Future<void> forget(String sessionId);
}

/// [AssistantBackend] over the JSON API of `/assistant`. The app passes its
/// API client's calls (they return the `data` of the envelope) and a way to
/// read the backend's sentence out of an error.
class JsonAssistantBackend implements AssistantBackend {
  JsonAssistantBackend({
    required this.get,
    required this.post,
    required this.delete,
    required this.messageOf,
  });

  final Future<Object?> Function(String path) get;
  final Future<Object?> Function(String path, Object? body) post;
  final Future<Object?> Function(String path) delete;

  /// The backend's sentence for an error, or null for a transport error.
  final String? Function(Object error) messageOf;

  Future<T> _guard<T>(Future<T> Function() call, String fallback) async {
    try {
      return await call();
    } catch (error) {
      throw AssistantFailure(messageOf(error) ?? fallback);
    }
  }

  @override
  Future<bool> available() async {
    try {
      final data = await get('assistant/status');
      return data is Map && data['available'] == true;
    } catch (_) {
      return false;
    }
  }

  @override
  Future<AssistantReply> ask({
    required String question,
    required String sessionId,
    String? language,
  }) => _guard(() async {
    final data = await post('assistant/chat', <String, Object?>{
      'messages': <Map<String, String>>[
        <String, String>{'role': 'user', 'content': question},
      ],
      'sessionId': sessionId,
      'language': ?language,
    });
    final map = data is Map ? data : const <Object?, Object?>{};
    final proposals = (map['proposals'] is List ? map['proposals'] as List : const <Object?>[])
        .whereType<Map<Object?, Object?>>()
        .map(
          (p) => AssistantProposal(
            id: '${p['id'] ?? ''}',
            description: '${p['description'] ?? ''}',
          ),
        )
        .where((p) => p.id.isNotEmpty)
        .toList();
    return AssistantReply(
      text: map['reply'] is String ? map['reply'] as String : '',
      turnId: map['turnId'] is String ? map['turnId'] as String : null,
      proposals: proposals,
    );
  }, 'The assistant could not answer. Please try again.');

  @override
  Future<String> confirm(String proposalId) => _guard(() async {
    final data = await post('assistant/actions/$proposalId/confirm', null);
    return data is Map && data['message'] is String
        ? data['message'] as String
        : 'Done.';
  }, 'The change could not be made.');

  @override
  Future<void> decline(String proposalId) => _guard(
    () => post('assistant/actions/$proposalId/decline', null),
    'Could not decline. Please try again.',
  );

  @override
  Future<void> feedback(String turnId, String value) => _guard(
    () => post('assistant/messages/$turnId/feedback', <String, Object?>{
      'value': value,
    }),
    'Could not save your feedback.',
  );

  @override
  Future<void> forget(String sessionId) async {
    try {
      await delete('assistant/sessions/$sessionId');
    } catch (_) {
      // The session ends by itself after 30 minutes anyway
    }
  }
}

/// One line of the chat.
@immutable
class AssistantLine {
  const AssistantLine({
    required this.fromPerson,
    required this.text,
    this.turnId,
    this.proposals = const <AssistantProposal>[],
    this.isError = false,
    this.feedback,
  });

  final bool fromPerson;
  final String text;
  final String? turnId;
  final List<AssistantProposal> proposals;
  final bool isError;
  final String? feedback;

  AssistantLine copyWith({List<AssistantProposal>? proposals, String? feedback}) =>
      AssistantLine(
        fromPerson: fromPerson,
        text: text,
        turnId: turnId,
        proposals: proposals ?? this.proposals,
        isError: isError,
        feedback: feedback ?? this.feedback,
      );
}

/// The state of one chat: the lines, whether it is waiting for an answer and
/// the session id the backend remembers it by.
class AssistantController extends ChangeNotifier {
  AssistantController({required this.backend, this.language});

  final AssistantBackend backend;

  /// The app's language (one of the 8); null lets the backend decide. The
  /// panel updates it when the app's language changes.
  String? language;

  final List<AssistantLine> _lines = <AssistantLine>[];
  List<AssistantLine> get lines => List<AssistantLine>.unmodifiable(_lines);

  bool _busy = false;
  bool get busy => _busy;

  bool? _available;

  /// Null until checked.
  bool? get available => _available;

  String _sessionId = newSessionId();
  String get sessionId => _sessionId;

  bool _disposed = false;

  /// A random id the backend files this chat's memory under.
  static String newSessionId() {
    const letters = 'abcdefghijklmnopqrstuvwxyz0123456789';
    final random = Random.secure();
    return List<String>.generate(24, (_) => letters[random.nextInt(letters.length)]).join();
  }

  void _changed() {
    if (!_disposed) notifyListeners();
  }

  Future<void> checkAvailable() async {
    _available = await backend.available();
    _changed();
  }

  Future<void> send(String text) async {
    final question = text.trim();
    if (question.isEmpty || _busy) return;
    _lines.add(AssistantLine(fromPerson: true, text: question));
    _busy = true;
    _changed();
    try {
      final reply = await backend.ask(
        question: question.length > 2000 ? question.substring(0, 2000) : question,
        sessionId: _sessionId,
        language: language,
      );
      _lines.add(
        AssistantLine(
          fromPerson: false,
          text: reply.text,
          turnId: reply.turnId,
          proposals: reply.proposals,
        ),
      );
    } on AssistantFailure catch (failure) {
      _lines.add(AssistantLine(fromPerson: false, text: failure.message, isError: true));
    } catch (_) {
      _lines.add(
        const AssistantLine(
          fromPerson: false,
          text: 'The assistant could not answer. Please try again.',
          isError: true,
        ),
      );
    } finally {
      _busy = false;
      _changed();
    }
  }

  void _setProposal(String id, String status, String? result) {
    for (var i = 0; i < _lines.length; i += 1) {
      final line = _lines[i];
      if (line.proposals.any((p) => p.id == id)) {
        _lines[i] = line.copyWith(
          proposals: line.proposals
              .map((p) => p.id == id ? p.copyWith(status: status, result: result) : p)
              .toList(),
        );
      }
    }
    _changed();
  }

  Future<void> confirm(String id) async {
    try {
      _setProposal(id, 'DONE', await backend.confirm(id));
    } on AssistantFailure catch (failure) {
      _setProposal(id, 'FAILED', failure.message);
    } catch (_) {
      _setProposal(id, 'FAILED', 'The change could not be made.');
    }
  }

  Future<void> decline(String id) async {
    try {
      await backend.decline(id);
      _setProposal(id, 'DECLINED', 'Declined. Nothing was changed.');
    } catch (_) {
      _setProposal(id, 'FAILED', 'Could not decline. Please try again.');
    }
  }

  Future<void> rate(String turnId, String value) async {
    try {
      await backend.feedback(turnId, value);
      for (var i = 0; i < _lines.length; i += 1) {
        if (_lines[i].turnId == turnId) _lines[i] = _lines[i].copyWith(feedback: value);
      }
      _changed();
    } catch (_) {
      // Feedback is optional
    }
  }

  /// Forgets the conversation here and on the backend.
  Future<void> newChat() async {
    final old = _sessionId;
    _sessionId = newSessionId();
    _lines.clear();
    _changed();
    await backend.forget(old);
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}

/// The words of the panel; English unless the app passes its own.
@immutable
class AssistantPanelText {
  const AssistantPanelText({
    this.title = 'Abra assistant',
    this.subtitle = 'Answers from your own data. Changes only after you confirm.',
    this.hint = 'Ask a question',
    this.send = 'Send',
    this.newChat = 'New chat',
    this.confirm = 'Confirm',
    this.decline = 'Decline',
    this.unavailable = 'The assistant is not available right now.',
    this.close = 'Close',
    this.helpful = 'Helpful',
    this.notHelpful = 'Not helpful',
    this.thinking = 'Looking it up...',
    this.proposalNote = 'Nothing changes until you confirm.',
    this.speak = 'Speak',
  });

  final String title;
  final String subtitle;
  final String hint;
  final String send;
  final String newChat;
  final String confirm;
  final String decline;
  final String unavailable;
  final String close;
  final String helpful;
  final String notHelpful;
  final String thinking;
  final String proposalNote;
  final String speak;
}

/// The chat panel: suggestions, the conversation with proposal cards, and the
/// question box.
class AbraAssistantPanel extends StatefulWidget {
  const AbraAssistantPanel({
    super.key,
    required this.backend,
    this.suggestions = const <String>[],
    this.greeting,
    this.language,
    this.text = const AssistantPanelText(),
    this.onClose,
    this.onListen,
    this.onAnswer,
  });

  final AssistantBackend backend;

  /// Voice input: returns what the person said (speech to text), or null.
  /// When given, a large microphone button is shown.
  final Future<String?> Function()? onListen;

  /// Called with each new answer, for example to read it aloud.
  final void Function(String answer)? onAnswer;

  /// Questions the person can tap; each one is answered from real data.
  final List<String> suggestions;
  final String? greeting;
  final String? language;
  final AssistantPanelText text;
  final VoidCallback? onClose;

  /// Opens the panel as a dialog (wide screens) or a bottom sheet (phones).
  static Future<void> show(
    BuildContext context, {
    required AssistantBackend backend,
    List<String> suggestions = const <String>[],
    String? greeting,
    String? language,
    AssistantPanelText text = const AssistantPanelText(),
  }) {
    final wide = MediaQuery.sizeOf(context).width >= 760;
    Widget panel(BuildContext ctx) => AbraAssistantPanel(
      backend: backend,
      suggestions: suggestions,
      greeting: greeting,
      language: language,
      text: text,
      onClose: () => Navigator.of(ctx).pop(),
    );
    if (wide) {
      return showDialog<void>(
        context: context,
        builder: (ctx) => Dialog(
          clipBehavior: Clip.antiAlias,
          child: SizedBox(width: 560, height: 640, child: panel(ctx)),
        ),
      );
    }
    return showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => SizedBox(
        height: MediaQuery.sizeOf(ctx).height * 0.85,
        child: panel(ctx),
      ),
    );
  }

  @override
  State<AbraAssistantPanel> createState() => _AbraAssistantPanelState();
}

class _AbraAssistantPanelState extends State<AbraAssistantPanel> {
  late final AssistantController _chat = AssistantController(
    backend: widget.backend,
    language: widget.language,
  );
  final TextEditingController _input = TextEditingController();
  final ScrollController _scroll = ScrollController();

  @override
  void initState() {
    super.initState();
    _chat.addListener(_onChange);
    _chat.checkAvailable();
  }

  int _spoken = 0;

  @override
  void didUpdateWidget(AbraAssistantPanel oldWidget) {
    super.didUpdateWidget(oldWidget);
    _chat.language = widget.language;
  }

  void _onChange() {
    if (!mounted) return;
    final lines = _chat.lines;
    final onAnswer = widget.onAnswer;
    if (lines.length < _spoken) _spoken = 0;
    if (onAnswer != null) {
      for (final line in lines.skip(_spoken)) {
        if (!line.fromPerson) onAnswer(line.text);
      }
    }
    _spoken = lines.length;
    setState(() {});
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) _scroll.jumpTo(_scroll.position.maxScrollExtent);
    });
  }

  @override
  void dispose() {
    _chat.removeListener(_onChange);
    _chat.dispose();
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _send([String? text]) {
    final question = (text ?? _input.text).trim();
    if (question.isEmpty) return;
    _input.clear();
    _chat.send(question);
  }

  bool _listening = false;

  Future<void> _listen() async {
    final listen = widget.onListen;
    if (listen == null || _listening) return;
    setState(() => _listening = true);
    try {
      final heard = await listen();
      if (heard != null && heard.trim().isNotEmpty) _send(heard);
    } finally {
      if (mounted) setState(() => _listening = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final text = widget.text;
    final available = _chat.available != false;
    final lines = _chat.lines;
    return Material(
      color: scheme.surface,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.fromLTRB(AbraSpacing.lg, AbraSpacing.md, AbraSpacing.sm, AbraSpacing.sm),
            child: Row(
              children: <Widget>[
                Icon(Icons.auto_awesome, color: scheme.primary),
                const SizedBox(width: AbraSpacing.sm),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(text.title, style: Theme.of(context).textTheme.titleMedium),
                      Text(
                        text.subtitle,
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(color: scheme.onSurfaceVariant),
                      ),
                    ],
                  ),
                ),
                TextButton.icon(
                  onPressed: lines.isEmpty ? null : _chat.newChat,
                  icon: const Icon(Icons.refresh, size: 18),
                  label: Text(text.newChat),
                ),
                if (widget.onClose != null)
                  IconButton(
                    tooltip: text.close,
                    icon: const Icon(Icons.close),
                    onPressed: widget.onClose,
                  ),
              ],
            ),
          ),
          const Divider(height: 1),
          if (!available)
            Container(
              color: scheme.errorContainer,
              padding: const EdgeInsets.all(AbraSpacing.md),
              child: Row(
                children: <Widget>[
                  Icon(Icons.info_outline, color: scheme.onErrorContainer, size: 18),
                  const SizedBox(width: AbraSpacing.sm),
                  Expanded(
                    child: Text(text.unavailable, style: TextStyle(color: scheme.onErrorContainer)),
                  ),
                ],
              ),
            ),
          Expanded(
            child: ListView(
              controller: _scroll,
              padding: const EdgeInsets.all(AbraSpacing.lg),
              children: <Widget>[
                if (widget.greeting != null) _Bubble(fromPerson: false, text: widget.greeting!),
                if (widget.suggestions.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: AbraSpacing.sm),
                    child: Wrap(
                      spacing: AbraSpacing.sm,
                      runSpacing: AbraSpacing.sm,
                      children: <Widget>[
                        for (final suggestion in widget.suggestions)
                          ActionChip(
                            label: Text(suggestion),
                            onPressed: available && !_chat.busy ? () => _send(suggestion) : null,
                          ),
                      ],
                    ),
                  ),
                for (final line in lines) ...<Widget>[
                  _Bubble(fromPerson: line.fromPerson, text: line.text, isError: line.isError),
                  for (final proposal in line.proposals)
                    _ProposalCard(
                      proposal: proposal,
                      text: text,
                      onConfirm: () => _chat.confirm(proposal.id),
                      onDecline: () => _chat.decline(proposal.id),
                    ),
                  if (!line.fromPerson && line.turnId != null)
                    Row(
                      children: <Widget>[
                        IconButton(
                          tooltip: text.helpful,
                          visualDensity: VisualDensity.compact,
                          icon: Icon(
                            line.feedback == 'UP' ? Icons.thumb_up : Icons.thumb_up_alt_outlined,
                            size: 16,
                          ),
                          onPressed: () => _chat.rate(line.turnId!, 'UP'),
                        ),
                        IconButton(
                          tooltip: text.notHelpful,
                          visualDensity: VisualDensity.compact,
                          icon: Icon(
                            line.feedback == 'DOWN' ? Icons.thumb_down : Icons.thumb_down_alt_outlined,
                            size: 16,
                          ),
                          onPressed: () => _chat.rate(line.turnId!, 'DOWN'),
                        ),
                      ],
                    ),
                ],
                if (_chat.busy)
                  Padding(
                    padding: const EdgeInsets.all(AbraSpacing.sm),
                    child: Row(
                      children: <Widget>[
                        const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
                        const SizedBox(width: AbraSpacing.sm),
                        Text(text.thinking),
                      ],
                    ),
                  ),
              ],
            ),
          ),
          const Divider(height: 1),
          Padding(
            padding: const EdgeInsets.all(AbraSpacing.md),
            child: Row(
              children: <Widget>[
                if (widget.onListen != null) ...<Widget>[
                  SizedBox(
                    width: 56,
                    height: 56,
                    child: IconButton.filled(
                      key: const Key('assistant-mic'),
                      tooltip: text.speak,
                      iconSize: 28,
                      style: IconButton.styleFrom(
                        backgroundColor: _listening ? scheme.error : scheme.primary,
                      ),
                      icon: Icon(_listening ? Icons.mic : Icons.mic_none),
                      onPressed: available && !_chat.busy ? _listen : null,
                    ),
                  ),
                  const SizedBox(width: AbraSpacing.sm),
                ],
                Expanded(
                  child: TextField(
                    key: const Key('assistant-input'),
                    controller: _input,
                    enabled: available,
                    maxLength: 2000,
                    maxLines: 3,
                    minLines: 1,
                    textInputAction: TextInputAction.send,
                    decoration: InputDecoration(hintText: text.hint, counterText: ''),
                    onSubmitted: available ? (_) => _send() : null,
                  ),
                ),
                const SizedBox(width: AbraSpacing.sm),
                IconButton.filled(
                  tooltip: text.send,
                  icon: const Icon(Icons.send),
                  onPressed: available && !_chat.busy ? _send : null,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Bubble extends StatelessWidget {
  const _Bubble({required this.fromPerson, required this.text, this.isError = false});

  final bool fromPerson;
  final String text;
  final bool isError;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final background = fromPerson
        ? scheme.primary
        : isError
        ? scheme.errorContainer
        : scheme.surfaceContainerHighest;
    final foreground = fromPerson
        ? scheme.onPrimary
        : isError
        ? scheme.onErrorContainer
        : scheme.onSurface;
    return Align(
      alignment: fromPerson ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: AbraSpacing.xs),
        padding: const EdgeInsets.symmetric(horizontal: AbraSpacing.md, vertical: AbraSpacing.sm),
        constraints: const BoxConstraints(maxWidth: 440),
        decoration: BoxDecoration(color: background, borderRadius: AbraRadius.medium),
        child: SelectableText(text, style: TextStyle(color: foreground, height: 1.35)),
      ),
    );
  }
}

class _ProposalCard extends StatelessWidget {
  const _ProposalCard({
    required this.proposal,
    required this.text,
    required this.onConfirm,
    required this.onDecline,
  });

  final AssistantProposal proposal;
  final AssistantPanelText text;
  final VoidCallback onConfirm;
  final VoidCallback onDecline;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final waiting = proposal.status == 'WAITING';
    final done = proposal.status == 'DONE';
    return Card(
      key: Key('assistant-proposal-${proposal.id}'),
      margin: const EdgeInsets.symmetric(vertical: AbraSpacing.xs),
      child: Padding(
        padding: const EdgeInsets.all(AbraSpacing.md),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Icon(Icons.rule, size: 18, color: scheme.primary),
                const SizedBox(width: AbraSpacing.sm),
                Expanded(
                  child: Text(proposal.description, style: const TextStyle(fontWeight: FontWeight.w600)),
                ),
              ],
            ),
            const SizedBox(height: AbraSpacing.sm),
            if (waiting) ...<Widget>[
              Text(text.proposalNote, style: Theme.of(context).textTheme.bodySmall),
              const SizedBox(height: AbraSpacing.sm),
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: <Widget>[
                  OutlinedButton(onPressed: onDecline, child: Text(text.decline)),
                  const SizedBox(width: AbraSpacing.sm),
                  FilledButton(onPressed: onConfirm, child: Text(text.confirm)),
                ],
              ),
            ] else
              Row(
                children: <Widget>[
                  Icon(
                    done ? Icons.check_circle_outline : Icons.info_outline,
                    size: 16,
                    color: done ? scheme.primary : scheme.onSurfaceVariant,
                  ),
                  const SizedBox(width: AbraSpacing.xs),
                  Expanded(child: Text(proposal.result ?? proposal.status)),
                ],
              ),
          ],
        ),
      ),
    );
  }
}
