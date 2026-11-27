import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';

final adminSafetySettingsProvider = FutureProvider.autoDispose<Map<String, dynamic>>((ref) async {
  try {
    final client = ref.watch(appDependenciesProvider).apiClient;
    final res = await client.get('admin/safety/settings');
    final data = res.data;
    if (data is Map<String, dynamic>) {
      return data;
    }
    return <String, dynamic>{};
  } catch (_) {
    return <String, dynamic>{};
  }
});

/// Safety Settings configuration screen matching prototypes/admin_demo_model.html.
class AdminSafetySettingsPage extends ConsumerStatefulWidget {
  const AdminSafetySettingsPage({super.key});

  @override
  ConsumerState<AdminSafetySettingsPage> createState() => _AdminSafetySettingsPageState();
}

class _AdminSafetySettingsPageState extends ConsumerState<AdminSafetySettingsPage> {
  final _ackController = TextEditingController(text: '3');
  final _escController = TextEditingController(text: '7');
  final _policeController = TextEditingController(text: '112');
  final _templateController = TextEditingController(
    text: '{customer} pressed SOS on {route}. Bus {bus}. Live location: {link}',
  );

  bool _smsOn = true;
  bool _whatsOn = true;
  bool _notifyOperator = true;
  bool _isLoaded = false;
  List<Map<String, dynamic>> _team = [];

  @override
  void dispose() {
    _ackController.dispose();
    _escController.dispose();
    _policeController.dispose();
    _templateController.dispose();
    super.dispose();
  }

  void _syncData(Map<String, dynamic> data) {
    if (_isLoaded || data.isEmpty) return;
    _isLoaded = true;
    if (data['acknowledgeWithinMinutes'] != null) {
      _ackController.text = '${data['acknowledgeWithinMinutes']}';
    }
    if (data['escalateAfterMinutes'] != null) {
      _escController.text = '${data['escalateAfterMinutes']}';
    }
    if (data['policeNumber'] != null) {
      _policeController.text = '${data['policeNumber']}';
    }
    if (data['smsAlertsEnabled'] != null) {
      _smsOn = data['smsAlertsEnabled'] == true;
    }
    if (data['whatsappAlertsEnabled'] != null) {
      _whatsOn = data['whatsappAlertsEnabled'] == true;
    }
    if (data['notifyOperatorOnSos'] != null) {
      _notifyOperator = data['notifyOperatorOnSos'] == true;
    }
    if (data['team'] is List) {
      _team = (data['team'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
    }
  }

  Future<void> _saveSettings() async {
    final ack = int.tryParse(_ackController.text.trim()) ?? 0;
    final esc = int.tryParse(_escController.text.trim()) ?? 0;

    if (ack < 1) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Acknowledge time must be at least 1 minute')),
      );
      return;
    }
    if (esc <= ack) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Escalate time must be longer than the acknowledge time')),
      );
      return;
    }

    try {
      final client = ref.read(appDependenciesProvider).apiClient;
      await client.put('admin/safety/settings', body: {
        'acknowledgeWithinMinutes': ack,
        'escalateAfterMinutes': esc,
        'policeNumber': _policeController.text.trim(),
        'autoAlertPoliceOnSos': _smsOn,
      });
      ref.invalidate(adminSafetySettingsProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Safety settings saved')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to save settings: $e')),
        );
      }
    }
  }

  void _showAddTeamMemberDialog() {
    final nameCtrl = TextEditingController();
    final roleCtrl = TextEditingController();
    final phoneCtrl = TextEditingController();

    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Add to safety team'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: nameCtrl,
              decoration: const InputDecoration(labelText: 'Name', border: OutlineInputBorder()),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: roleCtrl,
              decoration: const InputDecoration(labelText: 'Role (e.g. Safety Lead)', border: OutlineInputBorder()),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: phoneCtrl,
              decoration: const InputDecoration(labelText: 'Phone', border: OutlineInputBorder()),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('Cancel')),
          ElevatedButton(
            onPressed: () async {
              if (nameCtrl.text.trim().isEmpty || phoneCtrl.text.trim().isEmpty) return;
              Navigator.of(ctx).pop();
              try {
                final client = ref.read(appDependenciesProvider).apiClient;
                await client.post('admin/safety/team', body: {
                  'name': nameCtrl.text.trim(),
                  'role': roleCtrl.text.trim().isNotEmpty ? roleCtrl.text.trim() : 'Safety Officer',
                  'phone': phoneCtrl.text.trim(),
                });
                setState(() {
                  _team.add({
                    'name': nameCtrl.text.trim(),
                    'role': roleCtrl.text.trim(),
                    'phone': phoneCtrl.text.trim(),
                  });
                });
                ref.invalidate(adminSafetySettingsProvider);
                if (mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('Team member added')),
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
            child: const Text('Add'),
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

    final settingsAsync = ref.watch(adminSafetySettingsProvider);
    settingsAsync.whenData(_syncData);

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
                  'Settings',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: isDark ? Colors.white : const Color(0xFF0F172A),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),

            // Header Row
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Safety settings',
                        style: TextStyle(
                          fontSize: 24,
                          fontWeight: FontWeight.bold,
                          color: isDark ? Colors.white : const Color(0xFF0F172A),
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'How SOS alerts are handled. Legal review is still needed for these contacts.',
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
                    onPressed: _saveSettings,
                    icon: const Icon(Icons.check, size: 16),
                    label: const Text('Save'),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AbraColors.blue,
                      foregroundColor: Colors.white,
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 20),

            // 2 Column Grid
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Column 1: Escalation timing
                Expanded(
                  child: Container(
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(
                      color: surfaceColor,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: borderColor),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text('Escalation timing', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                        const SizedBox(height: 16),
                        const Text('Acknowledge within (minutes)', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                        const SizedBox(height: 6),
                        TextField(
                          controller: _ackController,
                          enabled: canManage,
                          keyboardType: TextInputType.number,
                          decoration: const InputDecoration(border: OutlineInputBorder()),
                        ),
                        const SizedBox(height: 16),
                        const Text('Escalate to safety lead after (minutes)', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                        const SizedBox(height: 6),
                        TextField(
                          controller: _escController,
                          enabled: canManage,
                          keyboardType: TextInputType.number,
                          decoration: const InputDecoration(border: OutlineInputBorder()),
                        ),
                        const SizedBox(height: 16),
                        const Text('Police control room number', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                        const SizedBox(height: 6),
                        TextField(
                          controller: _policeController,
                          enabled: canManage,
                          decoration: const InputDecoration(border: OutlineInputBorder()),
                        ),
                        const SizedBox(height: 16),
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: AbraColors.skyContainer,
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: const Text(
                            'The customer holds the SOS button for 3 seconds to send. This is fixed in the app and cannot be changed here.',
                            style: TextStyle(color: AbraColors.deepBlue, fontSize: 13),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 16),

                // Column 2: Who is alerted
                Expanded(
                  child: Container(
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(
                      color: surfaceColor,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: borderColor),
                    ),
                    // Transparent Material: the switch rows paint their ink on it, not under the box colour
                    child: Material(
                      type: MaterialType.transparency,
                      child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text('Who is alerted', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                        const SizedBox(height: 16),
                        SwitchListTile(
                          contentPadding: EdgeInsets.zero,
                          title: const Text('SMS to emergency contacts', style: TextStyle(fontSize: 14)),
                          value: _smsOn,
                          onChanged: canManage ? (val) => setState(() => _smsOn = val) : null,
                        ),
                        const Divider(),
                        SwitchListTile(
                          contentPadding: EdgeInsets.zero,
                          title: const Text('WhatsApp to emergency contacts', style: TextStyle(fontSize: 14)),
                          value: _whatsOn,
                          onChanged: canManage ? (val) => setState(() => _whatsOn = val) : null,
                        ),
                        const Divider(),
                        SwitchListTile(
                          contentPadding: EdgeInsets.zero,
                          title: const Text('Tell the operator', style: TextStyle(fontSize: 14)),
                          value: _notifyOperator,
                          onChanged: canManage ? (val) => setState(() => _notifyOperator = val) : null,
                        ),
                      ],
                    ),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 20),

            // Card 3: Safety team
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
                      const Text('Safety team (receives alerts)', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                      if (canManage)
                        OutlinedButton.icon(
                          onPressed: _showAddTeamMemberDialog,
                          icon: const Icon(Icons.add, size: 14),
                          label: const Text('Add person'),
                        ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  if (_team.isEmpty)
                    const Text('No designated safety team members. Default admin on duty receives alerts.', style: TextStyle(color: AbraColors.textSecondary, fontSize: 13))
                  else
                    ..._team.asMap().entries.map((entry) {
                      final idx = entry.key;
                      final member = entry.value;
                      return Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                          decoration: BoxDecoration(
                            color: isDark ? const Color(0xFF0F172A) : const Color(0xFFF8FAFC),
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(color: borderColor),
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Row(
                                children: [
                                  const Icon(Icons.person_outline, size: 18, color: AbraColors.blue),
                                  const SizedBox(width: 10),
                                  Text(
                                    '${member['name']} (${member['role'] ?? 'Member'}) - ${member['phone'] ?? ''}',
                                    style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
                                  ),
                                ],
                              ),
                              if (canManage)
                                IconButton(
                                  icon: const Icon(Icons.delete_outline, size: 18, color: AbraColors.danger),
                                  onPressed: () {
                                    if (_team.length <= 1) {
                                      ScaffoldMessenger.of(context).showSnackBar(
                                        const SnackBar(content: Text('Keep at least one person')),
                                      );
                                      return;
                                    }
                                    setState(() => _team.removeAt(idx));
                                  },
                                ),
                            ],
                          ),
                        ),
                      );
                    }),
                ],
              ),
            ),
            const SizedBox(height: 20),

            // Card 4: Message sent to emergency contacts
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
                  const Text('Message sent to emergency contacts', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _templateController,
                    enabled: canManage,
                    maxLines: 3,
                    decoration: const InputDecoration(border: OutlineInputBorder()),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
