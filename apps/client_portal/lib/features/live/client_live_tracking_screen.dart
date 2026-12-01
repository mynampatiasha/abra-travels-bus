import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/providers.dart';
import '../../core/widgets/portal_section_title.dart';
import '../../core/widgets/portal_status_chip.dart';
import 'live_buses_map.dart';

final clientLiveBusesProvider = FutureProvider.autoDispose<Map<String, dynamic>>((ref) async {
  // A failure stays a failure: it must not look like "no buses"
  final client = ref.watch(appDependenciesProvider).apiClient;
  final res = await client.get('/client/live');
  final data = res.data;
  if (data is List) {
    return {'buses': data, 'sos': null};
  }
  if (data is Map<String, dynamic>) {
    return {'buses': data['buses'] as List<dynamic>? ?? <dynamic>[], 'sos': data['sos']};
  }
  return {'buses': <dynamic>[], 'sos': null};
});

/// The operator's SOS alerts. Null when they could not be loaded, which the screen says.
final clientSosProvider = FutureProvider.autoDispose<List<dynamic>?>((ref) async {
  try {
    final res = await ref.watch(appDependenciesProvider).apiClient.get('/client/sos');
    return res.data is List ? res.data as List<dynamic> : null;
  } catch (_) {
    return null;
  }
});

const _openSos = {'NEW', 'TRIGGERED', 'ACKNOWLEDGED', 'RESPONDING', 'ESCALATED'};

class ClientLiveTrackingScreen extends ConsumerStatefulWidget {
  const ClientLiveTrackingScreen({super.key});

  @override
  ConsumerState<ClientLiveTrackingScreen> createState() => _ClientLiveTrackingScreenState();
}

class _ClientLiveTrackingScreenState extends ConsumerState<ClientLiveTrackingScreen> {
  StreamSubscription<Map<String, dynamic>>? _liveSub;
  Timer? _refreshTimer;
  Timer? _throttle;
  String? _selectedTripId;
  String _search = '';
  DateTime? _updatedAt;

  @override
  void initState() {
    super.initState();
    final nc = ref.read(appDependenciesProvider).notifications;
    _liveSub = nc.liveEvents.listen((event) {
      final type = event['type'] as String? ?? '';
      if (type.startsWith('sos.') || type == 'trip.status-changed') {
        _refresh();
      } else if (type == 'tracking.location') {
        // A fleet sends many positions: reload at most once every 5 seconds
        _throttle ??= Timer(const Duration(seconds: 5), () {
          _throttle = null;
          ref.invalidate(clientLiveBusesProvider);
        });
      }
    });
    // Fallback when the live connection is down
    _refreshTimer = Timer.periodic(const Duration(seconds: 30), (_) => _refresh());
  }

  @override
  void dispose() {
    _liveSub?.cancel();
    _refreshTimer?.cancel();
    _throttle?.cancel();
    super.dispose();
  }

  void _refresh() {
    ref.invalidate(clientLiveBusesProvider);
    ref.invalidate(clientSosProvider);
  }

  Future<void> _launch(Uri uri, String failed) async {
    var opened = false;
    try {
      opened = await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {}
    if (!opened && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(failed)));
    }
  }

  void _call(String phone) => _launch(Uri(scheme: 'tel', path: phone), 'Dial $phone from your phone.');

  void _openInMaps(num lat, num lng) => _launch(
    Uri.https('www.google.com', '/maps/search/', {'api': '1', 'query': '$lat,$lng'}),
    'Location: $lat, $lng',
  );

  @override
  Widget build(BuildContext context) {
    ref.listen(clientLiveBusesProvider, (_, next) {
      if (next.hasValue && !next.isLoading && !next.hasError) {
        setState(() => _updatedAt = DateTime.now());
      }
    });
    final liveAsync = ref.watch(clientLiveBusesProvider);
    final sosAsync = ref.watch(clientSosProvider);
    final data = liveAsync.value ?? {'buses': <dynamic>[], 'sos': null};
    final buses = (data['buses'] as List<dynamic>?) ?? [];
    final embedded = data['sos'] as List<dynamic>?;
    final fetched = sosAsync.value;
    final sosList = <dynamic>[...?embedded, ...?fetched];
    final sosKnown = embedded != null || fetched != null;
    final activeSos = sosList
        .whereType<Map<String, dynamic>>()
        .where((s) => _openSos.contains('${s['status']}'))
        .toList();

    final query = _search.trim().toLowerCase();
    final shown = buses.whereType<Map<String, dynamic>>().where((b) {
      if (query.isEmpty) return true;
      return ['${b['busRegistration'] ?? b['bus']}', _routeOf(b), '${b['driverName']}']
          .any((v) => v.toLowerCase().contains(query));
    }).toList();

    return LayoutBuilder(
      builder: (context, constraints) {
        final isWide = constraints.maxWidth > 900;
        final pad = constraints.maxWidth > 600 ? AbraSpacing.xxl : AbraSpacing.md;

        return RefreshIndicator(
          onRefresh: () async => _refresh(),
          child: SingleChildScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: EdgeInsets.all(pad),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const PortalSectionTitle(
                  title: 'Live buses and safety',
                  subtitle: 'Where your running buses are, and any SOS from passengers.',
                  breadcrumbs: ['Operations', 'Live'],
                ),
                const SizedBox(height: AbraSpacing.md),
                Wrap(
                  spacing: AbraSpacing.sm,
                  runSpacing: AbraSpacing.sm,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    FilledButton.icon(
                      onPressed: _refresh,
                      icon: const Icon(Icons.refresh, size: 18),
                      label: const Text('Refresh'),
                    ),
                    if (liveAsync.isLoading)
                      const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                    else if (_updatedAt != null)
                      Text('Updated ${_clock(_updatedAt!)}', style: Theme.of(context).textTheme.bodySmall),
                    _count('Live', _countOf(buses, 'LIVE'), AbraColors.tealContainer, AbraColors.tealDark),
                    _count('Delayed', _countOf(buses, 'DELAYED'), AbraColors.orangeContainer, AbraColors.orangeDark),
                    _count('Signal lost', _countOf(buses, 'SIGNAL_LOST'), AbraColors.dangerContainer, AbraColors.danger),
                    if (activeSos.isNotEmpty)
                      _count('Open SOS', activeSos.length, AbraColors.danger, Colors.white),
                  ],
                ),
                const SizedBox(height: AbraSpacing.lg),
                if (liveAsync.hasError) ...[
                  Row(
                    children: [
                      const Icon(Icons.cloud_off, color: AbraColors.danger),
                      const SizedBox(width: 8),
                      const Expanded(child: Text('Could not load live buses.')),
                      TextButton(onPressed: _refresh, child: const Text('Try again')),
                    ],
                  ),
                  const SizedBox(height: AbraSpacing.md),
                ],
                for (final s in activeSos) _sosBanner(s),
                if (!sosKnown && !sosAsync.isLoading) ...[
                  const Text(
                    'SOS alerts could not be loaded. Do not assume there are none.',
                    style: TextStyle(color: AbraColors.danger, fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: AbraSpacing.md),
                ],
                if (isWide)
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(flex: 3, child: _mapCard(context, buses, activeSos, 520)),
                      const SizedBox(width: AbraSpacing.xl),
                      Expanded(flex: 2, child: _runningCard(context, buses, shown)),
                    ],
                  )
                else ...[
                  _mapCard(context, buses, activeSos, 380),
                  const SizedBox(height: AbraSpacing.lg),
                  _runningCard(context, buses, shown),
                ],
                const SizedBox(height: AbraSpacing.xl),
                if (sosKnown) _sosHistory(context, sosList),
              ],
            ),
          ),
        );
      },
    );
  }

  static String _clock(DateTime t) =>
      '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}:${t.second.toString().padLeft(2, '0')}';

  static int _countOf(List<dynamic> buses, String status) =>
      buses.whereType<Map<dynamic, dynamic>>().where((b) => b['status'] == status).length;

  static String _routeOf(Map<String, dynamic> b) => b['route'] is Map
      ? '${(b['route'] as Map)['from']} → ${(b['route'] as Map)['to']}'
      : '${b['route'] ?? ''}';

  Widget _count(String label, int value, Color background, Color foreground) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
    decoration: BoxDecoration(color: background, borderRadius: BorderRadius.circular(AbraRadius.pill)),
    child: Text('$label $value', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: foreground)),
  );

  Widget _sosBanner(Map<String, dynamic> s) {
    final lat = s['latitude'], lng = s['longitude'];
    final phone = '${s['driverPhone'] ?? ''}';
    return Container(
      margin: const EdgeInsets.only(bottom: AbraSpacing.md),
      padding: const EdgeInsets.all(AbraSpacing.md),
      decoration: BoxDecoration(
        color: AbraColors.dangerContainer,
        borderRadius: BorderRadius.circular(AbraRadius.md),
        border: Border.all(color: AbraColors.danger.withValues(alpha: 0.3)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Icon(Icons.warning_amber_rounded, color: AbraColors.danger, size: 22),
              const SizedBox(width: AbraSpacing.sm),
              Expanded(
                child: Text.rich(
                  TextSpan(
                    style: const TextStyle(color: AbraColors.danger, fontSize: 13, height: 1.4),
                    children: [
                      TextSpan(
                        text: 'SOS from ${displayText(s['customer'] ?? s['reportedByName'], fallback: 'Passenger')} ',
                        style: const TextStyle(fontWeight: FontWeight.w800),
                      ),
                      TextSpan(text: 'on ${displayText(s['trip'] ?? s['tripId'])} (${displayText(s['route'])}): '),
                      TextSpan(text: '${s['note'] ?? s['reason'] ?? ''}. ', style: const TextStyle(fontStyle: FontStyle.italic)),
                      TextSpan(text: "Abra's safety team is handling it. Status: ${s['status']}."),
                    ],
                  ),
                ),
              ),
            ],
          ),
          if (phone.isNotEmpty || (lat is num && lng is num))
            Wrap(
              spacing: AbraSpacing.sm,
              children: [
                if (phone.isNotEmpty)
                  TextButton.icon(
                    onPressed: () => _call(phone),
                    icon: const Icon(Icons.phone, size: 16),
                    label: const Text('Call driver'),
                  ),
                if (lat is num && lng is num)
                  TextButton.icon(
                    onPressed: () => _openInMaps(lat, lng),
                    icon: const Icon(Icons.place_outlined, size: 16),
                    label: const Text('Open location'),
                  ),
              ],
            ),
        ],
      ),
    );
  }

  BoxDecoration get _card => BoxDecoration(
    color: Colors.white,
    borderRadius: BorderRadius.circular(AbraRadius.lg),
    border: Border.all(color: AbraColors.border),
    boxShadow: AbraShadows.soft,
  );

  Widget _mapCard(BuildContext context, List<dynamic> buses, List<Map<String, dynamic>> sos, double height) {
    return Container(
      decoration: _card,
      padding: const EdgeInsets.all(AbraSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.map_outlined, size: 20, color: AbraColors.teal),
              const SizedBox(width: 8),
              Expanded(
                child: Text('Live map', style: Theme.of(context).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
              ),
              Text('${buses.length} Active Bus${buses.length == 1 ? '' : 'es'}', style: Theme.of(context).textTheme.bodySmall),
            ],
          ),
          const SizedBox(height: AbraSpacing.sm),
          Container(
            height: height,
            width: double.infinity,
            decoration: BoxDecoration(
              color: AbraColors.navyContainer,
              borderRadius: BorderRadius.circular(AbraRadius.md),
              border: Border.all(color: AbraColors.border),
            ),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(AbraRadius.md),
              child: LiveBusesMap(
                buses: buses,
                alerts: sos,
                selectedTripId: _selectedTripId,
                onSelect: (id) => setState(() => _selectedTripId = id),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _runningCard(BuildContext context, List<dynamic> buses, List<Map<String, dynamic>> shown) {
    return Container(
      width: double.infinity,
      decoration: _card,
      padding: const EdgeInsets.all(AbraSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Running now (${buses.length})', style: Theme.of(context).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
          const SizedBox(height: AbraSpacing.md),
          if (buses.length > 3) ...[
            TextField(
              onChanged: (v) => setState(() => _search = v),
              decoration: const InputDecoration(
                isDense: true,
                prefixIcon: Icon(Icons.search, size: 20),
                hintText: 'Search bus, route or driver',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: AbraSpacing.md),
          ],
          if (buses.isEmpty && !liveAsyncHasError)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 32),
              child: Center(
                child: Text(
                  'No active live buses right now.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: AbraColors.textSecondary, fontSize: 13, fontWeight: FontWeight.w600),
                ),
              ),
            )
          else if (shown.isEmpty && buses.isNotEmpty)
            const Text('No bus matches your search.')
          else
            for (final b in shown) _busRow(context, b),
        ],
      ),
    );
  }

  bool get liveAsyncHasError => ref.read(clientLiveBusesProvider).hasError;

  Widget _busRow(BuildContext context, Map<String, dynamic> l) {
    final id = '${l['tripId']}';
    final selected = id == _selectedTripId;
    final bus = l['busRegistration'] ?? l['bus'] ?? 'Bus';
    final driver = l['driverName'] ?? 'Driver not assigned';
    final percent = l['progressPercent'] as num?;
    final state = l['status'] ?? 'SIGNAL_LOST';
    final seconds = (l['lastSeenSecondsAgo'] as num?)?.toInt();
    final seen = l['hasPosition'] == false || seconds == null
        ? 'No location yet'
        : seconds < 60
        ? 'Updated ${seconds}s ago'
        : 'Updated ${seconds ~/ 60} min ago';
    final next = l['nextStopName'];
    final eta = l['etaMinutes'];
    final phone = '${l['driverPhone'] ?? ''}';
    final lat = l['latitude'], lng = l['longitude'];

    return Padding(
      padding: const EdgeInsets.only(bottom: AbraSpacing.sm),
      child: Material(
        color: selected ? AbraColors.lightBlue : AbraColors.lightGray,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AbraRadius.md),
          side: BorderSide(color: selected ? AbraColors.blue : AbraColors.border, width: selected ? 2 : 1),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () => setState(() => _selectedTripId = id),
          child: Padding(
            padding: const EdgeInsets.all(AbraSpacing.md),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(child: Text('$bus', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14))),
                    PortalStatusChip(status: '$state'),
                  ],
                ),
                const SizedBox(height: 4),
                Text('${_routeOf(l)} · $driver', style: const TextStyle(color: AbraColors.textSecondary, fontSize: 12)),
                if (l['offRoute'] == true) ...[
                  const SizedBox(height: 6),
                  const Text(
                    'Off the planned route',
                    style: TextStyle(color: AbraColors.danger, fontWeight: FontWeight.w700, fontSize: 12),
                  ),
                ],
                const SizedBox(height: 10),
                if (percent != null) ...[
                  LinearProgressIndicator(
                    value: (percent / 100).clamp(0.0, 1.0).toDouble(),
                    backgroundColor: AbraColors.border,
                    valueColor: const AlwaysStoppedAnimation<Color>(AbraColors.teal),
                    minHeight: 6,
                    borderRadius: BorderRadius.circular(3),
                  ),
                  const SizedBox(height: 10),
                ],
                Text(
                  [
                    '${l['speed'] ?? 0} km/h',
                    seen,
                    if (next != null) 'Next: $next',
                    if (eta != null) 'Arrives in about $eta min${l['etaSource'] == 'TRAFFIC' ? ' (with traffic)' : ''}',
                  ].join(' | '),
                  style: const TextStyle(fontSize: 12, color: AbraColors.textSecondary),
                ),
                Wrap(
                  spacing: AbraSpacing.sm,
                  children: [
                    if (phone.isNotEmpty)
                      TextButton.icon(
                        onPressed: () => _call(phone),
                        icon: const Icon(Icons.phone, size: 16),
                        label: const Text('Call driver'),
                      ),
                    if (lat is num && lng is num)
                      TextButton.icon(
                        onPressed: () => _openInMaps(lat, lng),
                        icon: const Icon(Icons.open_in_new, size: 16),
                        label: const Text('Google Maps'),
                      ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _sosHistory(BuildContext context, List<dynamic> sosList) {
    return Container(
      width: double.infinity,
      decoration: _card,
      padding: const EdgeInsets.all(AbraSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('SOS history', style: Theme.of(context).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
          const SizedBox(height: AbraSpacing.md),
          if (sosList.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 24),
              child: Center(
                child: Text('No SOS alerts reported.', style: TextStyle(color: AbraColors.textSecondary, fontWeight: FontWeight.w600)),
              ),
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
                    DataColumn(label: Text('Raised by')),
                    DataColumn(label: Text('Trip')),
                    DataColumn(label: Text('Problem')),
                    DataColumn(label: Text('Status')),
                  ],
                  rows: [
                    for (final s in sosList.whereType<Map<String, dynamic>>())
                      DataRow(
                        cells: [
                          DataCell(Text(_sosWhen('${s['at'] ?? s['reportedAt'] ?? ''}'))),
                          DataCell(Text(
                            '${displayText(s['customer'] ?? s['reportedByName'], fallback: 'Passenger')}'
                            '${s['raisedBy'] == 'DRIVER' ? ' (driver)' : ''}',
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          )),
                          DataCell(Text(displayText(s['trip'] ?? s['tripId']))),
                          DataCell(Text('${s['note'] ?? s['reason'] ?? ''}')),
                          DataCell(PortalStatusChip(status: '${s['status'] ?? 'NEW'}')),
                        ],
                      ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }

  static String _sosWhen(String raw) {
    final t = DateTime.tryParse(raw)?.toLocal();
    if (t == null) return '-';
    return '${t.day}/${t.month}/${t.year} ${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';
  }
}
