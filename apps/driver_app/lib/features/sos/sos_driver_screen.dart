import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../app/providers.dart';
import '../../core/l10n/driver_strings.dart';

// ===== 1. MODELS =====
enum SosCategory {
  accident('Accident', DriverStrings.sosAccident),
  breakdown('Breakdown', DriverStrings.sosBreakdown),
  medical('Medical emergency', DriverStrings.sosMedical),
  threat('Threat or fight', DriverStrings.sosThreat);

  const SosCategory(this.label, this.textKey);

  /// What the server records and the safety team reads: always English.
  final String label;

  /// What the driver reads, in their language.
  final String textKey;
}

// ===== 2. CONTROLLER & SHEET =====
typedef SosPosition = ({double latitude, double longitude});

/// Where the phone is now. Null when it cannot be read: the SOS is sent anyway, never
/// with a made-up place.
final sosPositionProvider = Provider<Future<SosPosition?> Function()>((ref) {
  return () async {
    try {
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.high),
      ).timeout(const Duration(seconds: 5));
      return (latitude: position.latitude, longitude: position.longitude);
    } catch (_) {
      try {
        final last = await Geolocator.getLastKnownPosition();
        if (last != null &&
            DateTime.now().difference(last.timestamp) < const Duration(minutes: 5)) {
          return (latitude: last.latitude, longitude: last.longitude);
        }
      } catch (_) {}
      return null;
    }
  };
});

Future<void> _call112(BuildContext context) async {
  final messenger = ScaffoldMessenger.maybeOf(context);
  final dial = AbraLocalizations.of(context).text(DriverStrings.sosDial112);
  var opened = false;
  try {
    opened = await launchUrl(Uri(scheme: 'tel', path: '112'));
  } catch (_) {}
  if (!opened) {
    messenger?.showSnackBar(SnackBar(content: Text(dial)));
  }
}

class SosDriverSheet extends ConsumerStatefulWidget {
  const SosDriverSheet({
    required this.tripId,
    super.key,
  });

  final String tripId;

  static Future<void> show(BuildContext context, String tripId) {
    return showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => SosDriverSheet(tripId: tripId),
    );
  }

  @override
  ConsumerState<SosDriverSheet> createState() => _SosDriverSheetState();
}

class _SosDriverSheetState extends ConsumerState<SosDriverSheet> {
  SosCategory _selectedCategory = SosCategory.accident;
  bool _sending = false;
  String? _errorMessage;

  Future<void> _submitSos() async {
    final l10n = AbraLocalizations.of(context);
    setState(() {
      _sending = true;
      _errorMessage = null;
    });
    try {
      final client = ref.read(driverApiClientProvider);
      final position = await ref.read(sosPositionProvider)();
      await client.post('/driver/sos', body: {
        'tripId': widget.tripId,
        'reason': _selectedCategory.label,
        'severity': 'CRITICAL',
        if (position != null) 'latitude': position.latitude,
        if (position != null) 'longitude': position.longitude,
      });

      if (!mounted) return;
      Navigator.of(context).pop();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Row(
            children: [
              const Icon(Icons.check_circle_outline, color: Colors.white),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  position == null
                      ? l10n.text(DriverStrings.sosSentNoLocation)
                      : l10n.text(DriverStrings.sosSentWithLocation),
                  style: const TextStyle(fontWeight: FontWeight.bold),
                ),
              ),
            ],
          ),
          backgroundColor: const Color(0xFFEF4444),
          duration: const Duration(seconds: 6),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _sending = false;
        _errorMessage = l10n.text(DriverStrings.sosFailed);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    return Container(
      decoration: const BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      padding: EdgeInsets.only(
        top: 20,
        left: 20,
        right: 20,
        bottom: MediaQuery.of(context).viewInsets.bottom + 24,
      ),
      child: SingleChildScrollView(
        child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Row(
                  children: [
                    const Icon(Icons.warning_amber_rounded, color: Color(0xFFEF4444), size: 28),
                    const SizedBox(width: 8),
                    Flexible(
                      child: Text(
                        l10n.text(DriverStrings.sosTitle),
                        style: const TextStyle(
                          fontSize: 20,
                          fontWeight: FontWeight.w800,
                          color: Color(0xFF1E293B),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              IconButton(
                icon: const Icon(Icons.close),
                onPressed: () => Navigator.of(context).pop(),
              ),
            ],
          ),
          if (_errorMessage != null) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFFFEE2E2),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xFFEF4444)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Icon(Icons.error_outline, color: Color(0xFFDC2626), size: 20),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          _errorMessage!,
                          style: const TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF991B1B), fontSize: 13),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFFDC2626),
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                        ),
                        icon: const Icon(Icons.refresh, size: 16),
                        label: Text(l10n.text(DriverStrings.retry)),
                        onPressed: _sending ? null : _submitSos,
                      ),
                      const SizedBox(width: 12),
                      OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: const Color(0xFFDC2626),
                          side: const BorderSide(color: Color(0xFFDC2626)),
                        ),
                        icon: const Icon(Icons.phone, size: 16),
                        label: Text(l10n.text(DriverStrings.sosCall112)),
                        onPressed: () => _call112(context),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 16),
          Text(
            l10n.text(DriverStrings.whatHappened),
            style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
          ),
          const SizedBox(height: 10),
          for (final cat in SosCategory.values)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: InkWell(
                borderRadius: BorderRadius.circular(12),
                onTap: () => setState(() => _selectedCategory = cat),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(12),
                    color: _selectedCategory == cat
                        ? const Color(0xFFFEE2E2)
                        : const Color(0xFFF8FAFC),
                    border: Border.all(
                      color: _selectedCategory == cat
                          ? const Color(0xFFEF4444)
                          : const Color(0xFFE2E8F0),
                    ),
                  ),
                  child: Row(
                    children: [
                      Icon(
                        _selectedCategory == cat
                            ? Icons.radio_button_checked
                            : Icons.radio_button_off,
                        color: _selectedCategory == cat
                            ? const Color(0xFFEF4444)
                            : const Color(0xFF94A3B8),
                        size: 20,
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          l10n.text(cat.textKey),
                          style: TextStyle(
                            fontWeight: FontWeight.w600,
                            color: _selectedCategory == cat
                                ? const Color(0xFF991B1B)
                                : const Color(0xFF334155),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFFFEF2F2),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: const Color(0xFFFCA5A5)),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icon(Icons.info_outline, color: Color(0xFFDC2626), size: 20),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    l10n.text(DriverStrings.sosExplain),
                    style: const TextStyle(fontSize: 13, color: Color(0xFF991B1B)),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              foregroundColor: const Color(0xFFDC2626),
              side: const BorderSide(color: Color(0xFFFCA5A5)),
              minimumSize: const Size.fromHeight(48),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            ),
            icon: const Icon(Icons.local_police_outlined),
            label: Text(l10n.text(DriverStrings.sosPhonePolice)),
            onPressed: () => _call112(context),
          ),
          const SizedBox(height: 18),
          Row(
            children: [
              Expanded(
                child: TextButton(
                  onPressed: () => Navigator.of(context).pop(),
                  child: Text(
                    l10n.text(AbraStrings.commonCancel),
                    style: const TextStyle(color: Color(0xFF64748B)),
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                flex: 2,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFFEF4444),
                    foregroundColor: Colors.white,
                    minimumSize: const Size.fromHeight(52),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                  icon: const Icon(Icons.emergency_rounded),
                  label: _sending
                      ? const SizedBox(
                          height: 20,
                          width: 20,
                          child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2),
                        )
                      : Text(
                          l10n.text(DriverStrings.sendSos),
                          style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16),
                        ),
                  onPressed: _sending ? null : _submitSos,
                ),
              ),
            ],
          ),
        ],
        ),
      ),
    );
  }
}
