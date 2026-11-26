import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';

final adminSosListProvider = FutureProvider.autoDispose<List<Map<String, dynamic>>>((ref) async {
  try {
    final client = ref.watch(appDependenciesProvider).apiClient;
    final res = await client.get('admin/sos');
    final data = res.data;
    if (data is List) {
      return data.map((e) => Map<String, dynamic>.from(e as Map)).toList();
    }
    if (data is Map && data['alerts'] is List) {
      return (data['alerts'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
    }
    return <Map<String, dynamic>>[];
  } catch (_) {
    return <Map<String, dynamic>>[];
  }
});

/// SOS Emergency Board matching prototypes/admin_demo_model.html.
class AdminSosPage extends ConsumerStatefulWidget {
  const AdminSosPage({
    this.initialOpenId,
    super.key,
  });

  final String? initialOpenId;

  @override
  ConsumerState<AdminSosPage> createState() => _AdminSosPageState();
}

class _AdminSosPageState extends ConsumerState<AdminSosPage> {
  bool _soundOn = true;
  String? _selectedAlertId;
  bool _checkedInitial = false;
  StreamSubscription<Map<String, dynamic>>? _liveSub;
  Timer? _refreshTimer;

  @override
  void initState() {
    super.initState();
    _selectedAlertId = widget.initialOpenId;
    final nc = ref.read(appDependenciesProvider).notifications;
    _liveSub = nc.liveEvents.listen((event) {
      final type = event['type'] as String? ?? '';
      if (type.startsWith('sos.')) {
        ref.invalidate(adminSosListProvider);
      }
    });
    // Slow fallback timer when socket is disconnected
    _refreshTimer = Timer.periodic(const Duration(seconds: 30), (_) {
      ref.invalidate(adminSosListProvider);
    });
  }

  @override
  void dispose() {
    _liveSub?.cancel();
    _refreshTimer?.cancel();
    super.dispose();
  }

  Future<void> _acknowledge(String id) async {
    try {
      final client = ref.read(appDependenciesProvider).apiClient;
      await client.post('admin/sos/$id/acknowledge');
      ref.invalidate(adminSosListProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Acknowledged SOS alert')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to acknowledge: $e')),
        );
      }
    }
  }

  Future<void> _escalate(String id) async {
    try {
      final client = ref.read(appDependenciesProvider).apiClient;
      await client.post('admin/sos/$id/escalate', body: {'escalatedTo': 'Safety lead'});
      ref.invalidate(adminSosListProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Escalated to safety lead and police control room')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to escalate: $e')),
        );
      }
    }
  }

  void _showAddNoteDialog(String id) {
    final noteCtrl = TextEditingController();
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Add note'),
        content: TextField(
          controller: noteCtrl,
          maxLines: 3,
          decoration: const InputDecoration(
            hintText: 'Note (only staff see it)...',
            border: OutlineInputBorder(),
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('Cancel')),
          ElevatedButton(
            onPressed: () async {
              if (noteCtrl.text.trim().isEmpty) return;
              Navigator.of(ctx).pop();
              try {
                final client = ref.read(appDependenciesProvider).apiClient;
                await client.post('admin/sos/$id/notes', body: {'note': noteCtrl.text.trim()});
                ref.invalidate(adminSosListProvider);
                if (mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('Note added')),
                  );
                }
              } catch (e) {
                if (mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text('Failed to add note: $e')),
                  );
                }
              }
            },
            child: const Text('Save'),
          ),
        ],
      ),
    );
  }

  void _showResolveDialog(String id) {
    final resCtrl = TextEditingController();
    final proofCtrl = TextEditingController();
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Resolve SOS'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('How was it resolved?', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
            const SizedBox(height: 6),
            TextField(
              controller: resCtrl,
              maxLines: 3,
              decoration: const InputDecoration(
                hintText: 'Explanation of resolution...',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            const Text('Proof / reference (required):', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
            const SizedBox(height: 6),
            TextField(
              controller: proofCtrl,
              decoration: const InputDecoration(
                hintText: 'Screenshot, call log ID, or police complaint number',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('Cancel')),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: AbraColors.teal, foregroundColor: Colors.white),
            onPressed: () async {
              if (resCtrl.text.trim().isEmpty) return;
              Navigator.of(ctx).pop();
              try {
                final client = ref.read(appDependenciesProvider).apiClient;
                await client.post('admin/sos/$id/resolve', body: {
                  'reason': resCtrl.text.trim(),
                  'proofFileIds': proofCtrl.text.isNotEmpty ? [proofCtrl.text.trim()] : <String>[],
                });
                ref.invalidate(adminSosListProvider);
                if (mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('SOS alert resolved')),
                  );
                }
              } catch (e) {
                if (mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text('Failed to resolve: $e')),
                  );
                }
              }
            },
            child: const Text('Resolve'),
          ),
        ],
      ),
    );
  }

  void _showFalseAlarmDialog(String id) {
    final reasonCtrl = TextEditingController();
    final proofCtrl = TextEditingController();
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Mark as false alarm'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Use this only after speaking to the customer.', style: TextStyle(color: AbraColors.danger, fontSize: 13)),
            const SizedBox(height: 8),
            const Text('What did the customer say?', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
            const SizedBox(height: 6),
            TextField(
              controller: reasonCtrl,
              maxLines: 3,
              decoration: const InputDecoration(
                hintText: 'Customer confirmed accidental tap...',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            const Text('Proof (screenshot of call log or message):', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
            const SizedBox(height: 6),
            TextField(
              controller: proofCtrl,
              decoration: const InputDecoration(
                hintText: 'Call confirmation reference',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('Cancel')),
          ElevatedButton(
            onPressed: () async {
              if (reasonCtrl.text.trim().isEmpty) return;
              Navigator.of(ctx).pop();
              try {
                final client = ref.read(appDependenciesProvider).apiClient;
                await client.post('admin/sos/$id/false-alarm', body: {
                  'reason': reasonCtrl.text.trim(),
                  'proofFileIds': proofCtrl.text.isNotEmpty ? [proofCtrl.text.trim()] : <String>[],
                });
                ref.invalidate(adminSosListProvider);
                if (mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('Marked as false alarm')),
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
            child: const Text('Mark false alarm'),
          ),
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

    final sosAsync = ref.watch(adminSosListProvider);
    final alerts = sosAsync.value ?? <Map<String, dynamic>>[];

    if (!_checkedInitial && sosAsync.hasValue && widget.initialOpenId != null && widget.initialOpenId!.isNotEmpty) {
      _checkedInitial = true;
      final found = alerts.any((s) => '${s['id'] ?? s['_id']}' == widget.initialOpenId);
      if (!found) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) {
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(
                content: Text(
                  AbraLocalizations.of(context).text(AbraStrings.stateNoLongerAvailable),
                ),
              ),
            );
          }
        });
      }
    }

    final hasNew = alerts.any((s) => '${s['status']}'.toUpperCase() == 'NEW');

    Map<String, dynamic>? selected;
    if (_selectedAlertId != null) {
      selected = alerts.where((s) => '${s['id'] ?? s['_id']}' == _selectedAlertId).firstOrNull;
    }
    selected ??= alerts.firstOrNull;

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
                  'SOS board',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: isDark ? Colors.white : const Color(0xFF0F172A),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),

            // Header: Title & Sound Toggle
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'SOS board',
                        style: TextStyle(
                          fontSize: 24,
                          fontWeight: FontWeight.bold,
                          color: isDark ? Colors.white : const Color(0xFF0F172A),
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Alerts customers sent from the app. Act on the newest first.',
                        style: TextStyle(
                          fontSize: 14,
                          color: isDark ? const Color(0xFF8BA2B9) : const Color(0xFF64748B),
                        ),
                      ),
                    ],
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(
                    border: Border.all(color: borderColor),
                    borderRadius: BorderRadius.circular(8),
                    color: surfaceColor,
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Checkbox(
                        value: _soundOn,
                        onChanged: (val) {
                          setState(() => _soundOn = val ?? true);
                        },
                        materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      ),
                      const SizedBox(width: 4),
                      Text(
                        'Sound on new alert',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                          color: isDark ? Colors.white : const Color(0xFF0F172A),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),

            // Status Banner
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: hasNew ? AbraColors.dangerContainer : AbraColors.tealContainer,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(
                  color: hasNew ? AbraColors.danger.withValues(alpha: 0.3) : AbraColors.teal.withValues(alpha: 0.3),
                ),
              ),
              child: Row(
                children: [
                  Icon(
                    hasNew ? Icons.warning_amber_rounded : Icons.check_circle_outline,
                    color: hasNew ? AbraColors.danger : AbraColors.teal,
                    size: 20,
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      hasNew
                          ? 'New SOS waiting. Acknowledge within 3 minutes or it escalates to the safety lead.'
                          : 'No new alerts. All open ones are being handled.',
                      style: TextStyle(
                        fontWeight: FontWeight.w700,
                        color: hasNew ? AbraColors.danger : AbraColors.teal,
                        fontSize: 13,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),

            if (alerts.isEmpty)
              Container(
                height: 480,
                decoration: BoxDecoration(
                  color: surfaceColor,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: borderColor),
                ),
                child: const Center(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Icon(Icons.shield_outlined, size: 54, color: AbraColors.textDisabled),
                      SizedBox(height: AbraSpacing.md),
                      Text(
                        'No active SOS alerts currently reported.',
                        style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16),
                      ),
                    ],
                  ),
                ),
              )
            else
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // Left: List of SOS Alerts
                  Expanded(
                    flex: 2,
                    child: Container(
                      height: 600,
                      decoration: BoxDecoration(
                        color: surfaceColor,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: borderColor),
                      ),
                      child: ListView.separated(
                        padding: const EdgeInsets.all(12),
                        itemCount: alerts.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 8),
                        itemBuilder: (context, i) {
                          final a = alerts[i];
                          final id = '${a['id'] ?? a['_id']}';
                          final isSel = selected != null && '${selected['id'] ?? selected['_id']}' == id;
                          final status = '${a['status'] ?? 'NEW'}'.toUpperCase();
                          final isNew = status == 'NEW';
                          final customer = '${a['customerName'] ?? a['customer'] ?? a['reportedByName'] ?? 'Customer'}';
                          final who = '${a['reporterType'] ?? (customer.toLowerCase().contains('driver') ? 'Driver' : 'Customer')}';
                          final route = '${a['routeName'] ?? a['route'] ?? 'Route'}';
                          final bus = '${a['busRegistration'] ?? a['bus'] ?? ''}';
                          final driver = '${a['driverName'] ?? a['driver'] ?? '-'}';
                          final operator = '${a['operatorName'] ?? a['operator'] ?? '-'}';

                          return InkWell(
                            onTap: () => setState(() => _selectedAlertId = id),
                            borderRadius: BorderRadius.circular(8),
                            child: Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: isSel
                                    ? (isDark ? const Color(0xFF1E3A5F) : const Color(0xFFEEF6FF))
                                    : surfaceColor,
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(
                                  color: isSel ? AbraColors.blue : borderColor,
                                  width: isSel ? 2 : 1,
                                ),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                    children: [
                                      Row(
                                        children: [
                                          Icon(
                                            Icons.warning_rounded,
                                            size: 16,
                                            color: isNew ? AbraColors.danger : AbraColors.textSecondary,
                                          ),
                                          const SizedBox(width: 6),
                                          Text(
                                            customer,
                                            style: TextStyle(
                                              fontWeight: FontWeight.bold,
                                              fontSize: 14,
                                              color: isNew ? AbraColors.danger : null,
                                            ),
                                          ),
                                        ],
                                      ),
                                      Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                        decoration: BoxDecoration(
                                          color: isNew ? AbraColors.dangerContainer : AbraColors.skyContainer,
                                          borderRadius: BorderRadius.circular(4),
                                        ),
                                        child: Text(
                                          status,
                                          style: TextStyle(
                                            fontSize: 10,
                                            fontWeight: FontWeight.bold,
                                            color: isNew ? AbraColors.danger : AbraColors.deepBlue,
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    'Raised by $who',
                                    style: const TextStyle(fontSize: 11, color: AbraColors.blue, fontWeight: FontWeight.w600),
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    '$route - bus $bus',
                                    style: const TextStyle(color: AbraColors.textSecondary, fontSize: 12),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    'Driver: $driver  •  Client: $operator',
                                    style: const TextStyle(color: AbraColors.textSecondary, fontSize: 11),
                                  ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
                    ),
                  ),
                  const SizedBox(width: 16),

                  // Right: Alert Detail Panel
                  Expanded(
                    flex: 3,
                    child: Container(
                      height: 600,
                      decoration: BoxDecoration(
                        color: surfaceColor,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: borderColor),
                      ),
                      padding: const EdgeInsets.all(20),
                      child: selected == null
                          ? const Center(child: Text('Select an alert to view details.'))
                          : SingleChildScrollView(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                    children: [
                                      Text(
                                        '${selected['customerName'] ?? selected['customer'] ?? 'Alert'} - ${selected['id'] ?? selected['_id']}',
                                        style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                                      ),
                                      Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                        decoration: BoxDecoration(
                                          color: AbraColors.skyContainer,
                                          borderRadius: BorderRadius.circular(4),
                                        ),
                                        child: Text(
                                          '${selected['status'] ?? 'NEW'}',
                                          style: const TextStyle(color: AbraColors.deepBlue, fontWeight: FontWeight.bold, fontSize: 12),
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 16),
                                  _buildKv('Phone', '${selected['phone'] ?? selected['customerPhone'] ?? '-'}'),
                                  _buildKv('Trip', '${selected['tripId'] ?? selected['trip'] ?? '-'}'),
                                  _buildKv('Bus', '${selected['busRegistration'] ?? selected['bus'] ?? '-'}'),
                                  _buildKv('Driver', '${selected['driverName'] ?? selected['driver'] ?? '-'}'),
                                  _buildKv('Client', '${selected['operatorName'] ?? selected['operator'] ?? '-'}'),
                                  _buildKv('Note', '${selected['note'] ?? selected['reason'] ?? '-'}'),
                                  _buildKv('Raised', '${selected['reportedAt'] ?? selected['at'] ?? 'Recently'}'),
                                  _buildKv('Handled by', '${selected['assignee'] ?? 'Nobody yet'}'),

                                  const SizedBox(height: 20),
                                  const Text('Emergency Call', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
                                  const SizedBox(height: 8),
                                  Wrap(
                                    spacing: 8,
                                    runSpacing: 8,
                                    children: [
                                      ElevatedButton.icon(
                                        onPressed: () {
                                          ScaffoldMessenger.of(context).showSnackBar(
                                            SnackBar(content: Text('Calling customer: ${selected?['phone'] ?? ''}')),
                                          );
                                        },
                                        icon: const Icon(Icons.phone, size: 14),
                                        label: const Text('Customer'),
                                        style: ElevatedButton.styleFrom(backgroundColor: AbraColors.blue, foregroundColor: Colors.white),
                                      ),
                                      OutlinedButton.icon(
                                        onPressed: () {
                                          ScaffoldMessenger.of(context).showSnackBar(
                                            SnackBar(content: Text('Calling driver: ${selected?['driverPhone'] ?? ''}')),
                                          );
                                        },
                                        icon: const Icon(Icons.phone, size: 14),
                                        label: const Text('Driver'),
                                      ),
                                      OutlinedButton.icon(
                                        onPressed: () {
                                          ScaffoldMessenger.of(context).showSnackBar(
                                            SnackBar(content: Text('Calling operator: ${selected?['operator'] ?? ''}')),
                                          );
                                        },
                                        icon: const Icon(Icons.phone, size: 14),
                                        label: const Text('Operator'),
                                      ),
                                      ElevatedButton.icon(
                                        onPressed: () {
                                          ScaffoldMessenger.of(context).showSnackBar(
                                            const SnackBar(content: Text('Connecting to Police Control Room (112)...')),
                                          );
                                        },
                                        icon: const Icon(Icons.local_police, size: 14),
                                        label: const Text('Police (112)'),
                                        style: ElevatedButton.styleFrom(backgroundColor: AbraColors.danger, foregroundColor: Colors.white),
                                      ),
                                    ],
                                  ),

                                  // Action Buttons (Hidden for view-only roles)
                                  if (canManage && ['NEW', 'ACKNOWLEDGED', 'RESPONDING', 'ESCALATED'].contains('${selected['status']}'.toUpperCase())) ...[
                                    const SizedBox(height: 24),
                                    const Divider(),
                                    const SizedBox(height: 8),
                                    const Text('Actions', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
                                    const SizedBox(height: 12),
                                    Wrap(
                                      spacing: 8,
                                      runSpacing: 8,
                                      children: [
                                        if ('${selected['status']}'.toUpperCase() == 'NEW')
                                          ElevatedButton.icon(
                                            onPressed: () => _acknowledge('${selected?['id'] ?? selected?['_id']}'),
                                            icon: const Icon(Icons.check, size: 14),
                                            label: const Text('Acknowledge'),
                                            style: ElevatedButton.styleFrom(backgroundColor: AbraColors.blue, foregroundColor: Colors.white),
                                          ),
                                        OutlinedButton.icon(
                                          onPressed: () => _showAddNoteDialog('${selected?['id'] ?? selected?['_id']}'),
                                          icon: const Icon(Icons.note_add_outlined, size: 14),
                                          label: const Text('Add note'),
                                        ),
                                        OutlinedButton.icon(
                                          onPressed: () => _escalate('${selected?['id'] ?? selected?['_id']}'),
                                          icon: const Icon(Icons.arrow_upward, size: 14),
                                          label: const Text('Escalate'),
                                        ),
                                        ElevatedButton.icon(
                                          onPressed: () => _showResolveDialog('${selected?['id'] ?? selected?['_id']}'),
                                          icon: const Icon(Icons.done_all, size: 14),
                                          label: const Text('Resolve'),
                                          style: ElevatedButton.styleFrom(backgroundColor: AbraColors.teal, foregroundColor: Colors.white),
                                        ),
                                        OutlinedButton.icon(
                                          onPressed: () => _showFalseAlarmDialog('${selected?['id'] ?? selected?['_id']}'),
                                          icon: const Icon(Icons.close, size: 14),
                                          label: const Text('False alarm'),
                                        ),
                                      ],
                                    ),
                                  ],
                                ],
                              ),
                            ),
                    ),
                  ),
                ],
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildKv(String key, String value) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(width: 120, child: Text(key, style: const TextStyle(color: AbraColors.textSecondary, fontSize: 13))),
          Expanded(child: Text(value, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13))),
        ],
      ),
    );
  }
}
