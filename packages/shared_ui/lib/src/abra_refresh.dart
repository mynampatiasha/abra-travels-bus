import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';

/// The one refresh rule for every screen that shows server data.
///
/// Both ways to refresh a screen — the refresh icon in the top bar
/// ([AbraRefreshButton], or `AbraTopBar.onRefresh`) and pulling the list
/// down ([AbraPullToRefresh]) — go through [run], so on every screen:
///
/// - a refresh that is already running is joined, never started twice;
/// - it gives up after [timeout], so the spinner never turns forever;
/// - on failure the data on screen stays and a short message says
///   "Couldn't refresh. Please try again."; on success nothing is said.
abstract final class AbraRefresh {
  /// The longest a refresh may take before it counts as failed.
  static const Duration timeout = Duration(seconds: 15);

  static final Map<Object, Future<void>> _running = <Object, Future<void>>{};

  /// Whether a refresh with [key] is running now.
  static bool isRunning(Object key) => _running.containsKey(_RefreshKey(key));

  /// Runs [load] as a refresh of the screen [context] belongs to.
  ///
  /// [key] names what is refreshed (for example the providers of the
  /// screen; a [List] is compared item by item): while a refresh with an
  /// equal key runs, a new call returns that refresh instead of starting
  /// another. Without [key] every call is its own refresh.
  ///
  /// The returned future never fails.
  static Future<void> run(
    BuildContext context,
    FutureOr<void> Function() load, {
    Object? key,
  }) {
    final runKey = _RefreshKey(key ?? Object());
    final running = _running[runKey];
    if (running != null) return running;

    final refresh = _guarded(context, load);
    _running[runKey] = refresh;
    unawaited(refresh.whenComplete(() => _running.remove(runKey)));
    return refresh;
  }

  static Future<void> _guarded(
    BuildContext context,
    FutureOr<void> Function() load,
  ) async {
    try {
      await Future<void>.sync(load).timeout(timeout);
    } on Object catch (error) {
      debugPrint('Refresh failed: ${error.runtimeType}');
      // The person may have left the screen while it loaded.
      if (!context.mounted) return;
      final messenger = ScaffoldMessenger.maybeOf(context);
      if (messenger == null) return;
      messenger
        ..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(
            content: Text(
              AbraLocalizations.of(context).text(AbraStrings.commonRefreshFailed),
            ),
          ),
        );
    }
  }
}

/// A key compared by value; lists are compared item by item.
@immutable
final class _RefreshKey {
  const _RefreshKey(this.value);

  final Object value;

  @override
  bool operator ==(Object other) {
    if (other is! _RefreshKey) return false;
    final a = value;
    final b = other.value;
    if (a is List && b is List) return listEquals(a, b);
    return a == b;
  }

  @override
  int get hashCode {
    final v = value;
    return v is List ? Object.hashAll(v) : v.hashCode;
  }
}

/// The refresh icon for a top bar. While [onRefresh] runs the icon turns
/// into a small spinner and taps are ignored; the screen's data stays.
class AbraRefreshButton extends StatefulWidget {
  const AbraRefreshButton({
    required this.onRefresh,
    this.color = AbraColors.white,
    super.key,
  });

  /// Reloads the screen's data from the server.
  final FutureOr<void> Function() onRefresh;
  final Color color;

  @override
  State<AbraRefreshButton> createState() => _AbraRefreshButtonState();
}

class _AbraRefreshButtonState extends State<AbraRefreshButton> {
  bool _running = false;

  Future<void> _refresh() async {
    if (_running) return;
    setState(() => _running = true);
    try {
      await AbraRefresh.run(context, widget.onRefresh);
    } finally {
      if (mounted) setState(() => _running = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final label = AbraLocalizations.of(context).text(AbraStrings.commonRefresh);
    return IconButton(
      tooltip: label,
      onPressed: _running ? null : _refresh,
      icon: _running
          ? SizedBox.square(
              dimension: 20,
              child: CircularProgressIndicator(
                strokeWidth: 2,
                color: widget.color,
                semanticsLabel: label,
              ),
            )
          : Icon(Icons.refresh, size: 22, color: widget.color),
    );
  }
}

/// Pull-down-to-refresh around a screen's content, calling the same
/// refresh as the screen's [AbraRefreshButton].
///
/// [child] should be a scrollable (a list); when it is not — a column, a
/// card, a failure view — set [scrollable] to false and it is put in a
/// scroll view that can always be pulled, filling at least the screen.
class AbraPullToRefresh extends StatelessWidget {
  const AbraPullToRefresh({
    required this.onRefresh,
    required this.child,
    this.scrollable = true,
    super.key,
  });

  final FutureOr<void> Function() onRefresh;
  final Widget child;

  /// Whether [child] scrolls by itself.
  final bool scrollable;

  @override
  Widget build(BuildContext context) => RefreshIndicator(
    onRefresh: () => AbraRefresh.run(context, onRefresh),
    child: scrollable
        ? child
        : LayoutBuilder(
            builder: (context, constraints) => SingleChildScrollView(
              physics: const AlwaysScrollableScrollPhysics(),
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  minHeight: constraints.hasBoundedHeight
                      ? constraints.maxHeight
                      : 0,
                  minWidth: constraints.maxWidth,
                  maxWidth: constraints.maxWidth,
                ),
                child: child,
              ),
            ),
          ),
  );
}
