import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';

final adminIncidentsProvider = FutureProvider.autoDispose<List<Map<String, dynamic>>>((ref) async {
  try {
    final client = ref.watch(appDependenciesProvider).apiClient;
    final res = await client.get('admin/incidents');
    final data = res.data;
    if (data is List) {
      return data.map((e) => Map<String, dynamic>.from(e as Map)).toList();
    }
    if (data is Map && data['incidents'] is List) {
      return (data['incidents'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
    }
    return <Map<String, dynamic>>[];
  } catch (_) {
    return <Map<String, dynamic>>[];
  }
});

final adminTripSharesProvider = FutureProvider.autoDispose<List<Map<String, dynamic>>>((ref) async {
  try {
    final client = ref.watch(appDependenciesProvider).apiClient;
    final res = await client.get('admin/trip-shares');
    final data = res.data;
    if (data is List) {
      return data.map((e) => Map<String, dynamic>.from(e as Map)).toList();
    }
    if (data is Map && data['shares'] is List) {
      return (data['shares'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
    }
    return <Map<String, dynamic>>[];
  } catch (_) {
    return <Map<String, dynamic>>[];
  }
});

/// Incidents and Trip Sharing Audit page matching prototypes/admin_demo_model.html.
class AdminIncidentsPage extends ConsumerStatefulWidget {
  const AdminIncidentsPage({super.key});

  @override
  ConsumerState<AdminIncidentsPage> createState() => _AdminIncidentsPageState();
}

class _AdminIncidentsPageState extends ConsumerState<AdminIncidentsPage>
    with SingleTickerProviderStateMixin {
  late TabController _tabController;

  // Incident filters
  final _searchIncidentsController = TextEditingController();
  String _selectedIncidentStatus = 'ALL';
  String _selectedIncidentSeverity = 'ALL';

  // Sharing filters
  final _searchSharingController = TextEditingController();
  String _selectedSharingStatus = 'ALL';

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 2, vsync: this);
  }

  @override
  void dispose() {
    _tabController.dispose();
    _searchIncidentsController.dispose();
    _searchSharingController.dispose();
    super.dispose();
  }

  void _showNewIncidentDialog() {
    final titleCtrl = TextEditingController();
    final reporterCtrl = TextEditingController();
    final phoneCtrl = TextEditingController();
    final tripCtrl = TextEditingController();
    String about = 'Driver';
    String severity = 'MEDIUM';

    showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (dialogCtx, setDialogState) => AlertDialog(
          title: const Text('Log incident'),
          content: SingleChildScrollView(
            child: SizedBox(
              width: 480,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('What happened (required):', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                  const SizedBox(height: 6),
                  TextField(
                    controller: titleCtrl,
                    maxLines: 2,
                    decoration: const InputDecoration(hintText: 'Brief title or summary...', border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 12),
                  const Text('Reported by:', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                  const SizedBox(height: 6),
                  TextField(
                    controller: reporterCtrl,
                    decoration: const InputDecoration(hintText: 'Customer / Driver name', border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 12),
                  const Text('Reporter phone:', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                  const SizedBox(height: 6),
                  TextField(
                    controller: phoneCtrl,
                    decoration: const InputDecoration(hintText: '9876543210', border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 12),
                  const Text('About:', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                  const SizedBox(height: 6),
                  DropdownButtonFormField<String>(
                    initialValue: about,
                    decoration: const InputDecoration(border: OutlineInputBorder()),
                    items: const [
                      DropdownMenuItem(value: 'Driver', child: Text('Driver')),
                      DropdownMenuItem(value: 'Conductor', child: Text('Conductor')),
                      DropdownMenuItem(value: 'Co-passenger', child: Text('Co-passenger')),
                      DropdownMenuItem(value: 'Operator', child: Text('Operator')),
                    ],
                    onChanged: (val) {
                      if (val != null) setDialogState(() => about = val);
                    },
                  ),
                  const SizedBox(height: 12),
                  const Text('Severity:', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                  const SizedBox(height: 6),
                  DropdownButtonFormField<String>(
                    initialValue: severity,
                    decoration: const InputDecoration(border: OutlineInputBorder()),
                    items: const [
                      DropdownMenuItem(value: 'HIGH', child: Text('HIGH')),
                      DropdownMenuItem(value: 'MEDIUM', child: Text('MEDIUM')),
                      DropdownMenuItem(value: 'LOW', child: Text('LOW')),
                    ],
                    onChanged: (val) {
                      if (val != null) setDialogState(() => severity = val);
                    },
                  ),
                  const SizedBox(height: 12),
                  const Text('Trip ID (optional):', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                  const SizedBox(height: 6),
                  TextField(
                    controller: tripCtrl,
                    decoration: const InputDecoration(hintText: 'Trip reference...', border: OutlineInputBorder()),
                  ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('Cancel')),
            ElevatedButton(
              onPressed: () async {
                if (titleCtrl.text.trim().isEmpty) return;
                Navigator.of(ctx).pop();
                try {
                  final client = ref.read(appDependenciesProvider).apiClient;
                  await client.post('admin/incidents', body: {
                    'title': titleCtrl.text.trim(),
                    'description': titleCtrl.text.trim(),
                    'reporterName': reporterCtrl.text.trim().isNotEmpty ? reporterCtrl.text.trim() : 'Anonymous',
                    'reporterPhone': phoneCtrl.text.trim().isNotEmpty ? phoneCtrl.text.trim() : '9000000000',
                    'reporterType': 'STAFF',
                    'category': 'OTHER',
                    'severity': severity,
                    'tripId': tripCtrl.text.trim().isNotEmpty ? tripCtrl.text.trim() : null,
                  });
                  ref.invalidate(adminIncidentsProvider);
                  if (mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(content: Text('Incident logged')),
                    );
                  }
                } catch (e) {
                  if (mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(content: Text('Failed to log incident: $e')),
                    );
                  }
                }
              },
              child: const Text('Log'),
            ),
          ],
        ),
      ),
    );
  }

  void _showIncidentDetailModal(Map<String, dynamic> item, bool canManage) {
    final id = '${item['id'] ?? item['_id']}';
    String status = '${item['status'] ?? 'OPEN'}'.toUpperCase();
    final noteCtrl = TextEditingController();

    showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (dialogCtx, setDialogState) => AlertDialog(
          title: Text('$id - ${item['title'] ?? 'Incident'}'),
          content: SizedBox(
            width: 480,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _buildKv('Reporter', '${item['reporterName'] ?? item['customer'] ?? 'Unknown'}'),
                _buildKv('About', '${item['category'] ?? item['against'] ?? 'Driver'}'),
                _buildKv('Trip', '${item['tripId'] ?? item['trip'] ?? '-'}'),
                _buildKv('Severity', '${item['severity'] ?? 'MEDIUM'}'),
                _buildKv('Reported', '${item['reportedAt'] ?? item['at'] ?? 'Recently'}'),
                _buildKv('Notes', '${item['resolutionNotes'] ?? item['notes'] ?? '-'}'),
                if (canManage) ...[
                  const SizedBox(height: 16),
                  const Divider(),
                  const SizedBox(height: 8),
                  const Text('Change status:', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                  const SizedBox(height: 6),
                  DropdownButtonFormField<String>(
                    initialValue: ['OPEN', 'INVESTIGATING', 'RESOLVED', 'CLOSED'].contains(status) ? status : 'OPEN',
                    decoration: const InputDecoration(border: OutlineInputBorder()),
                    items: const [
                      DropdownMenuItem(value: 'OPEN', child: Text('OPEN')),
                      DropdownMenuItem(value: 'INVESTIGATING', child: Text('INVESTIGATING')),
                      DropdownMenuItem(value: 'RESOLVED', child: Text('RESOLVED')),
                      DropdownMenuItem(value: 'CLOSED', child: Text('CLOSED')),
                    ],
                    onChanged: (val) {
                      if (val != null) setDialogState(() => status = val);
                    },
                  ),
                  const SizedBox(height: 12),
                  const Text('Add note:', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                  const SizedBox(height: 6),
                  TextField(
                    controller: noteCtrl,
                    maxLines: 2,
                    decoration: const InputDecoration(border: OutlineInputBorder()),
                  ),
                ],
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('Close')),
            if (canManage)
              ElevatedButton(
                onPressed: () async {
                  Navigator.of(ctx).pop();
                  try {
                    final client = ref.read(appDependenciesProvider).apiClient;
                    await client.patch('admin/incidents/$id', body: {
                      'status': status,
                      if (noteCtrl.text.trim().isNotEmpty) 'resolutionNotes': noteCtrl.text.trim(),
                    });
                    ref.invalidate(adminIncidentsProvider);
                    if (mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(content: Text('Incident updated')),
                      );
                    }
                  } catch (e) {
                    if (mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(content: Text('Failed: $e')),
                      );
                    }
                  }
                },
                child: const Text('Save'),
              ),
          ],
        ),
      ),
    );
  }

  Future<void> _revokeShare(String id) async {
    try {
      final client = ref.read(appDependenciesProvider).apiClient;
      await client.delete('admin/trip-shares/$id/revoke');
      ref.invalidate(adminTripSharesProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Link revoked')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to revoke link: $e')),
        );
      }
    }
  }

  Widget _buildKv(String key, String value) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(width: 90, child: Text('$key: ', style: const TextStyle(color: AbraColors.textSecondary, fontSize: 13))),
          Expanded(child: Text(value, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13))),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final surfaceColor = isDark ? const Color(0xFF13222F) : Colors.white;
    final borderColor = isDark ? const Color(0xFF2A3E50) : const Color(0xFFE2E8F0);
    final access = ref.watch(accessProvider);
    final canManage = access.can(PermissionKeys.safetyManage);

    final incidentsAsync = ref.watch(adminIncidentsProvider);
    final sharesAsync = ref.watch(adminTripSharesProvider);

    final incidents = incidentsAsync.value ?? <Map<String, dynamic>>[];
    final shares = sharesAsync.value ?? <Map<String, dynamic>>[];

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
                  'Safety',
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
                  'Incidents',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: isDark ? Colors.white : const Color(0xFF0F172A),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),

            // Page Header
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Incidents and trip sharing',
                        style: TextStyle(
                          fontSize: 24,
                          fontWeight: FontWeight.bold,
                          color: isDark ? Colors.white : const Color(0xFF0F172A),
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Safety complaints and who customers share their trips with.',
                        style: TextStyle(
                          fontSize: 14,
                          color: isDark ? const Color(0xFF8BA2B9) : const Color(0xFF64748B),
                        ),
                      ),
                    ],
                  ),
                ),
                if (canManage)
                  ElevatedButton.icon(
                    onPressed: _showNewIncidentDialog,
                    icon: const Icon(Icons.add, size: 16),
                    label: const Text('Log incident'),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AbraColors.blue,
                      foregroundColor: Colors.white,
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 16),

            // Tab Bar
            TabBar(
              controller: _tabController,
              labelColor: AbraColors.blue,
              unselectedLabelColor: isDark ? const Color(0xFF8BA2B9) : const Color(0xFF64748B),
              indicatorColor: AbraColors.blue,
              isScrollable: true,
              tabAlignment: TabAlignment.start,
              tabs: [
                Tab(text: 'Incidents (${incidents.length})'),
                Tab(text: 'Trip sharing audit (${shares.length})'),
              ],
            ),
            const SizedBox(height: 16),

            // Tab Content
            SizedBox(
              height: 540,
              child: TabBarView(
                controller: _tabController,
                children: [
                  // Tab 1: Incidents
                  _buildIncidentsTab(incidents, isDark, surfaceColor, borderColor, canManage),
                  // Tab 2: Sharing Audit
                  _buildSharingTab(shares, isDark, surfaceColor, borderColor, canManage),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildIncidentsTab(
    List<Map<String, dynamic>> incidents,
    bool isDark,
    Color surfaceColor,
    Color borderColor,
    bool canManage,
  ) {
    final filtered = incidents.where((i) {
      final st = '${i['status'] ?? 'OPEN'}'.toUpperCase();
      final sv = '${i['severity'] ?? 'MEDIUM'}'.toUpperCase();
      final q = _searchIncidentsController.text.trim().toLowerCase();
      if (_selectedIncidentStatus != 'ALL' && st != _selectedIncidentStatus) return false;
      if (_selectedIncidentSeverity != 'ALL' && sv != _selectedIncidentSeverity) return false;
      if (q.isNotEmpty) {
        final text = '${i['title']} ${i['reporterName']} ${i['tripId']}'.toLowerCase();
        if (!text.contains(q)) return false;
      }
      return true;
    }).toList();

    return Column(
      children: [
        // Filter Row
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: surfaceColor,
            borderRadius: BorderRadius.circular(8),
            border: Border.all(color: borderColor),
          ),
          child: Row(
            children: [
              SizedBox(
                width: 250,
                child: TextField(
                  controller: _searchIncidentsController,
                  onChanged: (_) => setState(() {}),
                  decoration: InputDecoration(
                    hintText: 'Search incident, passenger...',
                    prefixIcon: const Icon(Icons.search, size: 18),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                    contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  ),
                ),
              ),
              const SizedBox(width: 12),
              DropdownButton<String>(
                value: _selectedIncidentStatus,
                underline: const SizedBox(),
                items: const [
                  DropdownMenuItem(value: 'ALL', child: Text('All statuses')),
                  DropdownMenuItem(value: 'OPEN', child: Text('Open')),
                  DropdownMenuItem(value: 'INVESTIGATING', child: Text('Investigating')),
                  DropdownMenuItem(value: 'RESOLVED', child: Text('Resolved')),
                  DropdownMenuItem(value: 'CLOSED', child: Text('Closed')),
                ],
                onChanged: (val) {
                  if (val != null) setState(() => _selectedIncidentStatus = val);
                },
              ),
              const SizedBox(width: 12),
              DropdownButton<String>(
                value: _selectedIncidentSeverity,
                underline: const SizedBox(),
                items: const [
                  DropdownMenuItem(value: 'ALL', child: Text('All severities')),
                  DropdownMenuItem(value: 'HIGH', child: Text('High')),
                  DropdownMenuItem(value: 'MEDIUM', child: Text('Medium')),
                  DropdownMenuItem(value: 'LOW', child: Text('Low')),
                ],
                onChanged: (val) {
                  if (val != null) setState(() => _selectedIncidentSeverity = val);
                },
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        // Table
        Expanded(
          child: Container(
            decoration: BoxDecoration(
              color: surfaceColor,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: borderColor),
            ),
            child: filtered.isEmpty
                ? const Center(
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(Icons.report_outlined, size: 48, color: AbraColors.textDisabled),
                        SizedBox(height: AbraSpacing.md),
                        Text('No reported safety incidents.', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                      ],
                    ),
                  )
                : SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: SingleChildScrollView(
                      child: DataTable(
                      showCheckboxColumn: false,
                      columns: const [
                        DataColumn(label: Text('Incident', style: TextStyle(fontWeight: FontWeight.bold))),
                        DataColumn(label: Text('Reported by', style: TextStyle(fontWeight: FontWeight.bold))),
                        DataColumn(label: Text('About', style: TextStyle(fontWeight: FontWeight.bold))),
                        DataColumn(label: Text('Severity', style: TextStyle(fontWeight: FontWeight.bold))),
                        DataColumn(label: Text('Status', style: TextStyle(fontWeight: FontWeight.bold))),
                        DataColumn(label: Text('Trip', style: TextStyle(fontWeight: FontWeight.bold))),
                      ],
                      rows: filtered.map((item) {
                        final id = '${item['id'] ?? item['_id']}';
                        return DataRow(
                          onSelectChanged: (_) => _showIncidentDetailModal(item, canManage),
                          cells: [
                            DataCell(Text('${item['title'] ?? id}', style: const TextStyle(fontWeight: FontWeight.w600))),
                            DataCell(Text('${item['reporterName'] ?? item['customer'] ?? '-'}')),
                            DataCell(Text('${item['category'] ?? item['against'] ?? 'Driver'}')),
                            DataCell(Text('${item['severity'] ?? 'MEDIUM'}')),
                            DataCell(Text('${item['status'] ?? 'OPEN'}')),
                            DataCell(Text('${item['tripId'] ?? item['trip'] ?? '-'}')),
                          ],
                        );
                      }).toList(),
                    ),
                  ),
                ),
          ),
        ),
      ],
    );
  }

  Widget _buildSharingTab(
    List<Map<String, dynamic>> shares,
    bool isDark,
    Color surfaceColor,
    Color borderColor,
    bool canManage,
  ) {
    final filtered = shares.where((s) {
      final st = '${s['status'] ?? 'ACTIVE'}'.toUpperCase();
      final q = _searchSharingController.text.trim().toLowerCase();
      if (_selectedSharingStatus != 'ALL' && st != _selectedSharingStatus) return false;
      if (q.isNotEmpty) {
        final text = '${s['customerName']} ${s['shareToken']} ${s['tripId']}'.toLowerCase();
        if (!text.contains(q)) return false;
      }
      return true;
    }).toList();

    return Column(
      children: [
        // Filter Row
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: surfaceColor,
            borderRadius: BorderRadius.circular(8),
            border: Border.all(color: borderColor),
          ),
          child: Row(
            children: [
              SizedBox(
                width: 250,
                child: TextField(
                  controller: _searchSharingController,
                  onChanged: (_) => setState(() {}),
                  decoration: InputDecoration(
                    hintText: 'Search passenger, phone, token...',
                    prefixIcon: const Icon(Icons.search, size: 18),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                    contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  ),
                ),
              ),
              const SizedBox(width: 12),
              DropdownButton<String>(
                value: _selectedSharingStatus,
                underline: const SizedBox(),
                items: const [
                  DropdownMenuItem(value: 'ALL', child: Text('All links')),
                  DropdownMenuItem(value: 'ACTIVE', child: Text('Active')),
                  DropdownMenuItem(value: 'EXPIRED', child: Text('Expired')),
                  DropdownMenuItem(value: 'REVOKED', child: Text('Revoked')),
                ],
                onChanged: (val) {
                  if (val != null) setState(() => _selectedSharingStatus = val);
                },
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        // Table
        Expanded(
          child: Container(
            decoration: BoxDecoration(
              color: surfaceColor,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: borderColor),
            ),
            child: filtered.isEmpty
                ? const Center(
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(Icons.share_location_outlined, size: 48, color: AbraColors.textDisabled),
                        SizedBox(height: AbraSpacing.md),
                        Text('No trip sharing records found.', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                      ],
                    ),
                  )
                : SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: SingleChildScrollView(
                      child: DataTable(
                      showCheckboxColumn: false,
                      columns: const [
                        DataColumn(label: Text('Customer', style: TextStyle(fontWeight: FontWeight.bold))),
                        DataColumn(label: Text('Trip & Bus', style: TextStyle(fontWeight: FontWeight.bold))),
                        DataColumn(label: Text('Share Token', style: TextStyle(fontWeight: FontWeight.bold))),
                        DataColumn(label: Text('Expires', style: TextStyle(fontWeight: FontWeight.bold))),
                        DataColumn(label: Text('Status', style: TextStyle(fontWeight: FontWeight.bold))),
                        DataColumn(label: Text('Actions', style: TextStyle(fontWeight: FontWeight.bold))),
                      ],
                      rows: filtered.map((item) {
                        final id = '${item['id'] ?? item['_id']}';
                        final status = '${item['status'] ?? 'ACTIVE'}'.toUpperCase();
                        final isActive = status == 'ACTIVE';

                        return DataRow(
                          cells: [
                            DataCell(Text('${item['customerName'] ?? item['customer'] ?? 'Customer'}', style: const TextStyle(fontWeight: FontWeight.w600))),
                            DataCell(Text('${item['tripId'] ?? item['trip'] ?? ''}')),
                            DataCell(Text('${item['shareToken'] ?? item['link'] ?? ''}')),
                            DataCell(Text('${item['expiresAt'] ?? item['expires'] ?? 'Active trip'}')),
                            DataCell(Text(status)),
                            DataCell(
                              isActive && canManage
                                  ? OutlinedButton(
                                      onPressed: () => _revokeShare(id),
                                      style: OutlinedButton.styleFrom(foregroundColor: AbraColors.danger),
                                      child: const Text('Revoke link', style: TextStyle(fontSize: 12)),
                                    )
                                  : const Text('-'),
                            ),
                          ],
                        );
                      }).toList(),
                    ),
                  ),
                ),
          ),
        ),
      ],
    );
  }
}
