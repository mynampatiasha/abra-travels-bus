import 'dart:async';
import 'dart:convert';

/// One server-sent event (`event:` and `data:` lines, ended by a blank line).
class ServerSentEvent {
  const ServerSentEvent(this.event, this.data);

  /// `message` when the server named none.
  final String event;
  final String data;

  /// [data] as JSON, or null when it is not JSON.
  Object? get json {
    try {
      return jsonDecode(data);
    } on FormatException {
      return null;
    }
  }
}

/// Reads server-sent events from a body that arrives in pieces (a piece may
/// end in the middle of a line or of a letter): each event is handed on as
/// soon as its blank line has arrived. Comment lines (`:`) are skipped.
Stream<ServerSentEvent> parseServerSentEvents(Stream<List<int>> bytes) async* {
  var event = 'message';
  final data = <String>[];
  // bind, not transform: a body that is really a Stream<Uint8List> (Dio) would fail transform's
  // runtime type check
  await for (final rawLine in const LineSplitter().bind(utf8.decoder.bind(bytes))) {
    final line = rawLine.endsWith('\r') ? rawLine.substring(0, rawLine.length - 1) : rawLine;
    if (line.isEmpty) {
      if (data.isNotEmpty) yield ServerSentEvent(event, data.join('\n'));
      event = 'message';
      data.clear();
      continue;
    }
    if (line.startsWith(':')) continue;
    final colon = line.indexOf(':');
    final field = colon < 0 ? line : line.substring(0, colon);
    var value = colon < 0 ? '' : line.substring(colon + 1);
    if (value.startsWith(' ')) value = value.substring(1);
    if (field == 'event') event = value;
    if (field == 'data') data.add(value);
  }
  // A last event without its blank line still counts
  if (data.isNotEmpty) yield ServerSentEvent(event, data.join('\n'));
}
