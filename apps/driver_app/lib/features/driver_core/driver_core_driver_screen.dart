import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';
import '../../app/providers.dart';
import '../driver_rules/driver_api_helpers.dart';
import '../../core/l10n/driver_strings.dart';
import '../../core/page_refresh.dart';
import '../../routing/driver_routes.dart';
import '../bus_documents/driver_bus_documents_screen.dart';
import '../tracking/tracking_driver_screen.dart';
import 'ticket_scanner.dart';

/// When a trip leaves, in India time, with the month and AM/PM written the way
/// the chosen language writes them. English keeps its "24 Nov 2026, 9:30 pm".
String departureText(AbraLocalizations l10n, Object? value) {
  final time = parseIndiaTime(value);
  if (time == null) return '-';
  return l10n.locale.languageCode == 'en'
      ? formatIndiaDayTime(value)
      : l10n.formatters.dateTime(time);
}

/// The passenger list of a trip. The server sends the passengers as a list;
/// the count of those checked in is worked out from it.
Map<String, dynamic> manifestOf(Object? data) {
  if (data is List) {
    return <String, dynamic>{
      'manifest': data,
      'checkedInCount': data.where((p) => p is Map && p['checkedIn'] == true).length,
    };
  }
  return data is Map<String, dynamic> ? data : <String, dynamic>{};
}

// ===== 1. PROVIDERS & CONTROLLER =====

final driverTripsProvider = FutureProvider.autoDispose<List<Map<String, dynamic>>>((ref) async {
  final client = ref.watch(driverApiClientProvider);
  // A failed load reaches the screen as an error, never as "no trip"
  final res = await client.get('/driver/trips');
  final list = res.data is List ? (res.data as List) : [];
  return list.map((item) {
      final map = item as Map<String, dynamic>;
      final origin = map['origin'] is Map
          ? (map['origin'] as Map)['name'] ?? 'Origin'
          : (map['route'] is Map ? (map['route'] as Map)['from'] ?? 'Origin' : 'Origin');
      final dest = map['destination'] is Map
          ? (map['destination'] as Map)['name'] ?? 'Destination'
          : (map['route'] is Map ? (map['route'] as Map)['to'] ?? 'Destination' : 'Destination');
      final routeName = map['routeName'] ?? (map['route'] is String ? map['route'] : '$origin → $dest');
      final bus = map['busRegistration'] ??
          (map['bus'] is Map
              ? (map['bus'] as Map)['registrationNumber'] ?? (map['bus'] as Map)['plateNumber']
              : null) ??
          (map['bus'] is String ? map['bus'] : 'Bus');
      final rawDepart = map['departureAt'] ?? map['scheduledDeparture'] ?? map['departureTime'] ?? '';
      return {
        'id': map['_id'] ?? map['id'] ?? '',
        'route': routeName,
        'bus': bus,
        'status': map['status'] ?? 'SCHEDULED',
        'departureAt': rawDepart,
        'code': map['tripCode'] ?? map['code'] ?? map['id'] ?? '',
        'delay': map['delayMinutes'] ?? 0,
        'delayReason': map['delayReason'] ?? '',
        'checkedInCount': map['checkedInSeats']?.length ?? map['checkedInCount'] ?? 0,
        'totalSeats': map['totalSeats'] ?? map['seatCount'] ?? 40,
        'bookedSeatsCount': map['bookedSeats'] ?? map['bookedSeatsCount'] ?? 0,
      };
  }).toList();
  // A failed load reaches the screen as an error, never as "no trips". A refresh that
  // fails keeps the trips already on screen and says so
}, retry: (_, _) => null);

final driverCurrentTripProvider = Provider.autoDispose<Map<String, dynamic>?>((ref) {
  final tripsAsync = ref.watch(driverTripsProvider);
  final trips = tripsAsync.value ?? [];
  if (trips.isEmpty) return null;
  // First look for active trip (BOARDING, DEPARTED, IN_TRANSIT, DELAYED)
  final active = trips.where((t) => ['BOARDING', 'DEPARTED', 'IN_TRANSIT', 'DELAYED'].contains(t['status']));
  if (active.isNotEmpty) return active.first;
  // Otherwise the first scheduled trip
  final scheduled = trips.where((t) => t['status'] == 'SCHEDULED');
  if (scheduled.isNotEmpty) return scheduled.first;
  return trips.first;
});

final driverTripManifestProvider = FutureProvider.autoDispose.family<Map<String, dynamic>, String>((ref, tripId) async {
  final client = ref.watch(driverApiClientProvider);
  // A failed load must reach the screen as an error, never as "no passengers".
  final res = await client.get('/driver/trips/$tripId/manifest');
  return manifestOf(res.data);
});

final driverProfileProvider = FutureProvider.autoDispose<Map<String, dynamic>>((ref) async {
  final client = ref.watch(driverApiClientProvider);
  try {
    final res = await client.get('/driver/profile');
    return (res.data as Map<String, dynamic>?) ?? <String, dynamic>{};
  } catch (_) {
    try {
      final me = await client.get('/me');
      final data = (me.data as Map<String, dynamic>?) ?? <String, dynamic>{};
      return (data['user'] as Map<String, dynamic>?) ?? data;
    } catch (_) {
      if (ref.isRefresh) rethrow;
      return <String, dynamic>{};
    }
  }
});

/// Why a typed ticket or PNR cannot be checked in, in words for the driver.
class TicketProblem implements Exception {
  const TicketProblem(this.message);
  final String message;
}

class DriverCoreController {
  DriverCoreController(this.ref);
  final Ref ref;

  Future<void> startBoarding(BuildContext context, String tripId) async {
    final l10n = AbraLocalizations.of(context);
    try {
      final client = ref.read(driverApiClientProvider);
      await client.post('/driver/trips/$tripId/board');
      ref.invalidate(driverTripsProvider);
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.text(DriverStrings.boardingStartedToast)),
          backgroundColor: Color(0xFF10B981),
        ),
      );
    } catch (e) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.text(DriverStrings.boardingFailed, <String, Object?>{'error': e})), backgroundColor: const Color(0xFFEF4444)),
      );
    }
  }

  Future<void> startTrip(BuildContext context, String tripId) async {
    final l10n = AbraLocalizations.of(context);
    try {
      final client = ref.read(driverApiClientProvider);
      await client.post('/driver/trips/$tripId/start');
      ref.invalidate(driverTripsProvider);
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.text(DriverStrings.tripStartedToast)),
          backgroundColor: Color(0xFF10B981),
        ),
      );
    } catch (e) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.text(DriverStrings.tripStartFailed, <String, Object?>{'error': e})), backgroundColor: const Color(0xFFEF4444)),
      );
    }
  }

  Future<void> resumeTrip(BuildContext context, String tripId) async {
    await startTrip(context, tripId);
  }

  Future<void> reportDelay(BuildContext context, String tripId, int mins, String reason, String? note) async {
    final l10n = AbraLocalizations.of(context);
    try {
      final client = ref.read(driverApiClientProvider);
      await client.post('/driver/trips/$tripId/delay', body: {
        'delayMinutes': mins,
        'reason': reason,
        'proofNote': note ?? reason,
      });
      ref.invalidate(driverTripsProvider);
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.text(DriverStrings.delayReportedToast, <String, Object?>{'minutes': mins})),
          backgroundColor: const Color(0xFFF59E0B),
        ),
      );
    } catch (e) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.text(DriverStrings.delayFailed, <String, Object?>{'error': e})), backgroundColor: const Color(0xFFEF4444)),
      );
    }
  }

  Future<void> endTrip(BuildContext context, String tripId) async {
    final l10n = AbraLocalizations.of(context);
    try {
      final client = ref.read(driverApiClientProvider);
      await client.post('/driver/trips/$tripId/end');
      ref.invalidate(driverTripsProvider);
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.text(DriverStrings.tripEndedToast)),
          backgroundColor: Color(0xFF10B981),
        ),
      );
    } catch (e) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.text(DriverStrings.tripEndFailed, <String, Object?>{'error': e})), backgroundColor: const Color(0xFFEF4444)),
      );
    }
  }

  Future<void> checkInPassenger(
    BuildContext context,
    String tripId,
    String bookingId,
    String seatId,
    String name,
  ) async {
    final l10n = AbraLocalizations.of(context);
    try {
      final client = ref.read(driverApiClientProvider);
      await client.post('/driver/trips/$tripId/check-in', body: {
        'bookingId': bookingId,
        'seatId': seatId,
      });
      ref.invalidate(driverTripManifestProvider(tripId));
      ref.invalidate(driverTripsProvider);
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.text(DriverStrings.passengerCheckedIn, <String, Object?>{'name': name})),
          backgroundColor: const Color(0xFF10B981),
        ),
      );
    } catch (e) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.text(DriverStrings.checkInFailed, <String, Object?>{'error': e})), backgroundColor: const Color(0xFFEF4444)),
      );
    }
  }

  /// Checks in from what the driver typed or pasted: a ticket code (the text
  /// inside the ticket QR) or a PNR. Returns how many passengers were checked
  /// in; throws a [TicketProblem] or the server's error.
  Future<int> checkInByTicket(String tripId, String text) async {
    final client = ref.read(driverApiClientProvider);
    final path = '/driver/trips/$tripId/check-in';
    final int count;
    if (text.startsWith(ticketCodePrefix)) {
      final res = await client.post(path, body: {'qrData': text});
      final data = res.data;
      count = data is Map ? (data['passengersCheckedIn'] as num?)?.toInt() ?? 1 : 1;
    } else {
      // A PNR: the server checks in by booking and seat, which this trip's list has
      final res = await client.get('/driver/trips/$tripId/manifest');
      final pnr = text.toUpperCase();
      final seats = <Map<dynamic, dynamic>>[
        for (final p in (res.data as List<dynamic>?) ?? <dynamic>[])
          if ('${(p as Map)['pnr']}'.toUpperCase() == pnr) p,
      ];
      if (seats.isEmpty) {
        throw const TicketProblem(DriverStrings.pnrNotFound);
      }
      final waiting = seats.where((p) => p['checkedIn'] != true).toList();
      if (waiting.isEmpty) {
        throw const TicketProblem(DriverStrings.pnrAlreadyIn);
      }
      for (final p in waiting) {
        await client.post(path, body: {'bookingId': p['bookingId'], 'seatId': p['seatId']});
      }
      count = waiting.length;
    }
    ref.invalidate(driverTripManifestProvider(tripId));
    ref.invalidate(driverTripsProvider);
    return count;
  }
}

final driverCoreControllerProvider = Provider<DriverCoreController>((ref) => DriverCoreController(ref));

/// A trip status the server sends, in the driver's language; one this version
/// does not know is shown as the server sent it.
String tripStatusLabel(AbraLocalizations l10n, String status) {
  final key = switch (status) {
    'SCHEDULED' => DriverStrings.statusScheduled,
    'BOARDING' => DriverStrings.statusBoardingOpen,
    'IN_TRANSIT' => DriverStrings.statusInTransit,
    'DELAYED' => DriverStrings.statusDelayed,
    'COMPLETED' => DriverStrings.statusCompleted,
    'CANCELLED' => DriverStrings.statusCancelled,
    _ => null,
  };
  return key == null ? status.replaceAll('_', ' ') : l10n.text(key);
}

/// The delay reasons the app offers. The server records the English word; only
/// what the driver reads is translated. Anything else is shown as sent.
String delayReasonLabel(AbraLocalizations l10n, String reason) {
  final key = switch (reason) {
    'Traffic' => DriverStrings.traffic,
    'Breakdown' => DriverStrings.breakdown,
    'Weather' => DriverStrings.weather,
    'Road block' => DriverStrings.reasonRoadBlock,
    'Passenger medical' => DriverStrings.reasonPassengerMedical,
    _ => null,
  };
  return key == null ? reason : l10n.text(key);
}

// ===== 2. HOME SCREEN (TAB 1) =====
class DriverHomeScreen extends ConsumerWidget {
  const DriverHomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tripsAsync = ref.watch(driverTripsProvider);
    final current = ref.watch(driverCurrentTripProvider);
    final l10n = AbraLocalizations.of(context);
    // Today's trips, from the server.
    Future<void> refresh() => ref.refreshPage(context, [driverTripsProvider]);

    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AbraHomeTopBar(
        appName: l10n.text(DriverStrings.brandDriver),
        actions: [
          AbraRefreshButton(onRefresh: refresh),
          IconButton(
            tooltip: l10n.text(DriverStrings.busDocuments),
            icon: const Icon(Icons.folder_open_outlined, color: Colors.white),
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute<void>(builder: (_) => const DriverBusesScreen()),
            ),
          ),
          IconButton(
            icon: const Icon(Icons.notifications_outlined, color: Colors.white),
            onPressed: () => context.go(DriverRoutes.alerts),
          ),
        ],
      ),
      body: tripsAsync.when(
        skipLoadingOnReload: true,
        skipError: true,
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (err, stack) => Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.cloud_off_rounded, size: 48, color: Color(0xFF94A3B8)),
                const SizedBox(height: 12),
                Text(l10n.text(DriverStrings.tripsLoadFailed), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                const SizedBox(height: 4),
                Text(plainError(l10n, err), textAlign: TextAlign.center, style: const TextStyle(color: Color(0xFF64748B), fontSize: 12)),
                const SizedBox(height: 16),
                ElevatedButton.icon(
                  icon: const Icon(Icons.refresh),
                  label: Text(l10n.text(DriverStrings.retry)),
                  onPressed: () => ref.invalidate(driverTripsProvider),
                ),
              ],
            ),
          ),
        ),
        data: (allTrips) {
          final nextTrips = allTrips.where((t) => t != current && t['status'] == 'SCHEDULED').toList();

          return AbraPullToRefresh(
            onRefresh: refresh,
            child: SingleChildScrollView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // Current Trip Hero Card
                  if (current != null) ...[
                    _buildTripHeroCard(context, ref, current),
                    const SizedBox(height: 12),
                    OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                        minimumSize: const Size.fromHeight(48),
                        side: const BorderSide(color: Color(0xFF1677C8)),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                      icon: const Icon(Icons.directions_bus, color: Color(0xFF1677C8)),
                      label: Text(
                        l10n.text(DriverStrings.openTrip),
                        style: const TextStyle(fontWeight: FontWeight.w700, color: Color(0xFF1677C8)),
                      ),
                      onPressed: () => context.go(DriverRoutes.trip),
                    ),
                  ] else ...[
                    Card(
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 36, horizontal: 16),
                        child: Column(
                          children: [
                            const Icon(Icons.directions_bus_outlined, size: 48, color: Color(0xFF94A3B8)),
                            const SizedBox(height: 12),
                            Text(l10n.text(DriverStrings.noTripToday),
                                textAlign: TextAlign.center,
                                style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                            const SizedBox(height: 4),
                            Text(l10n.text(DriverStrings.assignedTripsAppear),
                                textAlign: TextAlign.center,
                                style: const TextStyle(color: Color(0xFF64748B), fontSize: 13)),
                          ],
                        ),
                      ),
                    ),
                  ],

                  const SizedBox(height: 24),
                  Text(
                    l10n.text(DriverStrings.upcomingTrips),
                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Color(0xFF0F172A)),
                  ),
                  const SizedBox(height: 10),

                  if (nextTrips.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      child: Text(l10n.text(DriverStrings.noOtherTrips),
                          style: const TextStyle(color: Color(0xFF64748B), fontSize: 13)),
                    )
                  else
                    for (final t in nextTrips) ...[
                      Card(
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        child: ListTile(
                          leading: const CircleAvatar(
                            backgroundColor: Color(0xFFF1F5F9),
                            child: Icon(Icons.calendar_today_outlined, color: Color(0xFF475569), size: 18),
                          ),
                          title: Text(t['route'] as String? ?? l10n.text(DriverStrings.tripWord), style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
                          subtitle: Text(l10n.text(DriverStrings.departsLine, <String, Object?>{'time': departureText(l10n, t['departureAt']), 'bus': t['bus']}),
                              style: const TextStyle(fontSize: 12, color: Color(0xFF64748B))),
                          trailing: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                            decoration: BoxDecoration(color: const Color(0xFFF1F5F9), borderRadius: BorderRadius.circular(6)),
                            child: Text(
                              tripStatusLabel(l10n, t['status'] as String? ?? 'SCHEDULED'),
                              style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Color(0xFF475569)),
                            ),
                          ),
                        ),
                      ),
                    ],
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Widget _buildTripHeroCard(BuildContext context, WidgetRef ref, Map<String, dynamic> trip) {
    final status = trip['status'] as String? ?? 'SCHEDULED';
    final isDelayed = status == 'DELAYED';
    final l10n = AbraLocalizations.of(context);

    Color statusBg = const Color(0xFF1E3A8A);
    Color statusFg = Colors.white;
    final statusLabel = tripStatusLabel(l10n, status);

    if (status == 'BOARDING') {
      statusBg = const Color(0xFF059669);
    } else if (status == 'IN_TRANSIT') {
      statusBg = const Color(0xFF0284C7);
    } else if (status == 'DELAYED') {
      statusBg = const Color(0xFFD97706);
    }

    return Container(
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          colors: [AbraColors.navy, AbraColors.blue],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius: BorderRadius.circular(20),
        boxShadow: const [
          BoxShadow(
            color: Color(0x330A2A66),
            blurRadius: 12,
            offset: Offset(0, 6),
          ),
        ],
      ),
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: Colors.white24,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(
                  trip['code'] as String? ?? trip['id'] as String? ?? '',
                  style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 12),
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: statusBg,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(
                  statusLabel,
                  style: TextStyle(color: statusFg, fontWeight: FontWeight.w800, fontSize: 12),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),

          Text(
            trip['route'] as String? ?? l10n.text(DriverStrings.routeWord),
            style: const TextStyle(
              color: Colors.white,
              fontWeight: FontWeight.w800,
              fontSize: 18,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            l10n.text(DriverStrings.busDepartsLine, <String, Object?>{'bus': trip['bus'], 'time': departureText(l10n, trip['departureAt'])}),
            style: const TextStyle(color: Colors.white70, fontSize: 13),
          ),
          const SizedBox(height: 16),

          if (isDelayed) ...[
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFFFEF3C7),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Row(
                children: [
                  const Icon(Icons.access_time_filled, color: Color(0xFFD97706), size: 18),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      l10n.text(DriverStrings.delayLine, <String, Object?>{'minutes': trip['delay'], 'reason': delayReasonLabel(l10n, '${trip['delayReason']}')}),
                      style: const TextStyle(color: Color(0xFF92400E), fontWeight: FontWeight.w700, fontSize: 12),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
          ],

          _buildActionButtons(context, ref, trip),
        ],
      ),
    );
  }

  Widget _buildActionButtons(BuildContext context, WidgetRef ref, Map<String, dynamic> trip) {
    final status = trip['status'] as String? ?? 'SCHEDULED';
    final tripId = trip['id'] as String;
    final controller = ref.read(driverCoreControllerProvider);
    final l10n = AbraLocalizations.of(context);

    if (status == 'SCHEDULED') {
      return ElevatedButton.icon(
        style: ElevatedButton.styleFrom(
          backgroundColor: Colors.white,
          foregroundColor: AbraColors.navy,
          minimumSize: const Size.fromHeight(52),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        ),
        icon: const Icon(Icons.group_add_rounded),
        label: Text(l10n.text(DriverStrings.startBoarding), style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
        onPressed: () => controller.startBoarding(context, tripId),
      );
    }

    if (status == 'BOARDING') {
      return ElevatedButton.icon(
        style: ElevatedButton.styleFrom(
          backgroundColor: const Color(0xFF10B981),
          foregroundColor: Colors.white,
          minimumSize: const Size.fromHeight(52),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        ),
        icon: const Icon(Icons.play_arrow_rounded, size: 24),
        label: Text(l10n.text(DriverStrings.startTripInTransit), style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
        onPressed: () => context.push(DriverRoutes.preTripPath(tripId)),
      );
    }

    if (status == 'IN_TRANSIT') {
      return Row(
        children: [
          Expanded(
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                foregroundColor: Colors.white,
                side: const BorderSide(color: Colors.white70),
                minimumSize: const Size.fromHeight(48),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              ),
              icon: const Icon(Icons.access_time_rounded, size: 18),
              label: Text(l10n.text(DriverStrings.reportDelay)),
              onPressed: () => _showDelaySheet(context, ref, tripId),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: const Color(0xFFEF4444),
                foregroundColor: Colors.white,
                minimumSize: const Size.fromHeight(48),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              ),
              icon: const Icon(Icons.flag_rounded, size: 18),
              label: Text(l10n.text(DriverStrings.endTrip)),
              onPressed: () => context.push(DriverRoutes.endTripPath(tripId)),
            ),
          ),
        ],
      );
    }

    if (status == 'DELAYED') {
      return Row(
        children: [
          Expanded(
            child: ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: const Color(0xFF10B981),
                foregroundColor: Colors.white,
                minimumSize: const Size.fromHeight(48),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              ),
              icon: const Icon(Icons.play_arrow_rounded, size: 18),
              label: Text(l10n.text(DriverStrings.resumeTrip)),
              onPressed: () => controller.resumeTrip(context, tripId),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: const Color(0xFFEF4444),
                foregroundColor: Colors.white,
                minimumSize: const Size.fromHeight(48),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              ),
              icon: const Icon(Icons.flag_rounded, size: 18),
              label: Text(l10n.text(DriverStrings.endTrip)),
              onPressed: () => context.push(DriverRoutes.endTripPath(tripId)),
            ),
          ),
        ],
      );
    }

    return const SizedBox.shrink();
  }

  void _showDelaySheet(BuildContext context, WidgetRef ref, String tripId) {
    int selectedMins = 30;
    String selectedReason = 'Traffic';
    final noteCtrl = TextEditingController();
    final l10n = AbraLocalizations.of(context);

    showModalBottomSheet<void>(
      context: context,
      useRootNavigator: true,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (context) {
        return StatefulBuilder(
          builder: (context, setState) {
            // Scrolls: in some languages the sheet is taller than a small phone
            return SingleChildScrollView(
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 20,
                bottom: MediaQuery.of(context).viewInsets.bottom + 20,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(l10n.text(DriverStrings.reportDelayTitle), style: TextStyle(fontWeight: FontWeight.w800, fontSize: 18)),
                  const SizedBox(height: 14),
                  Text(l10n.text(DriverStrings.estimatedDelay), style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    children: [15, 30, 45, 60, 90].map((mins) {
                      return ChoiceChip(
                        label: Text(l10n.text(DriverStrings.minutesShort, <String, Object?>{'count': mins})),
                        selected: selectedMins == mins,
                        onSelected: (_) => setState(() => selectedMins = mins),
                      );
                    }).toList(),
                  ),
                  const SizedBox(height: 14),
                  Text(l10n.text(DriverStrings.reasonLabel), style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    children: ['Traffic', 'Breakdown', 'Weather', 'Road block', 'Passenger medical'].map((r) {
                      return ChoiceChip(
                        label: Text(delayReasonLabel(l10n, r)),
                        selected: selectedReason == r,
                        onSelected: (_) => setState(() => selectedReason = r),
                      );
                    }).toList(),
                  ),
                  const SizedBox(height: 14),
                  TextField(
                    controller: noteCtrl,
                    decoration: InputDecoration(
                      labelText: l10n.text(DriverStrings.delayNoteLabel),
                      hintText: l10n.text(DriverStrings.delayNoteHint),
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                  ),
                  const SizedBox(height: 20),
                  ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF1677C8),
                      foregroundColor: Colors.white,
                      minimumSize: const Size.fromHeight(50),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                    onPressed: () {
                      final note = noteCtrl.text.trim().isEmpty ? selectedReason : noteCtrl.text.trim();
                      ref.read(driverCoreControllerProvider).reportDelay(
                            context,
                            tripId,
                            selectedMins,
                            selectedReason,
                            note,
                          );
                      Navigator.of(context).pop();
                    },
                    child: Text(l10n.text(DriverStrings.confirmNotify), style: TextStyle(fontWeight: FontWeight.w700)),
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }
}

// ===== 3. YOUR TRIP SCREEN (TAB 2) =====
class DriverTripScreen extends ConsumerWidget {
  const DriverTripScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AbraLocalizations.of(context);
    final tripsAsync = ref.watch(driverTripsProvider);
    final trip = ref.watch(driverCurrentTripProvider);

    if (trip == null && !tripsAsync.hasValue) {
      return Scaffold(
        appBar: AbraTopBar(
          title: l10n.text(DriverStrings.tabTrip),
          onRefresh: () async => ref.invalidate(driverTripsProvider),
        ),
        body: Center(
          child: tripsAsync.hasError
              ? Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(plainError(l10n, tripsAsync.error!), textAlign: TextAlign.center),
                      const SizedBox(height: 12),
                      OutlinedButton(
                        onPressed: () => ref.invalidate(driverTripsProvider),
                        child: Text(l10n.text(DriverStrings.retry)),
                      ),
                    ],
                  ),
                )
              : const CircularProgressIndicator(),
        ),
      );
    }

    if (trip == null) {
      Future<void> refreshTrips() =>
          ref.refreshPage(context, [driverTripsProvider]);
      return Scaffold(
        appBar: AbraTopBar(
          title: l10n.text(DriverStrings.tabTrip),
          onRefresh: refreshTrips,
        ),
        body: AbraPullToRefresh(
          onRefresh: refreshTrips,
          scrollable: false,
          child: Center(
            child: Text(l10n.text(DriverStrings.noActiveTripToday)),
          ),
        ),
      );
    }

    final tripId = trip['id'] as String;
    final manifestAsync = ref.watch(driverTripManifestProvider(tripId));
    // This trip's passengers, its status and the server's tracking view,
    // all at once. The 15-second tracking read goes on as before.
    Future<void> refresh() => ref.refreshPage(context, [
      driverTripManifestProvider(tripId),
      driverTripsProvider,
      driverTrackingProvider(tripId),
    ]);

    return Scaffold(
      appBar: AbraTopBar(
        title: l10n.text(DriverStrings.tabTrip),
        subtitle: '${trip['code'] ?? trip['id']} · ${trip['route']}',
        onRefresh: refresh,
      ),
      body: AbraPullToRefresh(
        onRefresh: refresh,
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          // Room to scroll the last card above the floating SOS and assistant buttons
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 112),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // Live Tracking Progress Widget
              TrackingDriverWidget(tripId: tripId),
              const SizedBox(height: 16),

              // Passengers Section
              manifestAsync.when(
                skipLoadingOnReload: true,
                skipError: true,
                loading: () => const Center(child: Padding(padding: EdgeInsets.all(24), child: CircularProgressIndicator())),
                error: (err, _) => Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Text(l10n.text(DriverStrings.manifestFailed, <String, Object?>{'error': err})),
                  ),
                ),
                data: (manifestData) {
                  final list = (manifestData['manifest'] as List<dynamic>?) ?? [];
                  final checkedInCount = manifestData['checkedInCount'] ?? 0;

                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Text(
                              l10n.text(DriverStrings.passengersCount, <String, Object?>{'checked': checkedInCount, 'total': list.length}),
                              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16),
                            ),
                          ),
                          const SizedBox(width: 8),
                          ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFF1677C8),
                              foregroundColor: Colors.white,
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                            ),
                            icon: const Icon(Icons.confirmation_number_outlined, size: 18),
                            label: Text(l10n.text(DriverStrings.scanTicket)),
                            onPressed: () => _showScanTicketSheet(context, ref, tripId),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),

                      if (list.isEmpty)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 24),
                          child: Center(
                            child: Text(l10n.text(DriverStrings.noBookedPassengers),
                                style: const TextStyle(color: Color(0xFF64748B), fontSize: 13)),
                          ),
                        )
                      else
                        for (final p in list) ...[
                          _buildPassengerCard(context, ref, tripId, p as Map<String, dynamic>),
                          const SizedBox(height: 8),
                        ],
                    ],
                  );
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildPassengerCard(BuildContext context, WidgetRef ref, String tripId, Map<String, dynamic> p) {
    final l10n = AbraLocalizations.of(context);
    final customerName = p['name'] ?? p['passengerName'] ?? p['customerName'] ?? l10n.text(DriverStrings.passengerWord);
    final seatId = p['seatId'] ?? p['seatNumber'] ?? '';
    final bookingId = p['bookingId'] ?? '';
    final isCheckedIn = p['checkedIn'] == true;
    final pnr = p['pnr'] ?? '';
    final board = p['boardingPointName'] ?? p['boardingPoint'] ?? '-';

    return Card(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Row(
          children: [
            CircleAvatar(
              backgroundColor: const Color(0xFFE0F2FE),
              child: Text(
                customerName.isNotEmpty ? customerName[0] : 'P',
                style: const TextStyle(fontWeight: FontWeight.w700, color: Color(0xFF0369A1)),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(customerName, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                  Text(
                    l10n.text(DriverStrings.pnrSeatLine, <String, Object?>{'pnr': pnr, 'seat': seatId}),
                    style: const TextStyle(color: Color(0xFF64748B), fontSize: 12),
                  ),
                  Text(
                    l10n.text(DriverStrings.boardingLine, <String, Object?>{'point': board}),
                    style: const TextStyle(color: Color(0xFF0284C7), fontSize: 11, fontWeight: FontWeight.w600),
                  ),
                ],
              ),
            ),
            if (isCheckedIn)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                decoration: BoxDecoration(color: const Color(0xFFDCFCE7), borderRadius: BorderRadius.circular(8)),
                child: Text(l10n.text(DriverStrings.checkedIn), style: TextStyle(color: Color(0xFF166534), fontWeight: FontWeight.w700, fontSize: 12)),
              )
            else
              ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFFF1F5F9),
                  foregroundColor: const Color(0xFF0F172A),
                  elevation: 0,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                ),
                onPressed: () {
                  ref.read(driverCoreControllerProvider).checkInPassenger(
                        context,
                        tripId,
                        bookingId,
                        seatId,
                        customerName,
                      );
                },
                child: Text(l10n.text(DriverStrings.checkIn)),
              ),
          ],
        ),
      ),
    );
  }

  void _showScanTicketSheet(BuildContext context, WidgetRef ref, String tripId) {
    final messenger = ScaffoldMessenger.of(context);
    final controller = ref.read(driverCoreControllerProvider);
    final camera = ref.read(ticketScannerSupportedProvider);
    final scan = ref.read(ticketScannerProvider);
    final input = TextEditingController();
    final l10n = AbraLocalizations.of(context);
    String? problem;
    var busy = false;
    showModalBottomSheet<void>(
      context: context,
      // Over the floating SOS and assistant buttons, not under them
      useRootNavigator: true,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (sheetContext) => StatefulBuilder(
        builder: (sheetContext, setSheet) {
          Future<void> verify() async {
            final text = input.text.trim();
            if (busy || text.isEmpty) return;
            setSheet(() {
              busy = true;
              problem = null;
            });
            try {
              final count = await controller.checkInByTicket(tripId, text);
              if (!sheetContext.mounted) return;
              Navigator.of(sheetContext).pop();
              messenger.showSnackBar(
                SnackBar(
                  content: Text(l10n.text(DriverStrings.checkInDone, <String, Object?>{'count': count})),
                  backgroundColor: const Color(0xFF10B981),
                ),
              );
            } catch (e) {
              if (!sheetContext.mounted) return;
              // Shown in the sheet: a message behind it would not be seen
              setSheet(() {
                busy = false;
                problem = e is TicketProblem ? l10n.text(e.message) : plainError(l10n, e);
              });
            }
          }

          Future<void> scanQr() async {
            final code = await scan(sheetContext);
            if (code == null || !sheetContext.mounted) return;
            input.text = code;
            await verify();
          }

          return Padding(
            padding: EdgeInsets.only(
              left: 20,
              right: 20,
              top: 20,
              bottom: MediaQuery.of(sheetContext).viewInsets.bottom + 20,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Center(child: Icon(Icons.confirmation_number_outlined, size: 54, color: Color(0xFF1677C8))),
                const SizedBox(height: 8),
                Center(
                  child: Text(l10n.text(DriverStrings.scanTitle), textAlign: TextAlign.center, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 18)),
                ),
                const SizedBox(height: 4),
                Center(
                  child: Text(
                    l10n.text(camera ? DriverStrings.scanHelp : DriverStrings.scanHelpNoCamera),
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: Color(0xFF64748B), fontSize: 13),
                  ),
                ),
                const SizedBox(height: 16),
                if (camera) ...[
                  FilledButton.icon(
                    key: const Key('scan-qr'),
                    style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
                    icon: const Icon(Icons.qr_code_scanner),
                    label: Text(l10n.text(DriverStrings.scanQr), style: TextStyle(fontWeight: FontWeight.w700)),
                    onPressed: busy ? null : () => unawaited(scanQr()),
                  ),
                  const SizedBox(height: 16),
                ],
                TextField(
                  key: const Key('ticket-input'),
                  controller: input,
                  onSubmitted: (_) => verify(),
                  decoration: InputDecoration(
                    hintText: l10n.text(DriverStrings.scanHint),
                    errorText: problem,
                    errorMaxLines: 3,
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                  ),
                ),
                const SizedBox(height: 20),
                ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF1677C8),
                    foregroundColor: Colors.white,
                    minimumSize: const Size.fromHeight(50),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  onPressed: busy ? null : verify,
                  child: Text(l10n.text(DriverStrings.verifyCheckIn), style: TextStyle(fontWeight: FontWeight.w700)),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

// ===== 4. DRIVER PROFILE SCREEN (TAB 3) =====
class DriverProfileScreen extends ConsumerWidget {
  const DriverProfileScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final profileAsync = ref.watch(driverProfileProvider);
    final driverName = ref.watch(currentDriverProvider);
    final lang = ref.watch(driverLanguageProvider);
    final l10n = AbraLocalizations.of(context);
    final languages = ref.watch(driverLocaleConfigProvider).languages;
    // Needed again if the Dark mode switch below is brought back.
    // final themeMode = ref.watch(driverThemeModeProvider);
    // final isDark = themeMode == ThemeMode.dark;

    final profile = profileAsync.value ?? <String, dynamic>{};
    final licenceNo = profile['licenceNumber'] as String? ?? profile['licence'] as String? ?? '-';
    final licExp = profile['licenceExpiry'] as String? ?? profile['licExp'] as String? ?? '-';
    final operatorName = profile['operatorName'] as String? ?? '-';
    final phone = profile['phone'] as String? ?? '-';
    // The driver's details (licence, operator, phone), from the server.
    Future<void> refresh() => ref.refreshPage(context, [driverProfileProvider]);

    return Scaffold(
      appBar: AbraTopBar(
        title: l10n.text(DriverStrings.profile),
        onRefresh: refresh,
      ),
      body: AbraPullToRefresh(
        onRefresh: refresh,
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          // Room to scroll the last rows clear of the floating SOS and voice buttons
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 112),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // Avatar + Name card
              Card(
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                child: Padding(
                  padding: const EdgeInsets.all(18),
                  child: Row(
                    children: [
                      CircleAvatar(
                        radius: 30,
                        backgroundColor: AbraColors.navy,
                        child: Text(
                          driverName.isNotEmpty ? driverName[0] : '?',
                          style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: Colors.white),
                        ),
                      ),
                      const SizedBox(width: 16),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              driverName.isNotEmpty ? driverName : l10n.text(DriverStrings.driverWord),
                              style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 18),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              operatorName,
                              style: const TextStyle(color: Color(0xFF1677C8), fontWeight: FontWeight.w600, fontSize: 13),
                            ),
                            Text(phone, style: const TextStyle(color: Color(0xFF64748B), fontSize: 12)),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),

              // Licence card
              Card(
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        l10n.text(DriverStrings.licence),
                        style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
                      ),
                      const SizedBox(height: 12),
                      _kv(l10n.text(DriverStrings.licence), licenceNo),
                      const SizedBox(height: 8),
                      _kv(l10n.text(DriverStrings.validTill), licExp),
                      const SizedBox(height: 8),
                      _kv(l10n.text(DriverStrings.company), operatorName),
                      const SizedBox(height: 8),
                      _kv(l10n.text(DriverStrings.phone), phone),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),

              // Language switcher
              Card(
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        l10n.text(DriverStrings.language),
                        style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
                      ),
                      const SizedBox(height: 12),
                      // The 8 languages of every Abra app, each in its own script
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          for (final language in languages)
                            _langChip(ref, lang, language.tag, language.nativeName),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),

              // Dark mode toggle: switched off for now. To bring it back, remove the
              // comment marks here and on the two lines at the top of build().
              // Card(
              //   shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              //   child: SwitchListTile(
              //     title: Text(l10n.text(DriverStrings.darkMode), style: const TextStyle(fontWeight: FontWeight.w600)),
              //     subtitle: Text(isDark ? l10n.text(DriverStrings.darkActive) : l10n.text(DriverStrings.lightActive),
              //         style: const TextStyle(fontSize: 12, color: Color(0xFF64748B))),
              //     secondary: Icon(isDark ? Icons.dark_mode : Icons.light_mode,
              //         color: isDark ? const Color(0xFF36BDF5) : const Color(0xFF1677C8)),
              //     value: isDark,
              //     activeThumbColor: const Color(0xFF1677C8),
              //     onChanged: (_) => ref.read(driverThemeModeProvider.notifier).toggle(),
              //   ),
              // ),
              // Sign out
              OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  foregroundColor: const Color(0xFFEF4444),
                  side: const BorderSide(color: Color(0xFFFCA5A5)),
                  minimumSize: const Size.fromHeight(50),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                ),
                icon: const Icon(Icons.logout_rounded),
                label: Text(l10n.text(DriverStrings.signOut), style: const TextStyle(fontWeight: FontWeight.w700)),
                // Ends the session on the server and on this device; the app returns to sign-in
                onPressed: () => ref.read(driverAuthStateProvider.notifier).signOut(),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _kv(String label, String value) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(label, style: const TextStyle(color: Color(0xFF64748B), fontSize: 13)),
        Text(value, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
      ],
    );
  }

  Widget _langChip(WidgetRef ref, String current, String code, String label) {
    final selected = current == code;
    return GestureDetector(
      key: ValueKey<String>('driver-language-$code'),
      onTap: () => ref.read(driverLanguageProvider.notifier).set(code),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 200),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        decoration: BoxDecoration(
          color: selected ? AbraColors.navy : const Color(0xFFF1F5F9),
          borderRadius: BorderRadius.circular(10),
          border: Border.all(
            color: selected ? const Color(0xFF1677C8) : const Color(0xFFE2E8F0),
            width: selected ? 2 : 1,
          ),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontWeight: FontWeight.w700,
            fontSize: 13,
            color: selected ? Colors.white : const Color(0xFF334155),
          ),
        ),
      ),
    );
  }
}
