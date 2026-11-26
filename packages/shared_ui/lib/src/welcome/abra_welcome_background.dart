import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:shared_theme/shared_theme.dart';

import '../abra_motion.dart';

/// The dark navy background of the welcome page and the "welcome back"
/// screen: a soft mesh of brand blues that drifts slowly. Decorative only.
/// When the device asks for reduced motion it stands still.
class AbraWelcomeBackground extends StatefulWidget {
  const AbraWelcomeBackground({required this.child, super.key});

  final Widget child;

  /// One full drift of the mesh. It drifts once when it appears and then
  /// rests, so it never keeps the device busy.
  static const Duration period = Duration(seconds: 12);

  @override
  State<AbraWelcomeBackground> createState() => _AbraWelcomeBackgroundState();
}

class _AbraWelcomeBackgroundState extends State<AbraWelcomeBackground>
    with SingleTickerProviderStateMixin {
  late final AnimationController _drift = AnimationController(
    vsync: this,
    duration: AbraWelcomeBackground.period,
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (AbraMotion.isReduced(context)) {
      _drift.stop();
    } else if (_drift.isDismissed) {
      _drift.forward();
    }
  }

  @override
  void dispose() {
    _drift.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => DecoratedBox(
    decoration: const BoxDecoration(color: AbraColors.navy),
    child: CustomPaint(
      painter: _MeshPainter(_drift),
      child: widget.child,
    ),
  );
}

/// Three large, blurred brand-blue glows that move on slow circles.
class _MeshPainter extends CustomPainter {
  _MeshPainter(this.progress) : super(repaint: progress);

  final Animation<double> progress;

  static const List<(Color, double, double, double)> _glows =
      <(Color, double, double, double)>[
        // colour, centre x, centre y, radius (share of the longer side)
        (Color(0x661677C8), 0.15, 0.2, 0.65),
        (Color(0x4D36BDF5), 0.85, 0.75, 0.55),
        (Color(0x590B4EA2), 0.7, 0.1, 0.5),
      ];

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    final longer = math.max(size.width, size.height);
    final turn = progress.value * 2 * math.pi;
    for (var i = 0; i < _glows.length; i++) {
      final (color, x, y, radius) = _glows[i];
      final phase = turn + i * 2.1;
      final centre = Offset(
        size.width * x + math.cos(phase) * longer * 0.05,
        size.height * y + math.sin(phase) * longer * 0.05,
      );
      final r = longer * radius;
      canvas.drawCircle(
        centre,
        r,
        Paint()
          ..shader = RadialGradient(
            colors: <Color>[color, color.withValues(alpha: 0)],
          ).createShader(Rect.fromCircle(center: centre, radius: r)),
      );
    }
  }

  @override
  bool shouldRepaint(_MeshPainter oldDelegate) =>
      oldDelegate.progress != progress;
}
