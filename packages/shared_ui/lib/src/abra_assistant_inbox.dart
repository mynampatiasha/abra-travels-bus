part of 'abra_assistant.dart';

// The assistant's inbox: short messages written by the server from events
// (bus late, seats cancelled, refund moved; for operators a trip without a
// driver), never by a model. `GET /assistant/inbox`, `POST
// /assistant/inbox/:id/read`.

/// One inbox message.
@immutable
class AssistantInboxItem {
  const AssistantInboxItem({
    required this.id,
    required this.kind,
    required this.text,
    required this.read,
    this.suggestion,
    this.tripId,
    this.bookingId,
    this.createdAt,
  });

  /// Reads one item of the `items` list of `GET /assistant/inbox`.
  factory AssistantInboxItem.fromJson(Map<Object?, Object?> json) {
    String? text(String key) {
      final value = json[key];
      return value is String && value.isNotEmpty ? value : null;
    }

    return AssistantInboxItem(
      id: text('id') ?? '',
      kind: text('kind') ?? '',
      text: text('text') ?? '',
      read: json['read'] == true,
      suggestion: text('suggestion'),
      tripId: text('tripId'),
      bookingId: text('bookingId'),
      createdAt: DateTime.tryParse(text('createdAt') ?? ''),
    );
  }

  final String id;

  /// TRIP_DELAYED, BOOKING_CANCELLED, REFUND_UPDATED or TRIP_WITHOUT_DRIVER.
  final String kind;
  final String text;
  final bool read;

  /// A question the person can ask next ("Where is my bus?").
  final String? suggestion;

  /// What a tap opens: the trip or the booking the message is about.
  final String? tripId;
  final String? bookingId;
  final DateTime? createdAt;

  AssistantInboxItem markedRead() => AssistantInboxItem(
    id: id,
    kind: kind,
    text: text,
    read: true,
    suggestion: suggestion,
    tripId: tripId,
    bookingId: bookingId,
    createdAt: createdAt,
  );
}

/// The newest messages and how many are not read yet.
@immutable
class AssistantInbox {
  const AssistantInbox({this.unread = 0, this.items = const <AssistantInboxItem>[]});

  factory AssistantInbox.fromJson(Object? data) {
    final map = data is Map ? data : const <Object?, Object?>{};
    final items = (map['items'] is List ? map['items'] as List : const <Object?>[])
        .whereType<Map<Object?, Object?>>()
        .map(AssistantInboxItem.fromJson)
        .where((item) => item.id.isNotEmpty)
        .toList();
    final unread = map['unread'];
    return AssistantInbox(
      unread: unread is int ? unread : items.where((item) => !item.read).length,
      items: items,
    );
  }

  static const AssistantInbox empty = AssistantInbox();

  final int unread;
  final List<AssistantInboxItem> items;

  /// The same inbox with one message read (shown at once, before the server answers).
  AssistantInbox markRead(String id) {
    final wasUnread = items.any((item) => item.id == id && !item.read);
    return AssistantInbox(
      unread: wasUnread && unread > 0 ? unread - 1 : unread,
      items: <AssistantInboxItem>[
        for (final item in items) item.id == id ? item.markedRead() : item,
      ],
    );
  }
}

/// The inbox button: an envelope with the number not read.
class AssistantInboxButton extends StatelessWidget {
  const AssistantInboxButton({
    super.key,
    required this.unread,
    required this.onPressed,
    this.tooltip = 'Messages',
    this.selected = false,
  });

  final int unread;
  final VoidCallback? onPressed;
  final String tooltip;
  final bool selected;

  @override
  Widget build(BuildContext context) {
    return IconButton(
      key: const Key('assistant-inbox'),
      tooltip: unread > 0 ? '$tooltip ($unread)' : tooltip,
      isSelected: selected,
      onPressed: onPressed,
      icon: Badge(
        key: const Key('assistant-inbox-badge'),
        isLabelVisible: unread > 0,
        label: Text(unread > 99 ? '99+' : '$unread'),
        child: Icon(selected ? Icons.mail : Icons.mail_outline),
      ),
    );
  }
}

/// The list of inbox messages. A tap marks the message read and opens what
/// it is about; "Ask" puts its question to the assistant.
class AssistantInboxList extends StatelessWidget {
  const AssistantInboxList({
    super.key,
    required this.inbox,
    required this.onOpen,
    this.onAsk,
    this.empty = 'No messages from the assistant yet.',
    this.ask = 'Ask',
    this.loading = false,
  });

  final AssistantInbox inbox;
  final ValueChanged<AssistantInboxItem> onOpen;
  final ValueChanged<String>? onAsk;
  final String empty;
  final String ask;
  final bool loading;

  static IconData iconOf(String kind) => switch (kind) {
    'TRIP_DELAYED' => Icons.schedule,
    'BOOKING_CANCELLED' => Icons.event_busy,
    'REFUND_UPDATED' => Icons.currency_rupee,
    'TRIP_WITHOUT_DRIVER' => Icons.person_off_outlined,
    _ => Icons.notifications_none,
  };

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    if (loading && inbox.items.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }
    if (inbox.items.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(AbraSpacing.lg),
          child: Text(empty, textAlign: TextAlign.center),
        ),
      );
    }
    return ListView.separated(
      padding: const EdgeInsets.symmetric(vertical: AbraSpacing.sm),
      itemCount: inbox.items.length,
      separatorBuilder: (_, _) => const Divider(height: 1),
      itemBuilder: (context, index) {
        final item = inbox.items[index];
        final suggestion = item.suggestion;
        return ListTile(
          key: Key('assistant-inbox-item-${item.id}'),
          leading: Icon(
            iconOf(item.kind),
            color: item.read ? scheme.onSurfaceVariant : scheme.primary,
          ),
          title: Text(
            item.text,
            style: TextStyle(fontWeight: item.read ? FontWeight.normal : FontWeight.w600),
          ),
          subtitle: suggestion != null && onAsk != null
              ? Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton.icon(
                    key: Key('assistant-inbox-ask-${item.id}'),
                    onPressed: () => onAsk!(suggestion),
                    icon: const Icon(Icons.auto_awesome, size: 16),
                    label: Text('$ask: $suggestion'),
                  ),
                )
              : null,
          trailing: item.read
              ? null
              : Icon(Icons.circle, size: 10, color: scheme.primary, semanticLabel: 'Not read'),
          onTap: () => onOpen(item),
        );
      },
    );
  }
}
