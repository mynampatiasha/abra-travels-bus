import 'dart:async';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_theme/shared_theme.dart';

import 'abra_assistant_stream.dart';
import 'abra_assistant_voice.dart';

part 'abra_assistant_inbox.dart';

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

  AssistantProposal copyWith({String? status, String? result}) => AssistantProposal(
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

/// A backend that can send the answer while it is written
/// (`POST /assistant/chat/stream`). The panel uses it when the backend has it
/// and falls back to [AssistantBackend.ask] by itself.
abstract interface class AssistantStreamingBackend {
  /// Asks; [onText] gets the answer so far each time a piece arrives. Resolves
  /// with the whole answer (with its proposals).
  Future<AssistantReply> askStreaming({
    required String question,
    required String sessionId,
    String? language,
    required void Function(String textSoFar) onText,
  });
}

/// The person's own assistant settings, kept on the server so they follow the
/// person to every device (`/assistant/preferences`).
abstract interface class AssistantPreferencesBackend {
  /// "Speak replies", or null when the person never chose (the app's default).
  Future<bool?> speakReplies();
  Future<void> saveSpeakReplies(bool on);
}

/// Whether the assistant may propose changes (Settings > Integrations > AI
/// assistant > "may propose actions"), learnt from the status check. Null
/// until known; suggestions that need a change are hidden only when false.
abstract interface class AssistantActionsBackend {
  bool? get actionsAllowed;
}

/// The assistant's inbox (`/assistant/inbox`).
abstract interface class AssistantInboxBackend {
  Future<AssistantInbox> inbox();
  Future<void> markInboxRead(String id);
}

/// Whether a failed stream call should be answered by the whole-answer call:
/// no answer came (offline, timeout, a proxy page) or the server has no
/// stream endpoint (404, 405, 501). A refusal with the server's own sentence
/// (rate limit, switched off) is shown as it is: asking again would not help.
bool assistantStreamUnavailable(Object error) {
  if (error is! AppException) return true;
  final failure = error.failure;
  if (failure is ApiFailure) return const <int>{404, 405, 501}.contains(failure.statusCode);
  return failure is! SessionExpiredFailure && failure is! CancelledFailure;
}

AssistantReply _replyOf(Object? data) {
  final map = data is Map ? data : const <Object?, Object?>{};
  final proposals = (map['proposals'] is List ? map['proposals'] as List : const <Object?>[])
      .whereType<Map<Object?, Object?>>()
      .map(
        (p) => AssistantProposal(id: '${p['id'] ?? ''}', description: '${p['description'] ?? ''}'),
      )
      .where((p) => p.id.isNotEmpty)
      .toList();
  return AssistantReply(
    text: map['reply'] is String ? map['reply'] as String : '',
    turnId: map['turnId'] is String ? map['turnId'] as String : null,
    proposals: proposals,
  );
}

/// [AssistantBackend] over the JSON API of `/assistant`. The app passes its
/// API client's calls (they return the `data` of the envelope) and a way to
/// read the backend's sentence out of an error. With [postStream] (the API
/// client's `postStream`) answers are streamed; with [put] "Speak replies" is
/// remembered on the server.
class JsonAssistantBackend
    implements
        AssistantBackend,
        AssistantStreamingBackend,
        AssistantPreferencesBackend,
        AssistantInboxBackend,
        AssistantActionsBackend {
  JsonAssistantBackend({
    required this.get,
    required this.post,
    required this.delete,
    required this.messageOf,
    this.put,
    this.postStream,
    this.fallBackOn = assistantStreamUnavailable,
  });

  final Future<Object?> Function(String path) get;
  final Future<Object?> Function(String path, Object? body) post;
  final Future<Object?> Function(String path) delete;
  final Future<Object?> Function(String path, Object? body)? put;

  /// Posts and gives the server-sent events body as it arrives.
  final Future<Stream<List<int>>> Function(String path, Object? body)? postStream;

  /// Whether a failed stream call is answered by the whole-answer call instead.
  final bool Function(Object error) fallBackOn;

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
  bool? actionsAllowed;

  @override
  Future<bool> available() async {
    try {
      final data = await get('assistant/status');
      if (data is Map && data['actionsAllowed'] is bool) {
        actionsAllowed = data['actionsAllowed'] as bool;
      }
      return data is Map && data['available'] == true;
    } catch (_) {
      return false;
    }
  }

  Map<String, Object?> _question(String question, String sessionId, String? language) =>
      <String, Object?>{
        'messages': <Map<String, String>>[
          <String, String>{'role': 'user', 'content': question},
        ],
        'sessionId': sessionId,
        'language': ?language,
      };

  @override
  Future<AssistantReply> ask({
    required String question,
    required String sessionId,
    String? language,
  }) => _guard(
    () async => _replyOf(await post('assistant/chat', _question(question, sessionId, language))),
    'The assistant could not answer. Please try again.',
  );

  static const String _cutOff = 'The answer was cut off. Please ask again.';

  @override
  Future<AssistantReply> askStreaming({
    required String question,
    required String sessionId,
    String? language,
    required void Function(String textSoFar) onText,
  }) async {
    final open = postStream;
    Future<AssistantReply> whole() =>
        ask(question: question, sessionId: sessionId, language: language);
    if (open == null) return whole();
    final Stream<List<int>> body;
    try {
      body = await open('assistant/chat/stream', _question(question, sessionId, language));
    } catch (error) {
      // No stream here (offline, old server): the whole answer the usual way
      if (fallBackOn(error)) return whole();
      throw AssistantFailure(
        messageOf(error) ?? 'The assistant could not answer. Please try again.',
      );
    }
    final text = StringBuffer();
    var received = false;
    final result = Completer<AssistantReply>();
    // The answer is complete at `done` (the server then ends the stream, which is read to its
    // end so the connection is released normally); anything after it is ignored
    void finish(FutureOr<AssistantReply> Function() outcome) {
      if (result.isCompleted) return;
      try {
        final value = outcome();
        result.complete(value);
      } catch (error) {
        result.completeError(error);
      }
    }

    parseServerSentEvents(body).listen(
      (event) {
        final data = event.json;
        switch (event.event) {
          case 'delta':
            final piece = data is Map && data['text'] is String ? data['text'] as String : '';
            if (piece.isEmpty) return;
            received = true;
            text.write(piece);
            onText(text.toString());
          case 'done':
            finish(() => _replyOf(data));
          case 'error':
            final message = data is Map && data['message'] is String
                ? data['message'] as String
                : null;
            finish(
              () => throw AssistantFailure(
                message ?? 'The assistant could not answer. Please try again.',
              ),
            );
        }
      },
      // The connection broke: before the first piece the whole answer is asked for instead
      onError: (Object _) =>
          finish(() => received ? throw const AssistantFailure(_cutOff) : whole()),
      onDone: () => finish(() => received ? throw const AssistantFailure(_cutOff) : whole()),
      cancelOnError: true,
    );
    return result.future;
  }

  @override
  Future<bool?> speakReplies() async {
    if (put == null) return null;
    try {
      final data = await get('assistant/preferences');
      final value = data is Map ? data['speakReplies'] : null;
      return value is bool ? value : null;
    } catch (_) {
      return null;
    }
  }

  @override
  Future<void> saveSpeakReplies(bool on) async {
    final save = put;
    if (save == null) return;
    try {
      await save('assistant/preferences', <String, Object?>{'speakReplies': on});
    } catch (_) {
      // The switch still works on this device; it is saved the next time
    }
  }

  @override
  Future<AssistantInbox> inbox() => _guard(
    () async => AssistantInbox.fromJson(await get('assistant/inbox')),
    'Could not load the messages.',
  );

  @override
  Future<void> markInboxRead(String id) =>
      _guard(() => post('assistant/inbox/$id/read', null), 'Could not mark the message as read.');

  @override
  Future<String> confirm(String proposalId) => _guard(() async {
    final data = await post('assistant/actions/$proposalId/confirm', null);
    return data is Map && data['message'] is String ? data['message'] as String : 'Done.';
  }, 'The change could not be made.');

  @override
  Future<void> decline(String proposalId) => _guard(
    () => post('assistant/actions/$proposalId/decline', null),
    'Could not decline. Please try again.',
  );

  @override
  Future<void> feedback(String turnId, String value) => _guard(
    () => post('assistant/messages/$turnId/feedback', <String, Object?>{'value': value}),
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
    this.id = 0,
    this.streaming = false,
  });

  /// Unique within one chat (the panel reads each answer aloud once).
  final int id;

  /// The answer is still being written.
  final bool streaming;
  final bool fromPerson;
  final String text;
  final String? turnId;
  final List<AssistantProposal> proposals;
  final bool isError;
  final String? feedback;

  AssistantLine copyWith({List<AssistantProposal>? proposals, String? feedback}) => AssistantLine(
    fromPerson: fromPerson,
    text: text,
    turnId: turnId,
    proposals: proposals ?? this.proposals,
    isError: isError,
    feedback: feedback ?? this.feedback,
    id: id,
    streaming: streaming,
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

  int _nextId = 1;

  /// The answer being written (shown as it arrives), or null.
  int? _liveId;

  void _putAnswer(AssistantLine line) {
    final index = _liveId == null ? -1 : _lines.indexWhere((l) => l.id == _liveId);
    if (index >= 0) {
      _lines[index] = line;
    } else {
      _lines.add(line);
    }
  }

  Future<void> send(String text) async {
    final question = text.trim();
    if (question.isEmpty || _busy) return;
    _lines.add(AssistantLine(fromPerson: true, text: question, id: _nextId++));
    _busy = true;
    _liveId = null;
    _changed();
    final asked = question.length > 2000 ? question.substring(0, 2000) : question;
    final answerId = _nextId++;
    try {
      final streaming = backend;
      final reply = streaming is AssistantStreamingBackend
          ? await (streaming as AssistantStreamingBackend).askStreaming(
              question: asked,
              sessionId: _sessionId,
              language: language,
              onText: (soFar) {
                if (_disposed) return;
                _putAnswer(
                  AssistantLine(fromPerson: false, text: soFar, id: answerId, streaming: true),
                );
                _liveId = answerId;
                _changed();
              },
            )
          : await backend.ask(question: asked, sessionId: _sessionId, language: language);
      _putAnswer(
        AssistantLine(
          fromPerson: false,
          text: reply.text,
          turnId: reply.turnId,
          proposals: reply.proposals,
          id: answerId,
        ),
      );
    } on AssistantFailure catch (failure) {
      _putAnswer(
        AssistantLine(fromPerson: false, text: failure.message, isError: true, id: answerId),
      );
    } catch (_) {
      _putAnswer(
        AssistantLine(
          fromPerson: false,
          text: 'The assistant could not answer. Please try again.',
          isError: true,
          id: answerId,
        ),
      );
    } finally {
      _liveId = null;
      _busy = false;
      _changed();
    }
  }

  /// Whether an answer is being written right now (shown in its bubble).
  bool get writing => _lines.any((line) => line.streaming);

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
    this.speakReplies = 'Speak replies',
    this.listenAgain = 'Read aloud',
    this.handsFree = 'Hands-free',
    this.heard = 'Heard:',
    this.nothingHeard = 'Nothing was heard. Tap the microphone and speak again.',
    this.voiceFailed = 'Voice is not working on this device. Please type instead.',
    this.tapConfirm = 'To make the change, tap Confirm on the screen.',
    this.emergency =
        'If you are in danger, press the SOS button in the app now and call 112. The assistant cannot call for help.',
    this.inbox = 'Messages',
    this.inboxEmpty = 'No messages from the assistant yet.',
    this.inboxAsk = 'Ask',
    this.backToChat = 'Back to chat',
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
  final String speakReplies;
  final String listenAgain;
  final String handsFree;
  final String heard;
  final String nothingHeard;
  final String voiceFailed;
  final String tapConfirm;
  final String emergency;
  final String inbox;
  final String inboxEmpty;
  final String inboxAsk;
  final String backToChat;
}

/// The chat panel: suggestions, the conversation with proposal cards, and the
/// question box.
class AbraAssistantPanel extends StatefulWidget {
  const AbraAssistantPanel({
    super.key,
    required this.backend,
    this.suggestions = const <String>[],
    this.actionSuggestions = const <String>[],
    this.greeting,
    this.language,
    this.text = const AssistantPanelText(),
    this.onClose,
    this.voice,
    this.speakReplies = false,
    this.onSpeakRepliesChanged,
    this.sendVoiceAtOnce = false,
    this.onOpenInboxItem,
  });

  final AssistantBackend backend;

  /// Opens what an inbox message is about (the app's own screen). Without it
  /// a tap only marks the message read.
  final ValueChanged<AssistantInboxItem>? onOpenInboxItem;

  /// The speech engine; null (or one that can do nothing) hides the voice
  /// buttons.
  final AssistantVoice? voice;

  /// Whether answers are read aloud at the start ("Speak replies").
  final bool speakReplies;

  /// Told when the person flips "Speak replies", so the app can remember it.
  final ValueChanged<bool>? onSpeakRepliesChanged;

  /// Send what was heard at once (the driver app) instead of putting it in
  /// the question box to check first.
  final bool sendVoiceAtOnce;

  /// Questions the person can tap; each one is answered from real data.
  final List<String> suggestions;

  /// Suggestions that ask for a change (report a delay, cancel a booking).
  /// Shown after [suggestions], and hidden when the backend says the
  /// assistant may not propose changes, so nobody taps a button that can
  /// only answer "I cannot do that here".
  final List<String> actionSuggestions;
  final String? greeting;
  final String? language;
  final AssistantPanelText text;
  final VoidCallback? onClose;

  /// Opens the panel as a dialog (wide screens) or a bottom sheet (phones).
  static Future<void> show(
    BuildContext context, {
    required AssistantBackend backend,
    List<String> suggestions = const <String>[],
    List<String> actionSuggestions = const <String>[],
    String? greeting,
    String? language,
    AssistantPanelText text = const AssistantPanelText(),
    AssistantVoice? voice,
    bool speakReplies = false,
    ValueChanged<bool>? onSpeakRepliesChanged,
    ValueChanged<AssistantInboxItem>? onOpenInboxItem,
  }) {
    final wide = MediaQuery.sizeOf(context).width >= 760;
    Widget panel(BuildContext ctx) => AbraAssistantPanel(
      backend: backend,
      suggestions: suggestions,
      actionSuggestions: actionSuggestions,
      greeting: greeting,
      language: language,
      text: text,
      onClose: () => Navigator.of(ctx).pop(),
      voice: voice,
      speakReplies: speakReplies,
      onSpeakRepliesChanged: onSpeakRepliesChanged,
      // The panel closes first, then the app opens its screen
      onOpenInboxItem: onOpenInboxItem == null
          ? null
          : (item) {
              Navigator.of(ctx).pop();
              onOpenInboxItem(item);
            },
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
      builder: (ctx) => SizedBox(height: MediaQuery.sizeOf(ctx).height * 0.85, child: panel(ctx)),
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
    _loadSpeakReplies();
    _loadInbox();
  }

  /// The answers already read aloud (or there before "Speak replies" was on).
  final Set<int> _spoken = <int>{};

  /// Set when the person flips the switch here, so a late answer from the server does not undo it.
  bool _speakChosenHere = false;

  Future<void> _loadSpeakReplies() async {
    final backend = widget.backend;
    if (backend is! AssistantPreferencesBackend || !_canSpeak) return;
    final saved = await (backend as AssistantPreferencesBackend).speakReplies();
    if (!mounted || saved == null || _speakChosenHere) return;
    setState(() => _speakReplies = saved);
  }

  void _setSpeakReplies(bool on) {
    _speakChosenHere = true;
    setState(() => _speakReplies = on);
    if (!on) widget.voice?.stop();
    widget.onSpeakRepliesChanged?.call(on);
    final backend = widget.backend;
    if (backend is AssistantPreferencesBackend) {
      (backend as AssistantPreferencesBackend).saveSpeakReplies(on);
    }
  }

  // ----- inbox -----
  AssistantInbox _inbox = AssistantInbox.empty;
  bool _showInbox = false;
  bool _inboxLoading = false;

  bool get _hasInbox => widget.backend is AssistantInboxBackend;

  Future<void> _loadInbox() async {
    final backend = widget.backend;
    if (backend is! AssistantInboxBackend) return;
    setState(() => _inboxLoading = true);
    try {
      final inbox = await (backend as AssistantInboxBackend).inbox();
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

  Future<void> _openInboxItem(AssistantInboxItem item) async {
    final backend = widget.backend;
    if (!item.read && backend is AssistantInboxBackend) {
      setState(() => _inbox = _inbox.markRead(item.id));
      try {
        await (backend as AssistantInboxBackend).markInboxRead(item.id);
      } catch (_) {
        // Shown as read here; the server marks it the next time
      }
    }
    if (!mounted) return;
    widget.onOpenInboxItem?.call(item);
  }

  void _askFromInbox(String question) {
    setState(() => _showInbox = false);
    _send(question);
  }

  @override
  void didUpdateWidget(AbraAssistantPanel oldWidget) {
    super.didUpdateWidget(oldWidget);
    _chat.language = widget.language;
  }

  late bool _speakReplies = widget.speakReplies;
  bool _handsFree = false;
  String? _voiceNote;

  bool get _canSpeak => widget.voice?.canSpeak ?? false;
  bool get _canListen => widget.voice?.canListen ?? false;
  String get _locale => speechLocaleOf(widget.language);

  /// What is read aloud for one answer: the text, and each proposed change
  /// with the reminder that it needs the on-screen Confirm.
  String _spokenText(AssistantLine line) => <String>[
    assistantPlainReply(line.text),
    for (final p in line.proposals.where((p) => p.status == 'WAITING'))
      '${p.description}. ${widget.text.proposalNote}',
  ].join(' ');

  Future<void> _say(AssistantLine line) async {
    final voice = widget.voice;
    if (voice == null || !voice.canSpeak) return;
    try {
      await voice.speak(_spokenText(line), _locale);
    } on AssistantVoiceProblem catch (problem) {
      // No voice for this language here: the answer stays on the screen
      if (mounted) setState(() => _voiceNote = problem.message);
    } catch (_) {
      if (mounted) setState(() => _voiceNote = widget.text.voiceFailed);
    }
  }

  void _onChange() {
    if (!mounted) return;
    final lines = _chat.lines;
    if (lines.isEmpty) _spoken.clear();
    // An answer is read aloud once, when it is complete (not while it is written)
    final fresh = lines
        .where((line) => !line.fromPerson && !line.streaming && !_spoken.contains(line.id))
        .toList();
    _spoken.addAll(fresh.map((line) => line.id));
    if (fresh.isNotEmpty && (_speakReplies || _handsFree)) {
      () async {
        for (final line in fresh) {
          await _say(line);
        }
        // Hands-free: listen again after the answer, until the person stops it
        if (_handsFree && mounted) await _listen();
      }();
    }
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
    final voice = widget.voice;
    if (voice == null || !voice.canListen || _listening) return;
    setState(() {
      _listening = true;
      _voiceNote = null;
    });
    VoiceHearing hearing;
    try {
      hearing = await voice.listen(_locale);
    } catch (_) {
      hearing = VoiceHearing.problem(widget.text.voiceFailed);
    }
    if (!mounted) return;
    setState(() => _listening = false);
    final heard = hearing.text?.trim() ?? '';
    if (heard.isEmpty) {
      setState(() {
        _voiceNote = hearing.problem ?? widget.text.nothingHeard;
        _handsFree = false;
      });
      return;
    }
    // A spoken "confirm" never makes a change: the on-screen button does
    final waiting = _chat.lines.any((l) => l.proposals.any((p) => p.status == 'WAITING'));
    if (waiting && soundsLikeConfirm(heard)) {
      setState(() => _voiceNote = widget.text.tapConfirm);
      return;
    }
    if (widget.sendVoiceAtOnce || _handsFree) {
      setState(() => _voiceNote = '${widget.text.heard} $heard');
      _send(heard);
    } else {
      // Shown in the question box: the person checks it, edits it, sends or clears it
      _input.text = heard;
      setState(() => _voiceNote = '${widget.text.heard} $heard');
    }
  }

  void _toggleHandsFree() {
    setState(() => _handsFree = !_handsFree);
    if (_handsFree) {
      _listen();
    } else {
      widget.voice?.stop();
    }
  }

  bool get _emergency =>
      _chat.lines.any((l) => l.fromPerson && looksLikeEmergency(l.text)) ||
      looksLikeEmergency(_input.text);

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final text = widget.text;
    final available = _chat.available != false;
    final Object backend = widget.backend;
    final actionsOff = backend is AssistantActionsBackend && backend.actionsAllowed == false;
    final shownSuggestions = <String>[
      ...widget.suggestions,
      if (!actionsOff) ...widget.actionSuggestions,
    ];
    final lines = _chat.lines;
    final heading = <Widget>[
      Icon(Icons.auto_awesome, color: scheme.primary),
      const SizedBox(width: AbraSpacing.sm),
      Expanded(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text(text.title, style: Theme.of(context).textTheme.titleMedium),
            Text(
              text.subtitle,
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: scheme.onSurfaceVariant),
            ),
          ],
        ),
      ),
    ];
    final controls = <Widget>[
      if (_canSpeak)
        Tooltip(
          message: text.speakReplies,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              const Icon(Icons.volume_up_outlined, size: 18),
              Switch(
                key: const Key('assistant-speak-replies'),
                value: _speakReplies,
                onChanged: _setSpeakReplies,
              ),
            ],
          ),
        ),
      if (_hasInbox)
        AssistantInboxButton(
          unread: _inbox.unread,
          tooltip: text.inbox,
          selected: _showInbox,
          onPressed: _toggleInbox,
        ),
      TextButton.icon(
        onPressed: lines.isEmpty ? null : _chat.newChat,
        icon: const Icon(Icons.refresh, size: 18),
        label: Text(text.newChat),
      ),
    ];
    final close = widget.onClose == null
        ? null
        : IconButton(
            tooltip: text.close,
            icon: const Icon(Icons.close),
            onPressed: widget.onClose,
          );
    return Material(
      color: scheme.surface,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.fromLTRB(
              AbraSpacing.lg,
              AbraSpacing.md,
              AbraSpacing.sm,
              AbraSpacing.sm,
            ),
            // On a phone the buttons go on a line of their own, so the title
            // is not squeezed into a narrow column.
            child: LayoutBuilder(
              builder: (context, size) => size.maxWidth < 480
                  ? Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        Row(children: <Widget>[...heading, ?close]),
                        Wrap(
                          alignment: WrapAlignment.end,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: controls,
                        ),
                      ],
                    )
                  : Row(children: <Widget>[...heading, ...controls, ?close]),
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
          if (_emergency)
            Container(
              key: const Key('assistant-emergency'),
              color: scheme.error,
              padding: const EdgeInsets.all(AbraSpacing.md),
              child: Row(
                children: <Widget>[
                  Icon(Icons.sos, color: scheme.onError),
                  const SizedBox(width: AbraSpacing.sm),
                  Expanded(
                    child: Text(
                      text.emergency,
                      style: TextStyle(color: scheme.onError, fontWeight: FontWeight.w700),
                    ),
                  ),
                ],
              ),
            ),
          if (_voiceNote != null)
            Container(
              key: const Key('assistant-voice-note'),
              color: scheme.secondaryContainer,
              padding: const EdgeInsets.symmetric(
                horizontal: AbraSpacing.md,
                vertical: AbraSpacing.sm,
              ),
              child: Text(_voiceNote!, style: TextStyle(color: scheme.onSecondaryContainer)),
            ),
          if (_showInbox)
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  Padding(
                    padding: const EdgeInsets.fromLTRB(
                      AbraSpacing.md,
                      AbraSpacing.sm,
                      AbraSpacing.md,
                      0,
                    ),
                    child: Row(
                      children: <Widget>[
                        Expanded(
                          child: Text(text.inbox, style: Theme.of(context).textTheme.titleSmall),
                        ),
                        TextButton.icon(
                          key: const Key('assistant-back-to-chat'),
                          onPressed: _toggleInbox,
                          icon: const Icon(Icons.chat_bubble_outline, size: 18),
                          label: Text(text.backToChat),
                        ),
                      ],
                    ),
                  ),
                  Expanded(
                    child: AssistantInboxList(
                      inbox: _inbox,
                      loading: _inboxLoading,
                      empty: text.inboxEmpty,
                      ask: text.inboxAsk,
                      onOpen: _openInboxItem,
                      onAsk: available && !_chat.busy ? _askFromInbox : null,
                    ),
                  ),
                ],
              ),
            )
          else
            Expanded(
              child: ListView(
                controller: _scroll,
                padding: const EdgeInsets.all(AbraSpacing.lg),
                children: <Widget>[
                  if (widget.greeting != null) _Bubble(fromPerson: false, text: widget.greeting!),
                  if (shownSuggestions.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: AbraSpacing.sm),
                      child: Wrap(
                        spacing: AbraSpacing.sm,
                        runSpacing: AbraSpacing.sm,
                        children: <Widget>[
                          for (final suggestion in shownSuggestions)
                            ActionChip(
                              label: Text(suggestion),
                              onPressed: available && !_chat.busy ? () => _send(suggestion) : null,
                            ),
                        ],
                      ),
                    ),
                  for (final line in lines) ...<Widget>[
                    _Bubble(fromPerson: line.fromPerson, text: line.text, isError: line.isError),
                    if (!line.fromPerson && !line.streaming && _canSpeak)
                      Align(
                        alignment: Alignment.centerLeft,
                        child: IconButton(
                          tooltip: text.listenAgain,
                          visualDensity: VisualDensity.compact,
                          icon: const Icon(Icons.volume_up_outlined, size: 18),
                          onPressed: () => _say(line),
                        ),
                      ),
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
                              line.feedback == 'DOWN'
                                  ? Icons.thumb_down
                                  : Icons.thumb_down_alt_outlined,
                              size: 16,
                            ),
                            onPressed: () => _chat.rate(line.turnId!, 'DOWN'),
                          ),
                        ],
                      ),
                  ],
                  if (_chat.busy && !_chat.writing)
                    Padding(
                      padding: const EdgeInsets.all(AbraSpacing.sm),
                      child: Row(
                        children: <Widget>[
                          const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          ),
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
                if (_canListen) ...<Widget>[
                  if (_canSpeak) ...<Widget>[
                    SizedBox(
                      width: 56,
                      height: 56,
                      child: IconButton.outlined(
                        key: const Key('assistant-hands-free'),
                        tooltip: text.handsFree,
                        iconSize: 28,
                        isSelected: _handsFree,
                        icon: const Icon(Icons.record_voice_over_outlined),
                        selectedIcon: const Icon(Icons.record_voice_over),
                        onPressed: available ? _toggleHandsFree : null,
                      ),
                    ),
                    const SizedBox(width: AbraSpacing.sm),
                  ],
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
                    // Re-checks the emergency words while typing
                    onChanged: (_) => setState(() {}),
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
        child: fromPerson || isError
            ? SelectableText(text, style: TextStyle(color: foreground, height: 1.35))
            : SelectableText.rich(
                TextSpan(children: assistantReplySpans(text)),
                style: TextStyle(color: foreground, height: 1.35),
              ),
      ),
    );
  }
}

/// A reply line made readable: "# " heading marks dropped, "- " / "* " list
/// items shown as "• ". The model writes a little markdown; the bubble shows
/// only plain text, so these marks would otherwise show as they are.
String _assistantLine(String line) {
  final heading = RegExp(r'^\s{0,3}#{1,6}\s+').firstMatch(line);
  if (heading != null) return line.substring(heading.end);
  final bullet = RegExp(r'^(\s*)[-*]\s+').firstMatch(line);
  if (bullet != null) return '${bullet.group(1)}• ${line.substring(bullet.end)}';
  return line;
}

/// The assistant's reply as text spans: `**bold**` (and `__bold__`) shown in
/// bold without the stars, headings and list marks tidied (see
/// [_assistantLine]). An unclosed `**` (an answer still streaming in) is
/// left out rather than shown.
List<TextSpan> assistantReplySpans(String text) {
  final spans = <TextSpan>[];
  final lines = text.split('\n').map(_assistantLine).join('\n');
  final bold = RegExp(r'\*\*(.+?)\*\*|__(.+?)__', dotAll: true);
  var at = 0;
  for (final match in bold.allMatches(lines)) {
    if (match.start > at) spans.add(TextSpan(text: lines.substring(at, match.start).replaceAll('**', '')));
    spans.add(TextSpan(
      text: match.group(1) ?? match.group(2),
      style: const TextStyle(fontWeight: FontWeight.w600),
    ));
    at = match.end;
  }
  if (at < lines.length) spans.add(TextSpan(text: lines.substring(at).replaceAll('**', '')));
  return spans;
}

/// The reply as plain words, for reading aloud: no stars, heading or list marks.
String assistantPlainReply(String text) =>
    assistantReplySpans(text).map((span) => span.text ?? '').join();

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
                  child: Text(
                    proposal.description,
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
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
