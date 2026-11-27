import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';

final adminTrackingTripsProvider = FutureProvider.autoDispose<List<Map<String, dynamic>>>((ref) async {
  try {
    final client = ref.watch(appDependenciesProvider).apiClient;
    final res = await client.get('admin/tracking/trips');
    final data = res.data;
    if (data is List) {
      return data.map((e) => Map<String, dynamic>.from(e as Map)).toList();
    }
    if (data is Map && data['trips'] is List) {
      return (data['trips'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
    }
    return <Map<String, dynamic>>[];
  } catch (_) {
    return <Map<String, dynamic>>[];
  }
});

/// Live Bus Tracking page matching prototypes/admin_demo_model.html.
class AdminTrackingPage extends ConsumerStatefulWidget {
  const AdminTrackingPage({super.key});

  @override
  ConsumerState<AdminTrackingPage> createState() => _AdminTrackingPageState();
}

class _AdminTrackingPageState extends ConsumerState<AdminTrackingPage> {
  String _selectedOperator = 'ALL';
  String _selectedState = 'ALL';
  String? _selectedTripId;
  StreamSubscription<Map<String, dynamic>>? _liveSub;
  Timer? _refreshTimer;

  @override
  void initState() {
    super.initState();
    final nc = ref.read(appDependenciesProvider).notifications;
    _liveSub = nc.liveEvents.listen((event) {
      final type = event['type'] as String? ?? '';
      if (type == 'tracking.location' || type == 'trip.status-changed') {
        ref.invalidate(adminTrackingTripsProvider);
      }
    });
    // Slow fallback timer when socket is disconnected
    _refreshTimer = Timer.periodic(const Duration(seconds: 30), (_) {
      ref.invalidate(adminTrackingTripsProvider);
    });
  }

  @override
  void dispose() {
    _liveSub?.cancel();
    _refreshTimer?.cancel();
    super.dispose();
  }

  void _showReplayModal(Map<String, dynamic> trip) {
    double progress = ((trip['progress'] as num?)?.toDouble() ?? 40.0).clamp(0.0, 100.0);
    showDialog<void>(
      context: context,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (dialogCtx, setDialogState) {
            return AlertDialog(
              title: Text('Route replay - ${trip['busRegistration'] ?? trip['bus'] ?? 'Bus'}'),
              content: SizedBox(
                width: 500,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Container(
                      height: 180,
                      decoration: BoxDecoration(
                        color: const Color(0xFF0F172A),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Stack(
                        children: [
                          Positioned(
                            left: 20,
                            right: 20,
                            top: 90,
                            child: Container(
                              height: 4,
                              color: const Color(0xFF334155),
                            ),
                          ),
                          Positioned(
                            left: 20,
                            right: 20,
                            top: 90,
                            child: FractionallySizedBox(
                              alignment: Alignment.centerLeft,
                              widthFactor: (progress / 100).clamp(0.0, 1.0),
                              child: Container(
                                height: 4,
                                color: AbraColors.teal,
                              ),
                            ),
                          ),
                          Positioned(
                            left: 20 + ((progress / 100).clamp(0.0, 1.0) * 440),
                            top: 76,
                            child: Container(
                              width: 32,
                              height: 32,
                              decoration: const BoxDecoration(
                                color: AbraColors.blue,
                                shape: BoxShape.circle,
                              ),
                              child: const Icon(Icons.directions_bus, size: 18, color: Colors.white),
                            ),
                          ),
                          Positioned(
                            bottom: 12,
                            left: 16,
                            child: Text(
                              'Position: ${progress.toStringAsFixed(0)}%',
                              style: const TextStyle(color: Colors.white70, fontSize: 13),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 20),
                    const Text('Drag to replay the trip:', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                    Slider(
                      value: progress,
                      min: 0,
                      max: 100,
                      divisions: 100,
                      label: '${progress.toStringAsFixed(0)}%',
                      onChanged: (val) {
                        setDialogState(() => progress = val);
                      },
                    ),
                  ],
                ),
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.of(ctx).pop(),
                  child: const Text('Close'),
                ),
              ],
            );
          },
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final surfaceColor = isDark ? const Color(0xFF13222F) : Colors.white;
    final borderColor = isDark ? const Color(0xFF2A3E50) : const Color(0xFFE2E8F0);
    final tripsAsync = ref.watch(adminTrackingTripsProvider);
    final allTrips = tripsAsync.value ?? <Map<String, dynamic>>[];

    // Extract operator options
    final operatorSet = <String>{};
    for (final t in allTrips) {
      final op = displayText(t['operator'] ?? t['operatorName']);
      if (op.isNotEmpty) operatorSet.add(op);
    }

    // Filter trips
    final filtered = allTrips.where((t) {
      final op = displayText(t['operator'] ?? t['operatorName']);
      final st = '${t['state'] ?? t['status'] ?? 'LIVE'}';
      if (_selectedOperator != 'ALL' && op != _selectedOperator) return false;
      if (_selectedState != 'ALL' && st != _selectedState) return false;
      return true;
    }).toList();

    // Alert for signal lost or delayed
    final needsLook = allTrips.where((t) {
      final st = '${t['state'] ?? t['status'] ?? ''}';
      return st == 'SIGNAL_LOST' || st == 'DELAYED';
    }).toList();

    // Selected trip
    Map<String, dynamic>? selectedTrip;
    if (_selectedTripId != null) {
      selectedTrip = allTrips.where((t) => '${t['tripId'] ?? t['id']}' == _selectedTripId).firstOrNull;
    }
    selectedTrip ??= filtered.firstOrNull;

    return Scaffold(
      backgroundColor: Colors.transparent,
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Breadcrumbs
            Row(
              children: [
                Text(
                  'Operations',
                  style: TextStyle(
                    fontSize: 13,
                    color: isDark ? const Color(0xFF8BA2B9) : const Color(0xFF64748B),
                  ),
                ),
                Text(
                  ' / ',
                  style: TextStyle(
                    fontSize: 13,
                    color: isDark ? const Color(0xFF8BA2B9) : const Color(0xFF64748B),
                  ),
                ),
                Text(
                  'Live tracking',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: isDark ? Colors.white : const Color(0xFF0F172A),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),

            // Header Row with Operator and State Filters
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Live tracking',
                        style: TextStyle(
                          fontSize: 24,
                          fontWeight: FontWeight.bold,
                          color: isDark ? Colors.white : const Color(0xFF0F172A),
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Every running bus. Real-time telemetry, location and speed.',
                        style: TextStyle(
                          fontSize: 14,
                          color: isDark ? const Color(0xFF8BA2B9) : const Color(0xFF64748B),
                        ),
                      ),
                    ],
                  ),
                ),
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      decoration: BoxDecoration(
                        color: surfaceColor,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: borderColor),
                      ),
                      child: DropdownButton<String>(
                        value: _selectedOperator,
                        underline: const SizedBox(),
                        items: [
                          const DropdownMenuItem(value: 'ALL', child: Text('All operators')),
                          ...operatorSet.map((op) => DropdownMenuItem(value: op, child: Text(op))),
                        ],
                        onChanged: (val) {
                          if (val != null) setState(() => _selectedOperator = val);
                        },
                      ),
                    ),
                    const SizedBox(width: 8),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      decoration: BoxDecoration(
                        color: surfaceColor,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: borderColor),
                      ),
                      child: DropdownButton<String>(
                        value: _selectedState,
                        underline: const SizedBox(),
                        items: const [
                          DropdownMenuItem(value: 'ALL', child: Text('All statuses')),
                          DropdownMenuItem(value: 'LIVE', child: Text('Live')),
                          DropdownMenuItem(value: 'DELAYED', child: Text('Delayed')),
                          DropdownMenuItem(value: 'SIGNAL_LOST', child: Text('Signal lost')),
                        ],
                        onChanged: (val) {
                          if (val != null) setState(() => _selectedState = val);
                        },
                      ),
                    ),
                  ],
                ),
              ],
            ),
            const SizedBox(height: 16),

            // Warning banner if any bus needs a look
            if (needsLook.isNotEmpty) ...[
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: AbraColors.dangerContainer,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: AbraColors.danger.withValues(alpha: 0.3)),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.warning_amber_rounded, color: AbraColors.danger, size: 20),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        '${needsLook.length} bus(es) need a look: ${needsLook.map((e) => "${e['busRegistration'] ?? e['bus'] ?? 'Bus'} (${e['state'] ?? 'ALERT'})").join(', ')}',
                        style: const TextStyle(fontWeight: FontWeight.w700, color: AbraColors.danger, fontSize: 13),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
            ],

            if (filtered.isEmpty)
              Container(
                height: 400,
                decoration: BoxDecoration(
                  color: surfaceColor,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: borderColor),
                ),
                child: const Center(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Icon(Icons.near_me_outlined, size: 48, color: AbraColors.textDisabled),
                      SizedBox(height: AbraSpacing.md),
                      Text(
                        'No active tracked buses right now.',
                        style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16),
                      ),
                      SizedBox(height: 4),
                      Text('Change the filters or wait for upcoming departures.', style: TextStyle(color: AbraColors.textSecondary, fontSize: 13)),
                    ],
                  ),
                ),
              )
            else
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // Left: Map Radar / Visual Overview
                  Expanded(
                    flex: 3,
                    child: Container(
                      height: 520,
                      decoration: BoxDecoration(
                        color: surfaceColor,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: borderColor),
                      ),
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              const Text('Live Telemetry Radar', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                              Text('${filtered.length} active', style: const TextStyle(color: AbraColors.textSecondary, fontSize: 13)),
                            ],
                          ),
                          const SizedBox(height: 12),
                          Expanded(
                            child: Container(
                              decoration: BoxDecoration(
                                color: isDark ? const Color(0xFF0F172A) : const Color(0xFFF1F5F9),
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Stack(
                                children: [
                                  Center(
                                    child: Icon(
                                      Icons.map_outlined,
                                      size: 140,
                                      color: isDark ? Colors.white10 : Colors.black12,
                                    ),
                                  ),
                                  ...filtered.asMap().entries.map((entry) {
                                    final idx = entry.key;
                                    final trip = entry.value;
                                    final progress = ((trip['progress'] as num?)?.toDouble() ?? 30.0).clamp(5.0, 95.0);
                                    final isSelected = selectedTrip != null && '${selectedTrip['tripId'] ?? selectedTrip['id']}' == '${trip['tripId'] ?? trip['id']}';
                                    final st = '${trip['state'] ?? 'LIVE'}';
                                    final dotColor = st == 'SIGNAL_LOST'
                                        ? AbraColors.danger
                                        : (st == 'DELAYED' ? AbraColors.orange : AbraColors.teal);

                                    return Positioned(
                                      left: (progress * 4.5) % 360 + 20,
                                      top: (idx * 60) % 360 + 30,
                                      child: GestureDetector(
                                        onTap: () {
                                          setState(() => _selectedTripId = '${trip['tripId'] ?? trip['id']}');
                                        },
                                        child: Container(
                                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                          decoration: BoxDecoration(
                                            color: isSelected ? AbraColors.blue : surfaceColor,
                                            borderRadius: BorderRadius.circular(16),
                                            border: Border.all(color: dotColor, width: 2),
                                            boxShadow: [
                                              BoxShadow(
                                                color: Colors.black.withValues(alpha: 0.1),
                                                blurRadius: 4,
                                              ),
                                            ],
                                          ),
                                          child: Row(
                                            mainAxisSize: MainAxisSize.min,
                                            children: [
                                              Container(
                                                width: 8,
                                                height: 8,
                                                decoration: BoxDecoration(
                                                  color: dotColor,
                                                  shape: BoxShape.circle,
                                                ),
                                              ),
                                              const SizedBox(width: 4),
                                              Text(
                                                '${trip['busRegistration'] ?? trip['bus'] ?? 'Bus'}',
                                                style: TextStyle(
                                                  fontSize: 11,
                                                  fontWeight: FontWeight.bold,
                                                  color: isSelected ? Colors.white : (isDark ? Colors.white : Colors.black87),
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                      ),
                                    );
                                  }),
                                ],
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(width: 16),

                  // Right: Bus List
                  Expanded(
                    flex: 2,
                    child: Container(
                      height: 520,
                      decoration: BoxDecoration(
                        color: surfaceColor,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: borderColor),
                      ),
                      child: ListView.separated(
                        padding: const EdgeInsets.all(12),
                        itemCount: filtered.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 8),
                        itemBuilder: (context, i) {
                          final trip = filtered[i];
                          final id = '${trip['tripId'] ?? trip['id']}';
                          final isSelected = selectedTrip != null && '${selectedTrip['tripId'] ?? selectedTrip['id']}' == id;
                          final progress = ((trip['progress'] as num?)?.toDouble() ?? 0.0).clamp(0.0, 100.0);
                          final st = '${trip['state'] ?? 'LIVE'}';
                          final speed = trip['speed'] ?? 0;
                          final route = displayText(trip['route'] ?? trip['routeName']);
                          final op = displayText(trip['operator'] ?? trip['operatorName']);

                          return InkWell(
                            onTap: () {
                              setState(() => _selectedTripId = id);
                            },
                            borderRadius: BorderRadius.circular(8),
                            child: Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: isSelected
                                    ? (isDark ? const Color(0xFF1E3A5F) : const Color(0xFFEEF6FF))
                                    : surfaceColor,
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(
                                  color: isSelected ? AbraColors.blue : borderColor,
                                  width: isSelected ? 2 : 1,
                                ),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                    children: [
                                      Text(
                                        '${trip['busRegistration'] ?? trip['bus'] ?? 'Bus'}',
                                        style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                                      ),
                                      Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                        decoration: BoxDecoration(
                                          color: st == 'SIGNAL_LOST'
                                              ? AbraColors.dangerContainer
                                              : (st == 'DELAYED' ? AbraColors.orangeContainer : AbraColors.tealContainer),
                                          borderRadius: BorderRadius.circular(4),
                                        ),
                                        child: Text(
                                          st,
                                          style: TextStyle(
                                            fontSize: 10,
                                            fontWeight: FontWeight.bold,
                                            color: st == 'SIGNAL_LOST'
                                                ? AbraColors.danger
                                                : (st == 'DELAYED' ? AbraColors.orange : AbraColors.teal),
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    '$route - $op',
                                    style: const TextStyle(color: AbraColors.textSecondary, fontSize: 12),
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                  const SizedBox(height: 8),
                                  LinearProgressIndicator(
                                    value: progress / 100,
                                    backgroundColor: isDark ? Colors.white10 : Colors.black12,
                                    valueColor: const AlwaysStoppedAnimation<Color>(AbraColors.blue),
                                    minHeight: 4,
                                    borderRadius: BorderRadius.circular(2),
                                  ),
                                  const SizedBox(height: 6),
                                  Row(
                                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                    children: [
                                      Text('$speed km/h', style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 11)),
                                      Text('Progress ${progress.toStringAsFixed(0)}%', style: const TextStyle(color: AbraColors.textSecondary, fontSize: 11)),
                                    ],
                                  ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
                    ),
                  ),
                ],
              ),

            // Detail Card for Selected Trip
            if (selectedTrip != null) ...[
              const SizedBox(height: 20),
              Container(
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  color: surfaceColor,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: borderColor),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text(
                            '${displayText(selectedTrip['busRegistration'] ?? selectedTrip['bus'], fallback: 'Bus')} - ${displayText(selectedTrip['route'], fallback: 'Route')}',
                            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Row(
                          children: [
                            OutlinedButton.icon(
                              onPressed: () => _showReplayModal(selectedTrip!),
                              icon: const Icon(Icons.history, size: 16),
                              label: const Text('Replay route'),
                            ),
                            const SizedBox(width: 8),
                            ElevatedButton.icon(
                              onPressed: () {
                                final phone = selectedTrip!['driverPhone'] ?? selectedTrip['driver'] ?? 'Driver';
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(content: Text('Calling driver: $phone...')),
                                );
                              },
                              icon: const Icon(Icons.phone, size: 16),
                              label: const Text('Call driver'),
                              style: ElevatedButton.styleFrom(
                                backgroundColor: AbraColors.blue,
                                foregroundColor: Colors.white,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                    const SizedBox(height: 16),
                    Row(
                      children: [
                        _buildMetricBox('Speed', '${selectedTrip['speed'] ?? 0} km/h', Icons.speed, isDark),
                        const SizedBox(width: 12),
                        _buildMetricBox('ETA at destination', '${selectedTrip['eta'] ?? 'On time'}', Icons.access_time, isDark),
                        const SizedBox(width: 12),
                        _buildMetricBox('Passengers checked in', '${selectedTrip['checkedIn'] ?? 0}/${selectedTrip['totalPax'] ?? selectedTrip['pax'] ?? 0}', Icons.people_outline, isDark),
                      ],
                    ),
                    const SizedBox(height: 16),
                    Wrap(
                      spacing: 24,
                      runSpacing: 8,
                      children: [
                        _buildKv('Operator', displayText(selectedTrip['operator'] ?? selectedTrip['operatorName'], fallback: '-')),
                        _buildKv('Driver', displayText(selectedTrip['driverName'] ?? selectedTrip['driver'], fallback: '-')),
                        _buildKv('State', '${selectedTrip['state'] ?? selectedTrip['status'] ?? 'LIVE'}'),
                        _buildKv('Last signal', '${selectedTrip['lastSignal'] ?? selectedTrip['ping'] ?? 'Just now'}'),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildMetricBox(String label, String value, IconData icon, bool isDark) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: isDark ? const Color(0xFF0F172A) : const Color(0xFFF8FAFC),
          borderRadius: BorderRadius.circular(8),
        ),
        child: Row(
          children: [
            Icon(icon, size: 24, color: AbraColors.blue),
            const SizedBox(width: 12),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(value, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                const SizedBox(height: 2),
                Text(label, style: const TextStyle(color: AbraColors.textSecondary, fontSize: 12)),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildKv(String key, String value) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text('$key: ', style: const TextStyle(color: AbraColors.textSecondary, fontSize: 13)),
        Text(value, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
      ],
    );
  }
}
