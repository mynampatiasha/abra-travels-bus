import 'dart:async';

import 'package:flutter/material.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';

import '../abra_brand.dart';
import '../abra_motion.dart';
import 'abra_welcome_background.dart';

/// One of the person's own numbers on the "welcome back" screen, read from
/// the server. The app supplies the translated [label].
@immutable
class AbraWelcomeStat {
  const AbraWelcomeStat({
    required this.label,
    required this.value,
    required this.icon,
  });

  final String label;
  final num value;
  final IconData icon;
}

/// Reads the numbers for the "welcome back" screen, labelled with [l10n]. A
/// number that cannot be read is left out of the list, never replaced by a
/// guess.
typedef AbraWelcomeStatsLoader =
    Future<List<AbraWelcomeStat>> Function(AbraLocalizations l10n);

/// The short screen shown right after signing in: "Welcome back, Name"
/// and up to three of the person's own numbers, for [duration]; then
/// [onDone]. "Continue" ends it at once.
///
/// The numbers appear as soon as [loadStats] answers. If it fails, or has
/// not answered in time, the screen shows the greeting only: nothing is
/// made up. Motion is skipped when the device asks for reduced motion; the
/// screen still closes by itself.
class AbraWelcomeBackSplash extends StatefulWidget {
  const AbraWelcomeBackSplash({
    required this.loadStats,
    required this.onDone,
    this.name,
    this.duration = defaultDuration,
    super.key,
  });

  /// The person's name; "Welcome back" alone when it is empty.
  final String? name;
  final AbraWelcomeStatsLoader loadStats;
  final VoidCallback onDone;
  final Duration duration;

  static const Duration defaultDuration = Duration(milliseconds: 2600);

  /// At most this many numbers are shown.
  static const int maxStats = 3;

  @override
  State<AbraWelcomeBackSplash> createState() => _AbraWelcomeBackSplashState();
}

class _AbraWelcomeBackSplashState extends State<AbraWelcomeBackSplash>
    with SingleTickerProviderStateMixin {
  // The time the screen stays, also drawn as a thin bar at the bottom.
  late final AnimationController _time = AnimationController(
    vsync: this,
    duration: widget.duration,
  );
  List<AbraWelcomeStat> _stats = const <AbraWelcomeStat>[];
  bool _finished = false;

  @override
  void initState() {
    super.initState();
    _time
      ..addStatusListener((status) {
        if (status == AnimationStatus.completed) _finish();
      })
      ..forward();
  }

  bool _loading = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_loading) return;
    _loading = true;
    unawaited(_load(AbraLocalizations.of(context)));
  }

  Future<void> _load(AbraLocalizations l10n) async {
    try {
      final stats = await widget.loadStats(l10n);
      if (!mounted) return;
      setState(
        () => _stats = stats.take(AbraWelcomeBackSplash.maxStats).toList(),
      );
    } on Object {
      // The greeting alone: a number that cannot be read is not shown.
    }
  }

  void _finish() {
    if (_finished || !mounted) return;
    _finished = true;
    widget.onDone();
  }

  @override
  void dispose() {
    _time.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final textTheme = Theme.of(context).textTheme;
    final name = widget.name?.trim() ?? '';
    final greeting = name.isEmpty
        ? l10n.text(AbraStrings.introWelcomeBack)
        : l10n.text(AbraStrings.introWelcomeBackName, <String, Object?>{
            'name': name,
          });

    return Material(
      color: AbraColors.navy,
      child: AbraWelcomeBackground(
        child: SafeArea(
          child: Stack(
            children: <Widget>[
              Center(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(AbraSpacing.xl),
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 720),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        const AbraEntrance(child: AbraLogo(size: 72)),
                        const SizedBox(height: AbraSpacing.xl),
                        AbraEntrance(
                          index: 1,
                          child: Semantics(
                            header: true,
                            liveRegion: true,
                            child: Text(
                              greeting,
                              textAlign: TextAlign.center,
                              style: textTheme.headlineLarge?.copyWith(
                                color: AbraColors.white,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ),
                        ),
                        if (_stats.isNotEmpty) ...<Widget>[
                          const SizedBox(height: AbraSpacing.md),
                          AbraEntrance(
                            child: Text(
                              l10n.text(AbraStrings.introYourDay),
                              textAlign: TextAlign.center,
                              style: textTheme.titleMedium?.copyWith(
                                color: AbraColors.onNavyMuted,
                                fontWeight: FontWeight.w400,
                              ),
                            ),
                          ),
                          const SizedBox(height: AbraSpacing.xl),
                          Wrap(
                            alignment: WrapAlignment.center,
                            spacing: AbraSpacing.md,
                            runSpacing: AbraSpacing.md,
                            children: <Widget>[
                              for (var i = 0; i < _stats.length; i++)
                                AbraEntrance(
                                  index: i + 1,
                                  child: _StatTile(
                                    stat: _stats[i],
                                    value: l10n.formatters.number(
                                      _stats[i].value,
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        ],
                        const SizedBox(height: AbraSpacing.xxl),
                        TextButton(
                          style: TextButton.styleFrom(
                            foregroundColor: AbraColors.white,
                            minimumSize: const Size(
                              AbraSizes.minTouchTarget * 2,
                              AbraSizes.minTouchTarget,
                            ),
                          ),
                          onPressed: _finish,
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              Flexible(
                                child: Text(
                                  l10n.text(AbraStrings.commonContinue),
                                ),
                              ),
                              const SizedBox(width: AbraSpacing.sm),
                              const Icon(Icons.arrow_forward_rounded),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              Positioned(
                left: 0,
                right: 0,
                bottom: 0,
                child: ExcludeSemantics(
                  child: AnimatedBuilder(
                    animation: _time,
                    builder: (context, _) => LinearProgressIndicator(
                      value: _time.value,
                      minHeight: 3,
                      backgroundColor: Colors.transparent,
                      color: AbraColors.skyBlue,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _StatTile extends StatelessWidget {
  const _StatTile({required this.stat, required this.value});

  final AbraWelcomeStat stat;
  final String value;

  @override
  Widget build(BuildContext context) {
    final textTheme = Theme.of(context).textTheme;
    return Semantics(
      container: true,
      label: '$value ${stat.label}',
      child: ExcludeSemantics(
        child: ConstrainedBox(
          constraints: const BoxConstraints(minWidth: 160, maxWidth: 220),
          child: DecoratedBox(
            decoration: BoxDecoration(
              color: const Color(0x1AFFFFFF),
              borderRadius: AbraRadius.large,
              border: Border.all(color: AbraColors.navyDivider),
            ),
            child: Padding(
              padding: const EdgeInsets.all(AbraSpacing.lg),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Icon(stat.icon, color: AbraColors.skyBlue),
                  const SizedBox(height: AbraSpacing.sm),
                  Text(
                    value,
                    style: textTheme.headlineMedium?.copyWith(
                      color: AbraColors.white,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: AbraSpacing.xs),
                  Text(
                    stat.label,
                    textAlign: TextAlign.center,
                    style: textTheme.bodyMedium?.copyWith(
                      color: AbraColors.onNavyMuted,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// What a [AbraWelcomeBackHost] is asked to show.
class _WelcomeBackRequest {
  const _WelcomeBackRequest(this.name, this.loadStats);

  final String? name;
  final AbraWelcomeStatsLoader loadStats;
}

/// Opens the "welcome back" screen over the whole app. The app calls [show]
/// when someone has just signed in (not when a stored session is restored
/// at start-up).
class AbraWelcomeBackController extends ChangeNotifier {
  _WelcomeBackRequest? _request;

  /// True while the screen is shown.
  bool get isShowing => _request != null;

  void show({required AbraWelcomeStatsLoader loadStats, String? name}) {
    _request = _WelcomeBackRequest(name, loadStats);
    notifyListeners();
  }

  void dismiss() {
    if (_request == null) return;
    _request = null;
    notifyListeners();
  }
}

/// Lays the "welcome back" screen over [child] (the app's navigator) while
/// [controller] asks for it. Put it in `MaterialApp.builder`.
class AbraWelcomeBackHost extends StatelessWidget {
  const AbraWelcomeBackHost({
    required this.controller,
    required this.child,
    super.key,
  });

  final AbraWelcomeBackController controller;
  final Widget child;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: controller,
    builder: (context, _) {
      final request = controller._request;
      return Stack(
        fit: StackFit.expand,
        children: <Widget>[
          child,
          AnimatedSwitcher(
            duration: AbraMotion.isReduced(context)
                ? Duration.zero
                : AbraDurations.slow,
            child: request == null
                ? const SizedBox.shrink()
                : BlockSemantics(
                    key: ObjectKey(request),
                    child: AbraWelcomeBackSplash(
                      name: request.name,
                      loadStats: request.loadStats,
                      onDone: controller.dismiss,
                    ),
                  ),
          ),
        ],
      );
    },
  );
}
