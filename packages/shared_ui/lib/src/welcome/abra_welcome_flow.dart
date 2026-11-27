import 'package:flutter/material.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';

import '../abra_brand.dart';
import '../abra_motion.dart';
import 'abra_welcome_background.dart';

/// Accent colours of the tour steps. Decorative only (an icon, its glow and
/// the tick marks): every one reaches at least 4.5:1 on [AbraColors.navy],
/// and the words of a step are always white.
abstract final class AbraTourAccents {
  static const sky = AbraColors.skyBlue;
  static const mint = Color(0xFF4FD1C5);
  static const amber = Color(0xFFF6B44B);
  static const violet = Color(0xFFA89BFF);
  static const coral = Color(0xFFFF8F80);

  /// In the order the steps usually take.
  static const List<Color> sequence = <Color>[sky, mint, amber, violet, coral];
}

/// One step of the tour. Every text is already translated by the app.
@immutable
class AbraTourStep {
  const AbraTourStep({
    required this.icon,
    this.imageAsset,
    this.imagePackage,
    required this.accent,
    required this.title,
    required this.tagline,
    required this.description,
    required this.points,
  });

  final IconData icon;
  final String? imageAsset;
  final String? imagePackage;
  final Color accent;
  final String title;

  /// A few words under the icon, in the accent colour.
  final String tagline;

  /// About two lines.
  final String description;

  /// Three short points, each shown with a tick.
  final List<String> points;
}

/// The welcome page every Abra Travels app shows to a person who is not
/// signed in, followed by a short tour of the app.
///
/// The page: a dark navy surface with a slowly drifting mesh, the [headline]
/// (usually three lines), one [supporting] line and two buttons, "Take the
/// tour" and "Sign in". Wider than 800 pixels it has two columns: the words
/// on one side and the list of tour steps on the other.
///
/// The tour: one [AbraTourStep] at a time, with Next and Back, Skip at the
/// top and the step dots at the bottom. The last step's main button signs
/// in ([onSignIn]).
///
/// All motion is skipped when the device asks for reduced motion. The
/// widget holds no business rules: the app supplies the words and decides
/// what signing in, skipping and browsing do.
class AbraWelcomeFlow extends StatefulWidget {
  const AbraWelcomeFlow({
    required this.appName,
    required this.headline,
    required this.supporting,
    required this.steps,
    required this.onSignIn,
    this.heroImageAsset,
    this.heroImagePackage,
    this.caption,
    this.onSkip,
    this.browseLabel,
    this.onBrowse,
    this.phoneFirst = false,
    super.key,
  }) : assert(steps.length > 0, 'The tour needs at least one step');

  final String appName;

  /// Optional hero image on the first welcome landing page. Defaults to
  /// the official Abra emblem ('assets/abra_logo.png' from 'shared_ui').
  final String? heroImageAsset;
  final String? heroImagePackage;

  /// Shown next to the logo, under [appName].
  final String? caption;

  /// The big headline, one entry per line.
  final List<String> headline;
  final String supporting;
  final List<AbraTourStep> steps;

  /// "Sign in" on the welcome page and on the last step of the tour.
  final VoidCallback onSignIn;

  /// "Skip" in the tour. Signs in when not given.
  final VoidCallback? onSkip;

  /// An optional quiet third action on the welcome page, for apps that can
  /// be used without an account (for example "Look around first").
  final String? browseLabel;
  final VoidCallback? onBrowse;

  /// Always the stacked phone layout, even on wide screens.
  final bool phoneFirst;

  /// Above this width the welcome page has two columns.
  static const double wideFrom = 800;

  /// How long the welcome page takes to fade and slide in.
  static const Duration entrance = Duration(milliseconds: 900);

  /// How long one step of the tour takes to replace the other.
  static const Duration stepChange = Duration(milliseconds: 350);

  @override
  State<AbraWelcomeFlow> createState() => _AbraWelcomeFlowState();
}

class _AbraWelcomeFlowState extends State<AbraWelcomeFlow> {
  /// Null on the welcome page, otherwise the index of the tour step.
  int? _step;

  /// 1 when moving forward, -1 when going back: the side new content slides
  /// in from.
  int _direction = 1;

  void _show(int? step) => setState(() {
    final from = _step ?? -1;
    final to = step ?? -1;
    _direction = to >= from ? 1 : -1;
    _step = step;
  });

  @override
  Widget build(BuildContext context) {
    final reduced = AbraMotion.isReduced(context);
    final step = _step;
    final Widget page = step == null
        ? _WelcomePage(
            key: const ValueKey<String>('welcome'),
            widget: widget,
            onTour: (index) => _show(index),
          )
        : _TourPage(
            key: ValueKey<int>(step),
            steps: widget.steps,
            index: step,
            phoneFirst: widget.phoneFirst,
            onBack: () => _show(step == 0 ? null : step - 1),
            onNext: step == widget.steps.length - 1
                ? widget.onSignIn
                : () => _show(step + 1),
            onSkip: widget.onSkip ?? widget.onSignIn,
          );

    return Scaffold(
      backgroundColor: AbraColors.navy,
      body: AbraWelcomeBackground(
        child: SafeArea(
          child: AnimatedSwitcher(
            duration: reduced ? Duration.zero : AbraWelcomeFlow.stepChange,
            switchInCurve: AbraMotion.enter,
            switchOutCurve: Curves.easeIn,
            transitionBuilder: (child, animation) {
              final incoming = child.key == page.key;
              final offset = Tween<Offset>(
                begin: Offset(0.06 * _direction * (incoming ? 1 : -1), 0),
                end: Offset.zero,
              ).animate(animation);
              return FadeTransition(
                opacity: animation,
                child: SlideTransition(position: offset, child: child),
              );
            },
            child: page,
          ),
        ),
      ),
    );
  }
}

/// Fades and slides its child in once, over [AbraWelcomeFlow.entrance].
class _Entrance extends StatefulWidget {
  const _Entrance({required this.child});

  final Widget child;

  @override
  State<_Entrance> createState() => _EntranceState();
}

class _EntranceState extends State<_Entrance>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: AbraWelcomeFlow.entrance,
  );
  late final Animation<double> _fade = CurvedAnimation(
    parent: _controller,
    curve: AbraMotion.enter,
  );
  late final Animation<Offset> _slide = Tween<Offset>(
    begin: const Offset(0, 0.04),
    end: Offset.zero,
  ).animate(_fade);
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    if (AbraMotion.isReduced(context)) {
      _controller.value = 1;
    } else {
      _controller.forward();
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => FadeTransition(
    opacity: _fade,
    child: SlideTransition(position: _slide, child: widget.child),
  );
}

class _WelcomePage extends StatelessWidget {
  const _WelcomePage({required this.widget, required this.onTour, super.key});

  final AbraWelcomeFlow widget;
  final ValueChanged<int> onTour;

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final textTheme = Theme.of(context).textTheme;

    Widget words({required bool wide}) => Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Center(
          child: _HeroEmblem(
            imageAsset: widget.heroImageAsset,
            imagePackage: widget.heroImagePackage,
            size: wide ? 190 : 160,
          ),
        ),
        SizedBox(height: wide ? AbraSpacing.xxl : AbraSpacing.xl),
        AbraBrandMark(name: widget.appName, caption: widget.caption),
        SizedBox(height: wide ? AbraSpacing.xxxl : AbraSpacing.xxl),
        Semantics(
          header: true,
          child: Text(
            widget.headline.join('\n'),
            style: (wide ? textTheme.displaySmall : textTheme.headlineLarge)
                ?.copyWith(
                  color: AbraColors.white,
                  fontWeight: FontWeight.w800,
                  height: 1.12,
                ),
          ),
        ),
        const SizedBox(height: AbraSpacing.lg),
        Text(
          widget.supporting,
          style: textTheme.titleMedium?.copyWith(
            color: AbraColors.onNavyMuted,
            fontWeight: FontWeight.w400,
            height: 1.4,
          ),
        ),
        SizedBox(height: wide ? AbraSpacing.xxxl : AbraSpacing.xxl),
        _WelcomeButtons(
          widget: widget,
          onTour: () => onTour(0),
          sideBySide: wide,
        ),
        if (widget.browseLabel != null && widget.onBrowse != null) ...<Widget>[
          const SizedBox(height: AbraSpacing.sm),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton(
              style: TextButton.styleFrom(
                foregroundColor: AbraColors.white,
                minimumSize: const Size(
                  AbraSizes.minTouchTarget,
                  AbraSizes.minTouchTarget,
                ),
                textStyle: textTheme.bodyLarge?.copyWith(
                  decoration: TextDecoration.underline,
                  decorationColor: AbraColors.white,
                ),
              ),
              onPressed: widget.onBrowse,
              child: Text(widget.browseLabel!),
            ),
          ),
        ],
      ],
    );

    return LayoutBuilder(
      builder: (context, constraints) {
        final wide =
            !widget.phoneFirst &&
            constraints.maxWidth > AbraWelcomeFlow.wideFrom;
        if (!wide) {
          return Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(
                horizontal: AbraSpacing.xl,
                vertical: AbraSpacing.xxl,
              ),
              child: ConstrainedBox(
                constraints: const BoxConstraints(
                  maxWidth: AbraSizes.maxFormWidth,
                ),
                child: _Entrance(child: words(wide: false)),
              ),
            ),
          );
        }
        return Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(AbraSpacing.xxxl),
            child: ConstrainedBox(
              constraints: const BoxConstraints(
                maxWidth: AbraSizes.maxContentWidth,
              ),
              child: _Entrance(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: <Widget>[
                    Expanded(flex: 6, child: words(wide: true)),
                    const SizedBox(width: AbraSpacing.xxxl),
                    Expanded(
                      flex: 5,
                      child: _StepList(
                        title: l10n.text(AbraStrings.introTourLabel),
                        steps: widget.steps,
                        onOpen: onTour,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}

class _WelcomeButtons extends StatelessWidget {
  const _WelcomeButtons({
    required this.widget,
    required this.onTour,
    required this.sideBySide,
  });

  final AbraWelcomeFlow widget;
  final VoidCallback onTour;
  final bool sideBySide;

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final tour = _MainButton(
      label: l10n.text(AbraStrings.introTakeTour),
      icon: Icons.arrow_forward_rounded,
      onPressed: onTour,
    );
    final signIn = _OutlineButton(
      label: l10n.text(AbraStrings.commonSignIn),
      icon: Icons.login_rounded,
      onPressed: widget.onSignIn,
    );
    if (sideBySide) {
      return Wrap(
        spacing: AbraSpacing.md,
        runSpacing: AbraSpacing.md,
        children: <Widget>[tour, signIn],
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        tour,
        const SizedBox(height: AbraSpacing.md),
        signIn,
      ],
    );
  }
}

/// On the wide welcome page: every step of the tour, each one opening the
/// tour at that step.
class _StepList extends StatelessWidget {
  const _StepList({
    required this.title,
    required this.steps,
    required this.onOpen,
  });

  final String title;
  final List<AbraTourStep> steps;
  final ValueChanged<int> onOpen;

  @override
  Widget build(BuildContext context) {
    final textTheme = Theme.of(context).textTheme;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: const Color(0x14FFFFFF),
        borderRadius: AbraRadius.extraLarge,
        border: Border.all(color: AbraColors.navyDivider),
      ),
      child: Padding(
        padding: const EdgeInsets.all(AbraSpacing.xl),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Semantics(
              header: true,
              child: Text(
                title,
                style: textTheme.titleMedium?.copyWith(
                  color: AbraColors.white,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
            const SizedBox(height: AbraSpacing.md),
            for (var i = 0; i < steps.length; i++)
              InkWell(
                borderRadius: AbraRadius.medium,
                onTap: () => onOpen(i),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(
                    minHeight: AbraSizes.minTouchTarget + AbraSpacing.sm,
                  ),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      vertical: AbraSpacing.sm,
                      horizontal: AbraSpacing.xs,
                    ),
                    child: Row(
                      children: <Widget>[
                        ExcludeSemantics(
                          child: DecoratedBox(
                            decoration: BoxDecoration(
                              color: steps[i].accent.withValues(alpha: 0.16),
                              shape: BoxShape.circle,
                            ),
                            child: Padding(
                              padding: const EdgeInsets.all(AbraSpacing.sm),
                              child: Icon(
                                steps[i].icon,
                                color: steps[i].accent,
                                size: AbraSizes.icon,
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: AbraSpacing.md),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              Text(
                                steps[i].title,
                                style: textTheme.titleSmall?.copyWith(
                                  color: AbraColors.white,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              Text(
                                steps[i].tagline,
                                style: textTheme.bodySmall?.copyWith(
                                  color: AbraColors.onNavyMuted,
                                ),
                              ),
                            ],
                          ),
                        ),
                        const ExcludeSemantics(
                          child: Icon(
                            Icons.chevron_right_rounded,
                            color: AbraColors.onNavyMuted,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _TourPage extends StatelessWidget {
  const _TourPage({
    required this.steps,
    required this.index,
    required this.phoneFirst,
    required this.onBack,
    required this.onNext,
    required this.onSkip,
    super.key,
  });

  final List<AbraTourStep> steps;
  final int index;
  final bool phoneFirst;
  final VoidCallback onBack;
  final VoidCallback onNext;
  final VoidCallback onSkip;

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final textTheme = Theme.of(context).textTheme;
    final step = steps[index];
    final isLast = index == steps.length - 1;
    final stepOf = l10n.text(AbraStrings.introStepOf, <String, Object?>{
      'current': index + 1,
      'total': steps.length,
    });

    final body = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Center(
          child: step.imageAsset != null
              ? ClipRRect(
                  borderRadius: BorderRadius.circular(AbraRadius.lg),
                  child: Image.asset(
                    step.imageAsset!,
                    package: step.imagePackage,
                    height: 220,
                    fit: BoxFit.contain,
                    errorBuilder: (context, _, _) =>
                        _PulsingIcon(icon: step.icon, accent: step.accent),
                  ),
                )
              : _PulsingIcon(icon: step.icon, accent: step.accent),
        ),
        const SizedBox(height: AbraSpacing.xxl),
        Text(
          step.tagline,
          style: textTheme.titleSmall?.copyWith(
            color: step.accent,
            fontWeight: FontWeight.w700,
            letterSpacing: 0.3,
          ),
        ),
        const SizedBox(height: AbraSpacing.sm),
        Semantics(
          header: true,
          child: Text(
            step.title,
            style: textTheme.headlineMedium?.copyWith(
              color: AbraColors.white,
              fontWeight: FontWeight.w800,
              height: 1.15,
            ),
          ),
        ),
        const SizedBox(height: AbraSpacing.md),
        Text(
          step.description,
          style: textTheme.bodyLarge?.copyWith(
            color: AbraColors.onNavyMuted,
            height: 1.45,
          ),
        ),
        const SizedBox(height: AbraSpacing.xl),
        for (final point in step.points)
          Padding(
            padding: const EdgeInsets.only(bottom: AbraSpacing.md),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                ExcludeSemantics(
                  child: Icon(
                    Icons.check_circle_rounded,
                    color: step.accent,
                    size: AbraSizes.icon,
                  ),
                ),
                const SizedBox(width: AbraSpacing.md),
                Expanded(
                  child: Text(
                    point,
                    style: textTheme.bodyLarge?.copyWith(
                      color: AbraColors.white,
                    ),
                  ),
                ),
              ],
            ),
          ),
      ],
    );

    return Column(
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.fromLTRB(
            AbraSpacing.lg,
            AbraSpacing.sm,
            AbraSpacing.sm,
            0,
          ),
          child: Row(
            children: <Widget>[
              const AbraLogo(size: 32),
              const SizedBox(width: AbraSpacing.md),
              Expanded(
                child: Semantics(
                  liveRegion: true,
                  label: stepOf,
                  child: ExcludeSemantics(
                    child: Text(
                      stepOf,
                      style: textTheme.labelLarge?.copyWith(
                        color: AbraColors.onNavyMuted,
                      ),
                    ),
                  ),
                ),
              ),
              TextButton(
                style: TextButton.styleFrom(
                  foregroundColor: AbraColors.white,
                  minimumSize: const Size(
                    AbraSizes.minTouchTarget,
                    AbraSizes.minTouchTarget,
                  ),
                ),
                onPressed: onSkip,
                child: Text(l10n.text(AbraStrings.introSkip)),
              ),
            ],
          ),
        ),
        Expanded(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(
                horizontal: AbraSpacing.xl,
                vertical: AbraSpacing.lg,
              ),
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  maxWidth: phoneFirst ? AbraSizes.maxFormWidth : 560,
                ),
                child: body,
              ),
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(
            AbraSpacing.xl,
            AbraSpacing.sm,
            AbraSpacing.xl,
            AbraSpacing.lg,
          ),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 560),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                ExcludeSemantics(
                  child: _StepDots(
                    count: steps.length,
                    index: index,
                    accent: step.accent,
                  ),
                ),
                const SizedBox(height: AbraSpacing.lg),
                Row(
                  children: <Widget>[
                    Expanded(
                      child: _OutlineButton(
                        label: l10n.text(AbraStrings.commonBack),
                        icon: Icons.arrow_back_rounded,
                        onPressed: onBack,
                      ),
                    ),
                    const SizedBox(width: AbraSpacing.md),
                    Expanded(
                      child: _MainButton(
                        label: l10n.text(
                          isLast
                              ? AbraStrings.commonSignIn
                              : AbraStrings.introNext,
                        ),
                        icon: isLast
                            ? Icons.login_rounded
                            : Icons.arrow_forward_rounded,
                        onPressed: onNext,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _StepDots extends StatelessWidget {
  const _StepDots({
    required this.count,
    required this.index,
    required this.accent,
  });

  final int count;
  final int index;
  final Color accent;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisAlignment: MainAxisAlignment.center,
    children: <Widget>[
      for (var dot = 0; dot < count; dot++)
        AnimatedContainer(
          duration: AbraMotion.isReduced(context)
              ? Duration.zero
              : AbraDurations.normal,
          margin: const EdgeInsets.symmetric(horizontal: AbraSpacing.xs),
          height: 8,
          width: dot == index ? 28 : 8,
          decoration: BoxDecoration(
            color: dot == index ? accent : const Color(0x40FFFFFF),
            borderRadius: const BorderRadius.all(
              Radius.circular(AbraRadius.pill),
            ),
          ),
        ),
    ],
  );
}

/// The symbol of a step on a soft glow of its accent colour. It breathes
/// gently a few times when the step appears, then rests; it stays still
/// when motion is reduced.
class _PulsingIcon extends StatefulWidget {
  const _PulsingIcon({required this.icon, required this.accent});

  final IconData icon;
  final Color accent;

  /// Number of breaths before it rests.
  static const int pulses = 3;
  static const Duration pulse = Duration(milliseconds: 1400);

  @override
  State<_PulsingIcon> createState() => _PulsingIconState();
}

class _PulsingIconState extends State<_PulsingIcon>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: _PulsingIcon.pulse,
  );
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    if (!AbraMotion.isReduced(context)) _breathe(_PulsingIcon.pulses);
  }

  Future<void> _breathe(int times) async {
    for (var i = 0; i < times && mounted; i++) {
      await _controller.forward(from: 0).orCancel.catchError((Object _) {});
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: AnimatedBuilder(
      animation: _controller,
      builder: (context, child) {
        // 0 → 1 → 0 over one breath.
        final t = Curves.easeInOut.transform(
          1 - (2 * _controller.value - 1).abs(),
        );
        return Transform.scale(
          scale: 1 + 0.06 * t,
          child: DecoratedBox(
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              gradient: RadialGradient(
                colors: <Color>[
                  widget.accent.withValues(alpha: 0.22 + 0.1 * t),
                  widget.accent.withValues(alpha: 0.04),
                ],
              ),
              boxShadow: <BoxShadow>[
                BoxShadow(
                  color: widget.accent.withValues(alpha: 0.3 * t),
                  blurRadius: 36,
                ),
              ],
            ),
            child: child,
          ),
        );
      },
      child: Padding(
        padding: const EdgeInsets.all(AbraSpacing.xl),
        child: DecoratedBox(
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            border: Border.all(
              color: widget.accent.withValues(alpha: 0.6),
              width: 1.5,
            ),
          ),
          child: Padding(
            padding: const EdgeInsets.all(AbraSpacing.lg),
            child: Icon(widget.icon, size: 52, color: widget.accent),
          ),
        ),
      ),
    ),
  );
}

/// The main action on navy: the bright action gradient, white words that
/// may wrap onto a second line when the text is large.
class _MainButton extends StatelessWidget {
  const _MainButton({
    required this.label,
    required this.icon,
    required this.onPressed,
  });

  final String label;
  final IconData icon;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => DecoratedBox(
    decoration: const BoxDecoration(
      gradient: LinearGradient(
        colors: <Color>[AbraColors.blue, AbraColors.deepBlue],
      ),
      borderRadius: AbraRadius.medium,
      boxShadow: AbraShadows.raised,
    ),
    child: FilledButton(
      style: FilledButton.styleFrom(
        backgroundColor: Colors.transparent,
        foregroundColor: AbraColors.white,
        shadowColor: Colors.transparent,
        minimumSize: const Size(
          AbraSizes.minTouchTarget * 3,
          AbraSizes.minTouchTarget + AbraSpacing.xs,
        ),
        padding: const EdgeInsets.symmetric(
          horizontal: AbraSpacing.xl,
          vertical: AbraSpacing.md,
        ),
      ),
      onPressed: onPressed,
      child: _ButtonContent(label: label, icon: icon, iconAfter: true),
    ),
  );
}

/// The second action on navy: a white outline.
class _OutlineButton extends StatelessWidget {
  const _OutlineButton({
    required this.label,
    required this.icon,
    required this.onPressed,
  });

  final String label;
  final IconData icon;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => OutlinedButton(
    style: OutlinedButton.styleFrom(
      foregroundColor: AbraColors.white,
      side: const BorderSide(color: Color(0x99FFFFFF), width: 1.5),
      shape: const RoundedRectangleBorder(borderRadius: AbraRadius.medium),
      minimumSize: const Size(
        AbraSizes.minTouchTarget * 3,
        AbraSizes.minTouchTarget + AbraSpacing.xs,
      ),
      padding: const EdgeInsets.symmetric(
        horizontal: AbraSpacing.xl,
        vertical: AbraSpacing.md,
      ),
    ),
    onPressed: onPressed,
    child: _ButtonContent(label: label, icon: icon, iconAfter: false),
  );
}

class _ButtonContent extends StatelessWidget {
  const _ButtonContent({
    required this.label,
    required this.icon,
    required this.iconAfter,
  });

  final String label;
  final IconData icon;
  final bool iconAfter;

  @override
  Widget build(BuildContext context) {
    final glyph = Icon(icon, size: AbraSizes.iconSmall + AbraSpacing.xs);
    final text = Flexible(
      child: Text(
        label,
        textAlign: TextAlign.center,
        maxLines: 2,
        overflow: TextOverflow.ellipsis,
        style: const TextStyle(fontWeight: FontWeight.w700),
      ),
    );
    return Row(
      mainAxisSize: MainAxisSize.min,
      mainAxisAlignment: MainAxisAlignment.center,
      children: iconAfter
          ? <Widget>[text, const SizedBox(width: AbraSpacing.sm), glyph]
          : <Widget>[glyph, const SizedBox(width: AbraSpacing.sm), text],
    );
  }
}

/// The official Abra brand emblem on the landing page:
/// Performs a calm micro-breathing pulse (1.0 to 1.018 scale) with soft dual glow,
/// resting automatically when reduced motion is requested.
class _HeroEmblem extends StatefulWidget {
  const _HeroEmblem({
    this.imageAsset,
    this.imagePackage,
    this.size = 190,
  });

  final String? imageAsset;
  final String? imagePackage;
  final double size;

  static const int pulses = 4;
  static const Duration pulse = Duration(milliseconds: 3400);

  @override
  State<_HeroEmblem> createState() => _HeroEmblemState();
}

class _HeroEmblemState extends State<_HeroEmblem>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: _HeroEmblem.pulse,
  );
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    if (!AbraMotion.isReduced(context)) _breathe(_HeroEmblem.pulses);
  }

  Future<void> _breathe(int times) async {
    for (var i = 0; i < times && mounted; i++) {
      await _controller.forward(from: 0).orCancel.catchError((Object _) {});
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final asset = widget.imageAsset ?? 'assets/abra_logo.png';
    final package = widget.imagePackage ?? 'shared_ui';

    return ExcludeSemantics(
      child: AnimatedBuilder(
        animation: _controller,
        builder: (context, child) {
          final t = Curves.easeInOut.transform(
            1 - (2 * _controller.value - 1).abs(),
          );
          return Transform.scale(
            scale: 1 + 0.018 * t,
            child: Container(
              width: widget.size,
              height: widget.size,
              decoration: BoxDecoration(
                boxShadow: [
                  BoxShadow(
                    color: const Color(0x2636BDF5).withValues(alpha: 0.15 + 0.1 * t),
                    blurRadius: 14 + 6 * t,
                    spreadRadius: 2,
                  ),
                  BoxShadow(
                    color: const Color(0x330A2A66),
                    blurRadius: 20 + 6 * t,
                    spreadRadius: 3,
                  ),
                ],
              ),
              child: child,
            ),
          );
        },
        child: Image.asset(
          asset,
          package: package,
          width: widget.size,
          height: widget.size,
          fit: BoxFit.contain,
          errorBuilder: (context, error, stackTrace) =>
              const AbraLogo(size: 80),
        ),
      ),
    );
  }
}
