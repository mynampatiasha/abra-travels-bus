import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_theme/shared_theme.dart';
import '../../app/providers.dart';
import '../../core/widgets/portal_section_title.dart';
import '../../core/widgets/portal_status_chip.dart';

final clientLiveBusesProvider = FutureProvider.autoDispose<Map<String, dynamic>>((ref) async {
  try {
    final client = ref.watch(appDependenciesProvider).apiClient;
    final res = await client.get('/client/live');
    final data = res.data;
    if (data is List) {
      return {
        'buses': data,
        'sos': <dynamic>[],
      };
    }
    if (data is Map<String, dynamic>) {
      return {
        'buses': data['buses'] as List<dynamic>? ?? <dynamic>[],
        'sos': data['sos'] as List<dynamic>? ?? <dynamic>[],
      };
    }
    return {'buses': <dynamic>[], 'sos': <dynamic>[]};
  } catch (_) {
    return {'buses': <dynamic>[], 'sos': <dynamic>[]};
  }
});

class ClientLiveTrackingScreen extends ConsumerStatefulWidget {
  const ClientLiveTrackingScreen({super.key});

  @override
  ConsumerState<ClientLiveTrackingScreen> createState() => _ClientLiveTrackingScreenState();
}

class _ClientLiveTrackingScreenState extends ConsumerState<ClientLiveTrackingScreen> {
  StreamSubscription<Map<String, dynamic>>? _liveSub;
  Timer? _refreshTimer;

  @override
  void initState() {
    super.initState();
    final nc = ref.read(appDependenciesProvider).notifications;
    _liveSub = nc.liveEvents.listen((event) {
      final type = event['type'] as String? ?? '';
      if (type == 'tracking.location' || type == 'trip.status-changed' || type.startsWith('sos.')) {
        ref.invalidate(clientLiveBusesProvider);
      }
    });
    // Slow fallback timer when socket is disconnected
    _refreshTimer = Timer.periodic(const Duration(seconds: 30), (_) {
      ref.invalidate(clientLiveBusesProvider);
    });
  }

  @override
  void dispose() {
    _liveSub?.cancel();
    _refreshTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final liveAsync = ref.watch(clientLiveBusesProvider);
    final data = liveAsync.value ?? {'buses': <dynamic>[], 'sos': <dynamic>[]};
    final buses = (data['buses'] as List<dynamic>?) ?? [];
    final sosList = (data['sos'] as List<dynamic>?) ?? [];

    final activeSos = sosList.where((s) {
      if (s is! Map<String, dynamic>) return false;
      final status = s['status'] as String? ?? '';
      return ['NEW', 'ACKNOWLEDGED', 'RESPONDING', 'ESCALATED'].contains(status);
    }).toList();

    return LayoutBuilder(
      builder: (context, constraints) {
        final isWide = constraints.maxWidth > 900;

        return SingleChildScrollView(
          padding: const EdgeInsets.all(AbraSpacing.xxl),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const PortalSectionTitle(
                title: 'Live buses and safety',
                subtitle: 'Where your running buses are, and any SOS from passengers.',
                breadcrumbs: ['Operations', 'Live'],
              ),
              const SizedBox(height: AbraSpacing.lg),

              // Active SOS Banners
              for (final s in activeSos) ...[
                if (s is Map<String, dynamic>)
                  Container(
                    margin: const EdgeInsets.only(bottom: AbraSpacing.md),
                    padding: const EdgeInsets.all(AbraSpacing.md),
                    decoration: BoxDecoration(
                      color: AbraColors.dangerContainer,
                      borderRadius: BorderRadius.circular(AbraRadius.md),
                      border: Border.all(color: AbraColors.danger.withValues(alpha: 0.3)),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Icon(Icons.warning_amber_rounded, color: AbraColors.danger, size: 22),
                        const SizedBox(width: AbraSpacing.sm),
                        Expanded(
                          child: RichText(
                            text: TextSpan(
                              style: const TextStyle(color: AbraColors.danger, fontSize: 13, height: 1.4),
                              children: [
                                const TextSpan(text: 'SOS from ', style: TextStyle(fontWeight: FontWeight.bold)),
                                TextSpan(text: '${displayText(s['customer'] ?? s['reportedByName'], fallback: 'Passenger')} ', style: const TextStyle(fontWeight: FontWeight.w800)),
                                TextSpan(text: 'on ${displayText(s['trip'] ?? s['tripId'])} (${displayText(s['route'])}): '),
                                TextSpan(text: '${s['note'] ?? s['reason'] ?? ''}. ', style: const TextStyle(fontStyle: FontStyle.italic)),
                                const TextSpan(text: "Abra's safety team is handling it. Status: "),
                                TextSpan(
                                  text: '${s['status'] ?? 'NEW'}.',
                                  style: const TextStyle(fontWeight: FontWeight.bold),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
              ],

              // Grid: Left Map Telemetry & Right Running Now
              if (isWide)
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(flex: 3, child: _buildMapCard(context, buses)),
                    const SizedBox(width: AbraSpacing.xl),
                    Expanded(flex: 2, child: _buildRunningNowCard(context, buses)),
                  ],
                )
              else ...[
                _buildMapCard(context, buses),
                const SizedBox(height: AbraSpacing.lg),
                _buildRunningNowCard(context, buses),
              ],

              const SizedBox(height: AbraSpacing.xl),

              // SOS History Table
              _buildSosHistoryCard(context, sosList),
            ],
          ),
        );
      },
    );
  }

  Widget _buildMapCard(BuildContext context, List<dynamic> buses) {
    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(AbraRadius.lg),
        border: Border.all(color: AbraColors.border),
        boxShadow: AbraShadows.soft,
      ),
      padding: const EdgeInsets.all(AbraSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                children: [
                  const Icon(Icons.map_outlined, size: 20, color: AbraColors.teal),
                  const SizedBox(width: 8),
                  Text('Telemetry & GPS Map', style: Theme.of(context).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                ],
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(
                  color: AbraColors.skyContainer,
                  borderRadius: BorderRadius.circular(AbraRadius.sm),
                ),
                child: Text(
                  '${buses.length} Active Bus${buses.length == 1 ? '' : 'es'}',
                  style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: AbraColors.deepBlue),
                ),
              ),
            ],
          ),
          const SizedBox(height: AbraSpacing.md),
          Container(
            height: 340,
            width: double.infinity,
            decoration: BoxDecoration(
              color: AbraColors.navyContainer,
              borderRadius: BorderRadius.circular(AbraRadius.md),
              border: Border.all(color: AbraColors.border),
            ),
            child: buses.isEmpty
                ? const Center(
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(Icons.map_outlined, size: 48, color: AbraColors.textDisabled),
                        SizedBox(height: 12),
                        Text(
                          'No active live buses right now.',
                          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: AbraColors.textPrimary),
                        ),
                      ],
                    ),
                  )
                : ListView.builder(
                    padding: const EdgeInsets.all(16),
                    itemCount: buses.length,
                    itemBuilder: (context, idx) {
                      final b = buses[idx] as Map<String, dynamic>;
                      final reg = b['busRegistration'] ?? b['bus'] ?? 'Bus';
                      final route = b['route'] is Map
                          ? '${(b['route'] as Map)['from']} → ${(b['route'] as Map)['to']}'
                          : '${b['route'] ?? ''}';
                      final speed = b['speed'] ?? 0;
                      return Card(
                        color: Colors.white,
                        margin: const EdgeInsets.only(bottom: 12),
                        child: ListTile(
                          leading: const CircleAvatar(
                            backgroundColor: AbraColors.tealContainer,
                            child: Icon(Icons.directions_bus, color: AbraColors.teal),
                          ),
                          title: Text('$reg · $route', style: const TextStyle(fontWeight: FontWeight.bold)),
                          subtitle: Text('Speed: $speed km/h · State: ${b['state'] ?? 'LIVE'}'),
                          trailing: PortalStatusChip(status: '${b['state'] ?? 'LIVE'}'),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildRunningNowCard(BuildContext context, List<dynamic> buses) {
    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(AbraRadius.lg),
        border: Border.all(color: AbraColors.border),
        boxShadow: AbraShadows.soft,
      ),
      padding: const EdgeInsets.all(AbraSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('Running now (${buses.length})', style: Theme.of(context).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
              Container(
                width: 8,
                height: 8,
                decoration: const BoxDecoration(color: AbraColors.teal, shape: BoxShape.circle),
              ),
            ],
          ),
          const SizedBox(height: AbraSpacing.md),
          if (buses.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 32),
              child: Center(
                child: Text(
                  'No active trips running right now.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: AbraColors.textSecondary, fontSize: 13, fontWeight: FontWeight.w600),
                ),
              ),
            )
          else
            for (final l in buses) ...[
              if (l is Map<String, dynamic>)
                _buildBusRow(context, l),
            ],
        ],
      ),
    );
  }

  Widget _buildBusRow(BuildContext context, Map<String, dynamic> l) {
    final bus = l['busRegistration'] ?? l['bus'] ?? 'Bus';
    final route = l['route'] is Map
        ? '${(l['route'] as Map)['from']} → ${(l['route'] as Map)['to']}'
        : '${l['route'] ?? ''}';
    final driver = l['driverName'] ?? l['driver'] ?? 'Driver';
    final speed = l['speed'] ?? 0;
    final progress = ((l['progress'] as num?) ?? 50) / 100;
    final state = l['state'] ?? 'LIVE';

    return Container(
      margin: const EdgeInsets.only(bottom: AbraSpacing.sm),
      padding: const EdgeInsets.all(AbraSpacing.md),
      decoration: BoxDecoration(
        color: AbraColors.lightGray,
        borderRadius: BorderRadius.circular(AbraRadius.md),
        border: Border.all(color: AbraColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('$bus', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
              PortalStatusChip(status: '$state'),
            ],
          ),
          const SizedBox(height: 4),
          Text('$route · $driver', style: const TextStyle(color: AbraColors.textSecondary, fontSize: 12)),
          const SizedBox(height: 10),
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: LinearProgressIndicator(
              value: progress.clamp(0.0, 1.0),
              backgroundColor: AbraColors.border,
              valueColor: const AlwaysStoppedAnimation<Color>(AbraColors.teal),
              minHeight: 6,
            ),
          ),
          const SizedBox(height: 10),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                '$speed km/h',
                style: const TextStyle(fontSize: 12, color: AbraColors.textSecondary),
              ),
              OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  visualDensity: VisualDensity.compact,
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                ),
                icon: const Icon(Icons.phone, size: 14),
                label: const Text('Call'),
                onPressed: () {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text('Calling $driver ($bus)...')),
                  );
                },
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildSosHistoryCard(BuildContext context, List<dynamic> sosList) {
    return Container(
      width: double.infinity,
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(AbraRadius.lg),
        border: Border.all(color: AbraColors.border),
        boxShadow: AbraShadows.soft,
      ),
      padding: const EdgeInsets.all(AbraSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('SOS history', style: Theme.of(context).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
          const SizedBox(height: AbraSpacing.md),
          if (sosList.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 24),
              child: Center(child: Text('No SOS alerts reported.', style: TextStyle(color: AbraColors.textSecondary, fontWeight: FontWeight.w600))),
            )
          else
            SizedBox(
              width: double.infinity,
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: DataTable(
                  headingTextStyle: const TextStyle(fontWeight: FontWeight.w700, color: AbraColors.textPrimary, fontSize: 13),
                  dataTextStyle: const TextStyle(color: AbraColors.textPrimary, fontSize: 13),
                  columns: const [
                    DataColumn(label: Text('When')),
                    DataColumn(label: Text('Passenger')),
                    DataColumn(label: Text('Trip')),
                    DataColumn(label: Text('Problem')),
                    DataColumn(label: Text('Status')),
                  ],
                  rows: sosList.map((item) {
                    final s = item as Map<String, dynamic>;
                    return DataRow(
                      cells: [
                        DataCell(Text('${s['reportedAt'] ?? s['at'] ?? 'Recently'}')),
                        DataCell(Text(displayText(s['customer'] ?? s['reportedByName'], fallback: 'Passenger'), style: const TextStyle(fontWeight: FontWeight.w700))),
                        DataCell(Text(displayText(s['trip'] ?? s['tripId']))),
                        DataCell(Text('${s['note'] ?? s['reason'] ?? ''}')),
                        DataCell(PortalStatusChip(status: '${s['status'] ?? 'NEW'}')),
                      ],
                    );
                  }).toList(),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
