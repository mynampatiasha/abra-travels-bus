import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

/// What the text inside an Abra ticket QR starts with.
const ticketCodePrefix = 'ABR1.';

/// The camera is used in the Android and iPhone apps. The browser version keeps
/// to typing: the scanner's web support would load a script from another site.
final ticketScannerSupportedProvider = Provider<bool>(
  (ref) =>
      !kIsWeb &&
      (defaultTargetPlatform == TargetPlatform.android ||
          defaultTargetPlatform == TargetPlatform.iOS),
);

/// Opens the camera and answers with the ticket code, or null when the driver
/// closes it. Tests replace it: they have no camera.
final ticketScannerProvider = Provider<Future<String?> Function(BuildContext)>(
  (ref) =>
      (context) => Navigator.of(context, rootNavigator: true).push<String>(
        MaterialPageRoute<String>(builder: (_) => const TicketScannerScreen()),
      ),
);

/// What to tell the driver when the camera cannot be used.
String cameraProblemMessage(MobileScannerErrorCode code) => switch (code) {
  MobileScannerErrorCode.permissionDenied =>
    'The camera is not allowed for this app. Allow it in the app settings, or type the PNR instead.',
  MobileScannerErrorCode.unsupported =>
    'This phone cannot scan with its camera. Type the PNR instead.',
  _ => 'The camera could not be opened. Close it and try again, or type the PNR instead.',
};

/// Decides what a scanned QR is. Only the first Abra ticket is used, so one
/// ticket held in front of the camera is never checked in twice.
class TicketScanGate {
  bool _taken = false;

  /// The ticket code to use now; null for anything else.
  String? take(Iterable<String?> values) {
    if (_taken) return null;
    for (final value in values) {
      final text = value?.trim() ?? '';
      if (text.startsWith(ticketCodePrefix)) {
        _taken = true;
        return text;
      }
    }
    return null;
  }
}

class TicketScannerScreen extends StatefulWidget {
  const TicketScannerScreen({super.key});

  @override
  State<TicketScannerScreen> createState() => _TicketScannerScreenState();
}

class _TicketScannerScreenState extends State<TicketScannerScreen> {
  final MobileScannerController _camera = MobileScannerController(
    formats: const <BarcodeFormat>[BarcodeFormat.qrCode],
  );
  final TicketScanGate _gate = TicketScanGate();
  bool _otherCode = false;

  void _onDetect(BarcodeCapture capture) {
    if (!mounted || capture.barcodes.isEmpty) return;
    final code = _gate.take(capture.barcodes.map((b) => b.rawValue));
    if (code != null) {
      Navigator.of(context).pop(code);
    } else if (!_otherCode) {
      setState(() => _otherCode = true);
    }
  }

  @override
  void dispose() {
    unawaited(_camera.dispose());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: const Text('Scan ticket QR'),
        actions: [
          IconButton(
            tooltip: 'Torch',
            icon: const Icon(Icons.flashlight_on_outlined),
            onPressed: () => unawaited(_camera.toggleTorch()),
          ),
        ],
      ),
      body: Stack(
        fit: StackFit.expand,
        children: [
          MobileScanner(
            controller: _camera,
            onDetect: _onDetect,
            errorBuilder: (context, error) => _CameraProblem(code: error.errorCode),
          ),
          Positioned(
            left: 24,
            right: 24,
            bottom: 32,
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: Colors.black.withValues(alpha: 0.7),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Text(
                  _otherCode
                      ? 'That QR is not an Abra ticket. Show the QR on the passenger’s ticket.'
                      : 'Hold the passenger’s ticket QR in front of the camera.',
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Colors.white),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _CameraProblem extends StatelessWidget {
  const _CameraProblem({required this.code});

  final MobileScannerErrorCode code;

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: Colors.black,
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.no_photography_outlined, color: Colors.white, size: 48),
              const SizedBox(height: 12),
              Text(
                cameraProblemMessage(code),
                textAlign: TextAlign.center,
                style: const TextStyle(color: Colors.white),
              ),
              if (code == MobileScannerErrorCode.permissionDenied) ...[
                const SizedBox(height: 16),
                FilledButton(
                  onPressed: () => unawaited(Geolocator.openAppSettings()),
                  child: const Text('Open app settings'),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
