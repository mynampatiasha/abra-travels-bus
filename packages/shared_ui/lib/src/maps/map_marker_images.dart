import 'dart:async';
import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

/// Pictures for map markers, drawn here because a browser ignores a default pin's colour: the
/// bus and the stops would look the same. Each is drawn once; [onReady] says when to redraw.
class MapMarkerImages {
  MapMarkerImages(this.onReady);

  final VoidCallback onReady;
  final Map<String, Uint8List> _done = <String, Uint8List>{};
  final Set<String> _drawing = <String>{};
  bool _disposed = false;

  /// The size to show a marker at, in logical pixels.
  static const busSize = 44.0;
  static const stopSize = 28.0;

  /// A round bus badge with an arrow pointing the way it is heading, or null while drawing.
  /// Old positions are drawn grey.
  /// [colour] (as 0xAARRGGBB) shows a state such as live or delayed.
  Uint8List? bus({double? headingDegrees, bool old = false, int? colour}) {
    // Steps of 15 degrees: no new picture for every small turn
    final heading = headingDegrees == null ? null : ((headingDegrees / 15).round() * 15) % 360;
    return _get(
      'bus-$heading-$old-$colour',
      () => _draw(
        busSize,
        (canvas, size) => _paintBus(canvas, size, heading?.toDouble(), colour ?? (old ? 0xFF64748B : 0xFF12304A)),
      ),
    );
  }

  /// A numbered stop: passed (green), next (orange) or still ahead (white), or null while drawing.
  Uint8List? stop({required int number, required bool passed, required bool next}) => _get(
    'stop-$number-$passed-$next',
    () => _draw(stopSize, (canvas, size) => _paintStop(canvas, size, number, passed, next)),
  );

  /// An SOS alert: a purple badge with an exclamation mark, or null while drawing.
  Uint8List? alert() => _get('sos', () => _draw(busSize, _paintAlert));

  void dispose() => _disposed = true;

  Uint8List? _get(String key, Future<Uint8List?> Function() draw) {
    final ready = _done[key];
    if (ready != null) return ready;
    if (_drawing.add(key)) {
      unawaited(
        draw().then((bytes) {
          if (bytes == null || _disposed) return;
          _done[key] = bytes;
          onReady();
        }),
      );
    }
    return null;
  }

  static Future<Uint8List?> _draw(double size, void Function(ui.Canvas, double) paint) async {
    const ratio = 3.0;
    final recorder = ui.PictureRecorder();
    final canvas = ui.Canvas(recorder)..scale(ratio);
    paint(canvas, size);
    final picture = recorder.endRecording();
    final image = await picture.toImage((size * ratio).round(), (size * ratio).round());
    final data = await image.toByteData(format: ui.ImageByteFormat.png);
    picture.dispose();
    image.dispose();
    return data?.buffer.asUint8List();
  }

  static ui.Paint _fill(int colour) => ui.Paint()..color = ui.Color(colour);

  static void _paintAlert(ui.Canvas canvas, double size) {
    final centre = Offset(size / 2, size / 2);
    canvas
      ..drawCircle(centre, size * 0.36, _fill(0xFFFFFFFF))
      ..drawCircle(centre, size * 0.31, _fill(0xFF7C3AED));
    _paintIcon(canvas, Icons.sos_rounded, centre, size * 0.46);
  }

  /// One of the app's own (Material) icons, in white, centred on [centre].
  static void _paintIcon(ui.Canvas canvas, IconData icon, Offset centre, double size) {
    final painter = TextPainter(
      text: TextSpan(
        text: String.fromCharCode(icon.codePoint),
        style: TextStyle(
          fontFamily: icon.fontFamily,
          package: icon.fontPackage,
          fontSize: size,
          height: 1,
          color: const Color(0xFFFFFFFF),
        ),
      ),
      textDirection: TextDirection.ltr,
    )..layout();
    painter.paint(canvas, centre - Offset(painter.width / 2, painter.height / 2));
    painter.dispose();
  }

  static void _paintBus(ui.Canvas canvas, double size, double? heading, int colour) {
    final centre = Offset(size / 2, size / 2);
    if (heading != null) {
      canvas
        ..save()
        ..translate(centre.dx, centre.dy)
        ..rotate(heading * math.pi / 180);
      canvas.drawPath(
        ui.Path()
          ..moveTo(0, -size / 2)
          ..lineTo(7, -size / 2 + 10)
          ..lineTo(-7, -size / 2 + 10)
          ..close(),
        _fill(colour),
      );
      canvas.restore();
    }
    canvas
      ..drawCircle(centre, size * 0.34, _fill(0xFFFFFFFF))
      ..drawCircle(centre, size * 0.30, _fill(colour));
    // The bus stays upright; the arrow around it shows the way it is heading
    _paintIcon(canvas, Icons.directions_bus_rounded, centre, size * 0.42);
  }

  static void _paintStop(ui.Canvas canvas, double size, int number, bool passed, bool next) {
    final centre = ui.Offset(size / 2, size / 2);
    final ring = passed
        ? 0xFF1B8A5A
        : next
        ? 0xFFD97706
        : 0xFF1677C8;
    final inside = passed || next ? ring : 0xFFFFFFFF;
    canvas
      ..drawCircle(centre, size / 2 - 1, _fill(ring))
      ..drawCircle(centre, size / 2 - 4, _fill(inside));
    final builder = ui.ParagraphBuilder(
      ui.ParagraphStyle(textAlign: ui.TextAlign.center, fontSize: 13, fontWeight: ui.FontWeight.w800),
    )
      ..pushStyle(ui.TextStyle(color: ui.Color(passed || next ? 0xFFFFFFFF : 0xFF12304A)))
      ..addText('$number');
    final text = builder.build()..layout(ui.ParagraphConstraints(width: size));
    canvas.drawParagraph(text, ui.Offset(0, (size - text.height) / 2));
  }
}
