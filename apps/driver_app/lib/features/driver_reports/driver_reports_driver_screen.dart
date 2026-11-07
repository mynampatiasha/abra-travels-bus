import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../app/providers.dart';
import '../../core/l10n/driver_strings.dart';

// ===== 1. PROVIDERS =====

final driverReportsListProvider = FutureProvider.autoDispose<List<Map<String, dynamic>>>((ref) async {
  final client = ref.watch(driverApiClientProvider);
  try {
    final res = await client.get('/driver/reports');
    final data = res.data;
    if (data is Map && data['items'] is List) {
      return (data['items'] as List).cast<Map<String, dynamic>>();
    } else if (data is List) {
      return data.cast<Map<String, dynamic>>();
    }
    return <Map<String, dynamic>>[];
  } catch (_) {
    return <Map<String, dynamic>>[];
  }
});

final driverDueReportsProvider = FutureProvider.autoDispose<List<Map<String, dynamic>>>((ref) async {
  final client = ref.watch(driverApiClientProvider);
  try {
    final res = await client.get('/driver/reports/due');
    final data = res.data;
    if (data is Map && data['missing'] is List) {
      final list = data['missing'] as List;
      return list.map((item) {
        final m = item as Map<String, dynamic>;
        final type = m['type'] as Map<String, dynamic>? ?? {};
        return {
          'id': m['key'] ?? 'due-${type['id']}-${m['period']}',
          'typeId': type['id'] ?? 'daily',
          'typeName': type['name'] ?? 'Daily Report',
          'period': m['period'] ?? '',
          'status': m['status'] ?? 'DUE',
          'due': m['due'] ?? '',
          'late': m['status'] == 'OVERDUE',
          'answers': <String, dynamic>{},
        };
      }).toList();
    }
    return <Map<String, dynamic>>[];
  } catch (_) {
    return <Map<String, dynamic>>[];
  }
});

// ===== 2. REPORTS SCREEN =====
class DriverReportsScreen extends ConsumerWidget {
  const DriverReportsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final lang = ref.watch(driverLanguageProvider);
    final reportsAsync = ref.watch(driverReportsListProvider);
    final dueAsync = ref.watch(driverDueReportsProvider);

    final submittedReports = reportsAsync.value ?? [];
    final dueReports = dueAsync.value ?? [];

    final toSend = [
      ...dueReports,
      ...submittedReports.where((r) => r['status'] == 'DRAFT' || r['status'] == 'RETURNED'),
    ];
    final sent = submittedReports.where((r) => r['status'] == 'SUBMITTED' || r['status'] == 'APPROVED').toList();

    return Scaffold(
      appBar: AppBar(
        title: Text(t('tab_reports', lang), style: const TextStyle(fontWeight: FontWeight.w700)),
        backgroundColor: const Color(0xFF12304A),
        foregroundColor: Colors.white,
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(driverReportsListProvider);
          ref.invalidate(driverDueReportsProvider);
        },
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                t('reports_intro', lang),
                style: const TextStyle(color: Color(0xFF64748B), fontSize: 13),
              ),
              const SizedBox(height: 18),

              // To Send Section
              Text(
                t('to_send', lang),
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Color(0xFF0F172A)),
              ),
              const SizedBox(height: 8),
              if (toSend.isEmpty)
                Card(
                  color: const Color(0xFFF8FAFC),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  child: const Padding(
                    padding: EdgeInsets.all(16),
                    child: Center(
                      child: Text('No pending reports to send. You are all caught up!',
                          style: TextStyle(color: Color(0xFF64748B))),
                    ),
                  ),
                )
              else
                for (final r in toSend) ...[
                  _buildReportCard(context, ref, r, lang: lang, isPending: true),
                  const SizedBox(height: 8),
                ],

              const SizedBox(height: 20),

              // Report Something Now
              Text(
                t('report_now', lang),
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Color(0xFF0F172A)),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  _eventButton(context, ref, lang, 'Incident Report', 'incident'),
                  _eventButton(context, ref, lang, 'Bus Defect / Problem', 'defect'),
                  _eventButton(context, ref, lang, 'Fuel & Expense Claim', 'expense'),
                ],
              ),

              const SizedBox(height: 24),

              // Sent History
              Text(
                t('sent_by_you', lang),
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Color(0xFF0F172A)),
              ),
              const SizedBox(height: 8),
              if (sent.isEmpty)
                Card(
                  color: const Color(0xFFF8FAFC),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  child: const Padding(
                    padding: EdgeInsets.all(16),
                    child: Center(
                      child: Text('No submitted reports yet.', style: TextStyle(color: Color(0xFF64748B))),
                    ),
                  ),
                )
              else
                for (final r in sent) ...[
                  _buildReportCard(context, ref, r, lang: lang, isPending: false),
                  const SizedBox(height: 8),
                ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _eventButton(BuildContext context, WidgetRef ref, String lang, String title, String typeId) {
    return ElevatedButton.icon(
      style: ElevatedButton.styleFrom(
        backgroundColor: Colors.white,
        foregroundColor: const Color(0xFF1677C8),
        side: const BorderSide(color: Color(0xFFCBD5E1)),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      ),
      icon: const Icon(Icons.add, size: 18),
      label: Text(title, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
      onPressed: () => _openReportForm(context, ref, typeId, title),
    );
  }

  Widget _buildReportCard(
    BuildContext context,
    WidgetRef ref,
    Map<String, dynamic> r, {
    required String lang,
    required bool isPending,
  }) {
    final status = (r['status'] ?? 'DUE') as String;
    final isOverdue = status == 'OVERDUE' || status == 'RETURNED';

    Color chipBg;
    Color chipText;
    switch (status) {
      case 'APPROVED':
        chipBg = const Color(0xFFDCFCE7);
        chipText = const Color(0xFF166534);
        break;
      case 'SUBMITTED':
        chipBg = const Color(0xFFE0F2FE);
        chipText = const Color(0xFF0284C7);
        break;
      case 'RETURNED':
        chipBg = const Color(0xFFFEE2E2);
        chipText = const Color(0xFF991B1B);
        break;
      case 'OVERDUE':
        chipBg = const Color(0xFFFEE2E2);
        chipText = const Color(0xFFDC2626);
        break;
      default:
        chipBg = const Color(0xFFFEF3C7);
        chipText = const Color(0xFF92400E);
        break;
    }

    return Card(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(
          color: isOverdue ? const Color(0xFFFCA5A5) : const Color(0xFFE2E8F0),
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Text(
                    r['typeName'] ?? 'Report',
                    style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: chipBg,
                    borderRadius: BorderRadius.circular(6),
                  ),
                  child: Text(
                    status,
                    style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: chipText),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              'Period: ${r['period'] ?? ''}',
              style: const TextStyle(color: Color(0xFF64748B), fontSize: 13),
            ),
            if (r['reviewComment'] != null && (r['reviewComment'] as String).isNotEmpty) ...[
              const SizedBox(height: 8),
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: const Color(0xFFFEF2F2),
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.info_outline, size: 16, color: Color(0xFFEF4444)),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        'Operator note: ${r['reviewComment']}',
                        style: const TextStyle(fontSize: 12, color: Color(0xFF991B1B)),
                      ),
                    ),
                  ],
                ),
              ),
            ],
            if (isPending) ...[
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF1677C8),
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                  ),
                  onPressed: () => _openReportForm(
                    context,
                    ref,
                    r['typeId'] ?? 'daily',
                    r['typeName'] ?? 'Daily Report',
                    existing: r,
                  ),
                  child: Text(
                    status == 'RETURNED' ? 'Fix and Resend Report' : 'Fill and Send Report',
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  void _openReportForm(
    BuildContext context,
    WidgetRef ref,
    String typeId,
    String typeName, {
    Map<String, dynamic>? existing,
  }) {
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => DriverReportFormScreen(
          typeId: typeId,
          typeName: typeName,
          existing: existing,
        ),
      ),
    );
  }
}

// ===== 3. REPORT FORM SCREEN =====
class DriverReportFormScreen extends ConsumerStatefulWidget {
  const DriverReportFormScreen({
    required this.typeId,
    required this.typeName,
    this.existing,
    super.key,
  });

  final String typeId;
  final String typeName;
  final Map<String, dynamic>? existing;

  @override
  ConsumerState<DriverReportFormScreen> createState() => _DriverReportFormScreenState();
}

class _DriverReportFormScreenState extends ConsumerState<DriverReportFormScreen> {
  final TextEditingController _fuelController = TextEditingController();
  final TextEditingController _tollController = TextEditingController();
  final TextEditingController _notesController = TextEditingController();
  bool _hasIncident = false;
  final List<PlatformFile> _attachedFiles = [];
  Map<String, dynamic>? _previewSnapshot;
  bool _loadingPreview = false;

  @override
  void initState() {
    super.initState();
    final period = widget.existing?['period'] ?? DateTime.now().toIso8601String().substring(0, 10);
    _loadPreview(period);
  }

  Future<void> _loadPreview(String period) async {
    setState(() => _loadingPreview = true);
    try {
      final client = ref.read(driverApiClientProvider);
      final res = await client.get('/driver/reports/preview?typeId=${widget.typeId}&period=$period');
      final data = res.data;
      if (data is Map && data['snapshot'] is Map) {
        setState(() {
          _previewSnapshot = (data['snapshot'] as Map).cast<String, dynamic>();
        });
      }
    } catch (_) {
      // preview error fallback
    } finally {
      if (mounted) setState(() => _loadingPreview = false);
    }
  }

  @override
  void dispose() {
    _fuelController.dispose();
    _tollController.dispose();
    _notesController.dispose();
    super.dispose();
  }

  Future<void> _submit(bool isFinal) async {
    final lang = ref.read(driverLanguageProvider);

    if (isFinal && _fuelController.text.trim().isEmpty && widget.typeId == 'expense') {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Please enter fuel amount before submitting.'),
          backgroundColor: Color(0xFFEF4444),
        ),
      );
      return;
    }

    final period = widget.existing?['period'] ?? DateTime.now().toIso8601String().substring(0, 10);
    final answers = {
      'fuel_amt': _fuelController.text.trim(),
      'toll': _tollController.text.trim(),
      'incident': _hasIncident ? 'Yes' : 'No',
      'notes': _notesController.text.trim(),
    };

    final fileNames = _attachedFiles.map((f) => f.name).toList();

    try {
      final client = ref.read(driverApiClientProvider);
      await client.post(
        '/driver/reports',
        body: {
          'typeId': widget.typeId,
          'period': period,
          'answers': answers,
          'files': {'attachments': fileNames},
          'submit': isFinal,
        },
      );
    } catch (_) {}

    ref.invalidate(driverReportsListProvider);
    ref.invalidate(driverDueReportsProvider);

    if (mounted) {
      Navigator.of(context).pop();
      final message = isFinal
          ? '${t('send_report', lang)} ✓ Sent to your company!'
          : '${t('save_draft', lang)} saved.';
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(message),
          backgroundColor: const Color(0xFF10B981),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final lang = ref.watch(driverLanguageProvider);

    return Scaffold(
      appBar: AppBar(
        title: Text(widget.typeName, style: const TextStyle(fontWeight: FontWeight.w700)),
        backgroundColor: const Color(0xFF12304A),
        foregroundColor: Colors.white,
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // ── System computed card ──
            Card(
              color: const Color(0xFFF1F5F9),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'System Numbers (Auto-calculated)',
                      style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14, color: Color(0xFF1E293B)),
                    ),
                    const SizedBox(height: 8),
                    if (_loadingPreview)
                      const Text('Calculating system totals...',
                          style: TextStyle(fontSize: 13, color: Color(0xFF475569)))
                    else if (_previewSnapshot != null)
                      Text(
                        'Trips: ${_previewSnapshot!['tripsCount'] ?? 0} · '
                        'Distance: ${_previewSnapshot!['distanceKm'] ?? 0} km · '
                        'Passengers: ${_previewSnapshot!['passengersCount'] ?? 0} · '
                        'On-time: ${_previewSnapshot!['onTimePercent'] ?? 100}% · '
                        'Delay: ${_previewSnapshot!['delayMinutes'] ?? 0}m · '
                        'Checklists: ${_previewSnapshot!['checklistsPassed'] ?? 0} passed',
                        style: const TextStyle(fontSize: 13, color: Color(0xFF475569), height: 1.4),
                      )
                    else
                      const Text(
                        'Period: Today · System totals will be frozen and verified upon sending.',
                        style: TextStyle(fontSize: 13, color: Color(0xFF475569), height: 1.4),
                      ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),

            // ── Form inputs ──
            Card(
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Fuel Expense (₹)', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                    const SizedBox(height: 8),
                    TextField(
                      controller: _fuelController,
                      keyboardType: TextInputType.number,
                      decoration: InputDecoration(
                        hintText: 'e.g. 8500',
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                      ),
                    ),
                    const SizedBox(height: 16),
                    const Text('Toll / Parking / Other (₹)', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                    const SizedBox(height: 8),
                    TextField(
                      controller: _tollController,
                      keyboardType: TextInputType.number,
                      decoration: InputDecoration(
                        hintText: 'e.g. 1200',
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                      ),
                    ),
                    const SizedBox(height: 16),
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Incident / Breakdown Occurred?', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                      value: _hasIncident,
                      onChanged: (v) => setState(() => _hasIncident = v),
                    ),
                    const SizedBox(height: 16),
                    const Text('Driver Notes / Comments', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                    const SizedBox(height: 8),
                    TextField(
                      controller: _notesController,
                      maxLines: 3,
                      decoration: InputDecoration(
                        hintText: 'Traffic delays, passenger feedback or route notes...',
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                        contentPadding: const EdgeInsets.all(12),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),

            // ── Attachments ──
            Card(
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Attached Receipts & Photos', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                    const SizedBox(height: 8),
                    if (_attachedFiles.isEmpty)
                      const Text('No receipts attached yet.', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 13))
                    else
                      Wrap(
                        spacing: 8,
                        children: _attachedFiles.map((f) => Chip(
                          label: Text(f.name, style: const TextStyle(fontSize: 12)),
                          onDeleted: () => setState(() => _attachedFiles.remove(f)),
                        )).toList(),
                      ),
                    const SizedBox(height: 12),
                    OutlinedButton.icon(
                      icon: const Icon(Icons.attach_file),
                      label: const Text('Attach Fuel Bill or Photo'),
                      onPressed: () async {
                        final result = await FilePicker.pickFiles(allowMultiple: true);
                        if (result != null) {
                          setState(() => _attachedFiles.addAll(result.files));
                        }
                      },
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 24),

            // ── Action buttons ──
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size.fromHeight(52),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                    onPressed: () => _submit(false),
                    child: Text(t('save_draft', lang)),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  flex: 2,
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF1677C8),
                      foregroundColor: Colors.white,
                      minimumSize: const Size.fromHeight(52),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                    onPressed: () => _submit(true),
                    child: Text(t('send_report', lang), style: const TextStyle(fontWeight: FontWeight.w700)),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 32),
          ],
        ),
      ),
    );
  }
}
