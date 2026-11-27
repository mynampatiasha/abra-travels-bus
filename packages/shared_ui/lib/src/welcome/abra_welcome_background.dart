import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../abra_motion.dart';

/// The dark luxury navy background of the welcome page:
/// Linear gradient at 160° (#0A2A66 -> #071A3F) with dual radial glows:
/// - Cyan glow (#36BDF5 at 15%) at 85% X, 10% Y (radius 45%)
/// - Navy glow (#0A2A66 at 20%) at 10% X, 80% Y (radius 50%)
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
    decoration: const BoxDecoration(
      gradient: LinearGradient(
        begin: Alignment(-0.35, -1.0),
        end: Alignment(0.35, 1.0),
        colors: <Color>[Color(0xFF0A2A66), Color(0xFF071A3F)],
      ),
    ),
    child: CustomPaint(
      painter: _MeshPainter(_drift),
      child: widget.child,
    ),
  );
}

/// Two brand glows matching exact Abra Luxury Navy background:
/// Radial glow at 85% 10% (#36BDF5 at 15%) and 10% 80% (#0A2A66 at 20%).
class _MeshPainter extends CustomPainter {
  _MeshPainter(this.progress) : super(repaint: progress);

  final Animation<double> progress;

  static const List<(Color, double, double, double)> _glows =
      <(Color, double, double, double)>[
        (Color(0x2636BDF5), 0.85, 0.10, 0.45),
        (Color(0x330A2A66), 0.10, 0.80, 0.50),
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
        size.width * x + math.cos(phase) * longer * 0.03,
        size.height * y + math.sin(phase) * longer * 0.03,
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
