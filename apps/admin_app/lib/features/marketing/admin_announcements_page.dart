import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';
import '../../core/browser_files.dart';
import '../catalogue/catalogue_repository.dart';

// ============================================================================
// 1. MODELS
// ============================================================================

class AnnouncementItem {
  const AnnouncementItem({
    required this.id,
    required this.title,
    required this.body,
    required this.audience,
    required this.channel,
    required this.status,
    required this.reach,
    required this.createdAt,
    this.scheduledAt,
    this.sentAt,
    this.deliveryStats,
    this.targetRouteId,
    this.targetTripId,
  });

  final String id;
  final String title;
  final String body;
  final String audience;
  final String channel;
  final String status;
  final int reach;
  final DateTime createdAt;
  final DateTime? scheduledAt;
  final DateTime? sentAt;
  final Map<String, dynamic>? deliveryStats;
  final String? targetRouteId;
  final String? targetTripId;

  factory AnnouncementItem.fromJson(JsonMap json) {
    return AnnouncementItem(
      id: (json['id'] ?? json['_id'] ?? '').toString(),
      title: (json['title'] ?? '').toString(),
      body: (json['body'] ?? '').toString(),
      audience: (json['audience'] ?? '').toString(),
      channel: (json['channel'] ?? '').toString(),
      status: (json['status'] ?? 'DRAFT').toString().toUpperCase(),
      reach: int.tryParse(json['reach']?.toString() ?? '0') ?? 0,
      createdAt:
          DateTime.tryParse(json['createdAt']?.toString() ?? '') ?? DateTime.now(),
      scheduledAt: json['scheduledAt'] != null
          ? DateTime.tryParse(json['scheduledAt'].toString())
          : null,
      sentAt: json['sentAt'] != null
          ? DateTime.tryParse(json['sentAt'].toString())
          : null,
      deliveryStats: json['deliveryStats'] is Map
          ? asJsonMap(json['deliveryStats'] as Map)
          : null,
      targetRouteId: json['targetRouteId']?.toString(),
      targetTripId: json['targetTripId']?.toString(),
    );
  }
}

// ============================================================================
// 2. API SERVICE
// ============================================================================

class AnnouncementsApi {
  AnnouncementsApi(this._client);
  final ApiClient _client;

  Future<List<AnnouncementItem>> list({String? status, String? search}) async {
    final query = <String, Object?>{};
    if (status != null && status != 'ALL') query['status'] = status;
    if (search != null && search.trim().isNotEmpty) query['q'] = search.trim();
    final res = await _client.get('admin/announcements', query: query);
    return res.decodeList(AnnouncementItem.fromJson);
  }

  Future<AnnouncementItem> get(String id) async {
    final res = await _client.get('admin/announcements/$id');
    return res.decodeObject(AnnouncementItem.fromJson);
  }

  Future<AnnouncementItem> create(Map<String, Object?> body) async {
    final res = await _client.post('admin/announcements', body: body);
    return res.decodeObject(AnnouncementItem.fromJson);
  }

  Future<AnnouncementItem> update(String id, Map<String, Object?> body) async {
    final res = await _client.put('admin/announcements/$id', body: body);
    return res.decodeObject(AnnouncementItem.fromJson);
  }

  Future<AnnouncementItem> send(String id) async {
    final res = await _client.post('admin/announcements/$id/send');
    return res.decodeObject(AnnouncementItem.fromJson);
  }

  Future<void> delete(String id) async {
    await _client.delete('admin/announcements/$id');
  }

  Future<String> exportCsv({String? status, String? search}) async {
    final query = <String, Object?>{'format': 'csv'};
    if (status != null && status != 'ALL') query['status'] = status;
    if (search != null && search.trim().isNotEmpty) query['q'] = search.trim();
    final res = await _client.get('admin/announcements/export', query: query);
    return res.data?.toString() ?? '';
  }
}

final announcementsApiProvider = Provider<AnnouncementsApi>((ref) {
  final client = ref.watch(appDependenciesProvider).apiClient;
  return AnnouncementsApi(client);
});

// ============================================================================
// 3. PAGE WIDGET
// ============================================================================

/// Announcements screen matching prototypes/admin_demo_model.html.
class AdminAnnouncementsPage extends ConsumerStatefulWidget {
  const AdminAnnouncementsPage({super.key});

  @override
  ConsumerState<AdminAnnouncementsPage> createState() =>
      _AdminAnnouncementsPageState();
}

class _AdminAnnouncementsPageState
    extends ConsumerState<AdminAnnouncementsPage> {
  final _searchController = TextEditingController();
  String _selectedStatus = 'ALL';
  List<AnnouncementItem> _items = <AnnouncementItem>[];
  bool _isLoading = true;
  String? _error;
  Timer? _debounceTimer;

  static final _dateFormat = DateFormat('dd MMM yyyy, hh:mm a');

  @override
  void initState() {
    super.initState();
    _loadAnnouncements();
  }

  @override
  void dispose() {
    _debounceTimer?.cancel();
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _loadAnnouncements() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });

    try {
      final api = ref.read(announcementsApiProvider);
      final items = await api.list(
        status: _selectedStatus,
        search: _searchController.text,
      );
      if (mounted) {
        setState(() {
          _items = items;
          _isLoading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString();
          _isLoading = false;
        });
      }
    }
  }

  void _onSearchChanged(String value) {
    _debounceTimer?.cancel();
    _debounceTimer = Timer(const Duration(milliseconds: 300), () {
      _loadAnnouncements();
    });
  }

  void _clearFilters() {
    _searchController.clear();
    setState(() {
      _selectedStatus = 'ALL';
    });
    _loadAnnouncements();
  }

  Future<void> _exportCsv() async {
    try {
      final api = ref.read(announcementsApiProvider);
      final csv = await api.exportCsv(
        status: _selectedStatus,
        search: _searchController.text,
      );
      downloadTextFile(
        'announcements_${DateFormat('yyyyMMdd_HHmmss').format(DateTime.now())}.csv',
        csv,
      );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Announcements CSV exported successfully')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Export failed: $e')),
        );
      }
    }
  }

  void _openAnnouncementDialog({AnnouncementItem? existing}) {
    showDialog<void>(
      context: context,
      builder: (context) => _AnnouncementFormDialog(
        existing: existing,
        onSaved: () => _loadAnnouncements(),
      ),
    );
  }

  void _viewDetails(AnnouncementItem item) {
    showDialog<void>(
      context: context,
      builder: (context) => _AnnouncementDetailsDialog(item: item),
    );
  }

  Future<void> _deleteDraft(AnnouncementItem item) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Delete draft announcement'),
        content: Text('Are you sure you want to delete "${item.title}"?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: AbraColors.danger,
              foregroundColor: Colors.white,
            ),
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );

    if (confirmed == true && mounted) {
      try {
        final api = ref.read(announcementsApiProvider);
        await api.delete(item.id);
        unawaited(_loadAnnouncements());
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Draft deleted')),
          );
        }
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('Failed to delete: $e')),
          );
        }
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final surfaceColor = isDark ? const Color(0xFF13222F) : Colors.white;
    final borderColor =
        isDark ? const Color(0xFF2A3E50) : const Color(0xFFE2E8F0);

    final access = ref.watch(accessProvider);
    final canManage = access.can(PermissionKeys.notificationsManage);
    final canDelete = access.can(PermissionKeys.notificationsDelete);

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
                  'Marketing',
                  style: TextStyle(
                    fontSize: 13,
                    color: isDark
                        ? const Color(0xFF8BA2B9)
                        : const Color(0xFF64748B),
                  ),
                ),
                Text(
                  ' / ',
                  style: TextStyle(
                    fontSize: 13,
                    color: isDark
                        ? const Color(0xFF8BA2B9)
                        : const Color(0xFF64748B),
                  ),
                ),
                Text(
                  'Announcements',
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
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Announcements',
                      style: TextStyle(
                        fontSize: 24,
                        fontWeight: FontWeight.bold,
                        color: isDark ? Colors.white : const Color(0xFF0F172A),
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Send a message to customers by push and WhatsApp.',
                      style: TextStyle(
                        fontSize: 14,
                        color: isDark
                            ? const Color(0xFF8BA2B9)
                            : const Color(0xFF64748B),
                      ),
                    ),
                  ],
                ),
                ElevatedButton.icon(
                  onPressed: canManage ? () => _openAnnouncementDialog() : null,
                  icon: const Icon(Icons.add, size: 16),
                  label: const Text('New announcement'),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AbraColors.blue,
                    foregroundColor: Colors.white,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 20),

            // Filter Bar
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: surfaceColor,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: borderColor),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: SizedBox(
                      height: 38,
                      child: TextField(
                        controller: _searchController,
                        onChanged: _onSearchChanged,
                        decoration: InputDecoration(
                          hintText:
                              'Search announcements by title, body, or audience...',
                          prefixIcon: const Icon(Icons.search, size: 18),
                          contentPadding: EdgeInsets.zero,
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(6),
                          ),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  DropdownButton<String>(
                    value: _selectedStatus,
                    underline: const SizedBox(),
                    items: const [
                      DropdownMenuItem(value: 'ALL', child: Text('Status: All')),
                      DropdownMenuItem(value: 'SENT', child: Text('Sent')),
                      DropdownMenuItem(
                        value: 'SCHEDULED',
                        child: Text('Scheduled'),
                      ),
                      DropdownMenuItem(value: 'DRAFT', child: Text('Draft')),
                    ],
                    onChanged: (val) {
                      if (val != null) {
                        setState(() => _selectedStatus = val);
                        _loadAnnouncements();
                      }
                    },
                  ),
                  const SizedBox(width: 12),
                  OutlinedButton.icon(
                    onPressed: _clearFilters,
                    icon: const Icon(Icons.clear, size: 16),
                    label: const Text('Clear'),
                  ),
                  const SizedBox(width: 8),
                  OutlinedButton.icon(
                    onPressed: _exportCsv,
                    icon: const Icon(Icons.download, size: 16),
                    label: const Text('Export CSV'),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),

            // Content Table Card
            Container(
              decoration: BoxDecoration(
                color: surfaceColor,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: borderColor),
              ),
              child: _isLoading
                  ? const Padding(
                      padding: EdgeInsets.all(48.0),
                      child: Center(child: CircularProgressIndicator()),
                    )
                  : _error != null
                      ? Padding(
                          padding: const EdgeInsets.all(32.0),
                          child: Column(
                            children: [
                              Text(
                                'Error loading announcements: $_error',
                                style: const TextStyle(color: AbraColors.danger),
                              ),
                              const SizedBox(height: 12),
                              ElevatedButton(
                                onPressed: _loadAnnouncements,
                                child: const Text('Retry'),
                              ),
                            ],
                          ),
                        )
                      : _items.isEmpty
                          ? Padding(
                              padding: const EdgeInsets.all(AbraSpacing.xxl),
                              child: Column(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: <Widget>[
                                  const Icon(
                                    Icons.campaign_outlined,
                                    size: 48,
                                    color: AbraColors.textDisabled,
                                  ),
                                  const SizedBox(height: AbraSpacing.md),
                                  Text(
                                    _searchController.text.isNotEmpty ||
                                            _selectedStatus != 'ALL'
                                        ? 'No results for these filters'
                                        : 'Nothing here yet',
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w700,
                                      fontSize: 16,
                                    ),
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    _searchController.text.isNotEmpty ||
                                            _selectedStatus != 'ALL'
                                        ? 'Try a different search or clear the filters.'
                                        : 'New items will appear here.',
                                    style: TextStyle(
                                      fontSize: 14,
                                      color: isDark
                                          ? const Color(0xFF8BA2B9)
                                          : const Color(0xFF64748B),
                                    ),
                                  ),
                                  if (_searchController.text.isNotEmpty ||
                                      _selectedStatus != 'ALL') ...[
                                    const SizedBox(height: 12),
                                    OutlinedButton(
                                      onPressed: _clearFilters,
                                      child: const Text('Clear filters'),
                                    ),
                                  ],
                                ],
                              ),
                            )
                          : SingleChildScrollView(
                              scrollDirection: Axis.horizontal,
                              child: DataTable(
                                showCheckboxColumn: false,
                                headingRowColor: WidgetStatePropertyAll(
                                  isDark
                                      ? const Color(0xFF102030)
                                      : const Color(0xFFF8FAFB),
                                ),
                                columns: const <DataColumn>[
                                  DataColumn(
                                    label: Text(
                                      'Message',
                                      style: TextStyle(
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                  ),
                                  DataColumn(
                                    label: Text(
                                      'Sent to',
                                      style: TextStyle(
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                  ),
                                  DataColumn(
                                    label: Text(
                                      'Channel',
                                      style: TextStyle(
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                  ),
                                  DataColumn(
                                    label: Text(
                                      'Status',
                                      style: TextStyle(
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                  ),
                                  DataColumn(
                                    label: Text(
                                      'Reached',
                                      style: TextStyle(
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                  ),
                                  DataColumn(
                                    label: Text(
                                      'When',
                                      style: TextStyle(
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                  ),
                                  DataColumn(
                                    label: Text(
                                      'Actions',
                                      style: TextStyle(
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                  ),
                                ],
                                rows: _items.map((item) {
                                  final isDraft = item.status == 'DRAFT';
                                  final whenTime = item.sentAt ??
                                      item.scheduledAt ??
                                      item.createdAt;

                                  return DataRow(
                                    cells: <DataCell>[
                                      // Message (title + body)
                                      DataCell(
                                        ConstrainedBox(
                                          constraints: const BoxConstraints(
                                            maxWidth: 280,
                                          ),
                                          child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            mainAxisAlignment:
                                                MainAxisAlignment.center,
                                            children: [
                                              Text(
                                                item.title,
                                                style: const TextStyle(
                                                  fontWeight: FontWeight.w600,
                                                ),
                                                overflow: TextOverflow.ellipsis,
                                              ),
                                              Text(
                                                item.body,
                                                style: TextStyle(
                                                  fontSize: 12,
                                                  color: isDark
                                                      ? const Color(0xFF8BA2B9)
                                                      : const Color(0xFF64748B),
                                                ),
                                                overflow: TextOverflow.ellipsis,
                                              ),
                                            ],
                                          ),
                                        ),
                                      ),
                                      // Sent to
                                      DataCell(Text(item.audience)),
                                      // Channel
                                      DataCell(Text(item.channel)),
                                      // Status Chip
                                      DataCell(_statusChip(item.status)),
                                      // Reached
                                      DataCell(
                                        Text(
                                          item.status == 'SENT'
                                              ? NumberFormat('#,##,###')
                                                  .format(item.reach)
                                              : '-',
                                        ),
                                      ),
                                      // When
                                      DataCell(
                                        Text(_dateFormat.format(whenTime)),
                                      ),
                                      // Actions
                                      DataCell(
                                        Row(
                                          mainAxisSize: MainAxisSize.min,
                                          children: [
                                            IconButton(
                                              icon: const Icon(
                                                Icons.visibility_outlined,
                                                size: 18,
                                              ),
                                              tooltip: 'View details',
                                              onPressed: () =>
                                                  _viewDetails(item),
                                            ),
                                            if (isDraft && canManage)
                                              IconButton(
                                                icon: const Icon(
                                                  Icons.edit_outlined,
                                                  size: 18,
                                                ),
                                                tooltip: 'Edit draft',
                                                onPressed: () =>
                                                    _openAnnouncementDialog(
                                                  existing: item,
                                                ),
                                              ),
                                            if (isDraft && canDelete)
                                              IconButton(
                                                icon: const Icon(
                                                  Icons.delete_outline,
                                                  size: 18,
                                                  color: AbraColors.danger,
                                                ),
                                                tooltip: 'Delete draft',
                                                onPressed: () =>
                                                    _deleteDraft(item),
                                              ),
                                          ],
                                        ),
                                      ),
                                    ],
                                  );
                                }).toList(),
                              ),
                            ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _statusChip(String status) {
    Color bg;
    Color fg;
    switch (status) {
      case 'SENT':
        bg = AbraColors.tealContainer;
        fg = AbraColors.tealDark;
        break;
      case 'SCHEDULED':
        bg = AbraColors.skyContainer;
        fg = AbraColors.deepBlue;
        break;
      case 'DRAFT':
      default:
        bg = Colors.grey.shade200;
        fg = Colors.grey.shade800;
        break;
    }

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Text(
        status,
        style: TextStyle(
          color: fg,
          fontSize: 12,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}

// ============================================================================
// 4. NEW / EDIT MODAL WITH LIVE PREVIEW
// ============================================================================

class _AnnouncementFormDialog extends ConsumerStatefulWidget {
  const _AnnouncementFormDialog({this.existing, required this.onSaved});

  final AnnouncementItem? existing;
  final VoidCallback onSaved;

  @override
  ConsumerState<_AnnouncementFormDialog> createState() =>
      _AnnouncementFormDialogState();
}

class _AnnouncementFormDialogState
    extends ConsumerState<_AnnouncementFormDialog> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _titleController;
  late final TextEditingController _bodyController;
  late String _audience;
  late String _channel;
  late String _when;
  DateTime? _scheduledDate;
  bool _isSubmitting = false;

  static const _audienceOptions = <String>[
    'All customers',
    'Customers with bookings',
    'Customers on a route',
    'Customers of one trip',
    'New users',
    'Women travellers',
    'Operators of active companies',
    'Drivers of active companies',
  ];

  static const _channelOptions = <String>[
    'Push',
    'Push, WhatsApp',
    'WhatsApp',
  ];

  String? _selectedRouteId;
  String? _selectedRouteName;
  String? _selectedTripId;
  String? _selectedTripName;

  @override
  void initState() {
    super.initState();
    _titleController =
        TextEditingController(text: widget.existing?.title ?? '');
    _bodyController = TextEditingController(text: widget.existing?.body ?? '');
    _selectedRouteId = widget.existing?.targetRouteId;
    _selectedRouteName = widget.existing?.targetRouteId;
    _selectedTripId = widget.existing?.targetTripId;
    _selectedTripName = widget.existing?.targetTripId;
    _audience = widget.existing?.audience ?? _audienceOptions.first;
    _channel = widget.existing?.channel ?? _channelOptions.first;
    _when = widget.existing?.scheduledAt != null ? 'later' : 'now';
    _scheduledDate = widget.existing?.scheduledAt;
  }

  @override
  void dispose() {
    _titleController.dispose();
    _bodyController.dispose();
    super.dispose();
  }

  Future<void> _pickDateTime() async {
    final now = DateTime.now();
    final date = await showDatePicker(
      context: context,
      initialDate: _scheduledDate ?? now.add(const Duration(hours: 1)),
      firstDate: now,
      lastDate: now.add(const Duration(days: 365)),
    );
    if (date == null || !mounted) return;

    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(
        _scheduledDate ?? now.add(const Duration(hours: 1)),
      ),
    );
    if (time == null || !mounted) return;

    setState(() {
      _scheduledDate = DateTime(
        date.year,
        date.month,
        date.day,
        time.hour,
        time.minute,
      );
    });
  }

  Future<void> _submit(String action) async {
    if (!_formKey.currentState!.validate()) return;
    final isRoute = _audience == 'Customers on a route';
    final isTrip = _audience == 'Customers of one trip';
    if (isRoute && (_selectedRouteId == null || _selectedRouteId!.trim().isEmpty)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Select a route for route-specific announcements.')),
      );
      return;
    }
    if (isTrip && (_selectedTripId == null || _selectedTripId!.trim().isEmpty)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Select a trip for trip-specific announcements.')),
      );
      return;
    }
    if (_when == 'later' && _scheduledDate == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please pick a date and time for schedule')),
      );
      return;
    }

    setState(() => _isSubmitting = true);

    try {
      final api = ref.read(announcementsApiProvider);
      final payload = <String, Object?>{
        'title': _titleController.text.trim(),
        'body': _bodyController.text.trim(),
        'audience': _audience,
        'channel': _channel,
        'action': action,
        'sendTime': _when,
        if (_when == 'later' && _scheduledDate != null)
          'scheduledAt': _scheduledDate!.toIso8601String(),
        if (isRoute)
          'targetRouteId': _selectedRouteId,
        if (isTrip)
          'targetTripId': _selectedTripId,
      };

      if (widget.existing != null) {
        await api.update(widget.existing!.id, payload);
      } else {
        await api.create(payload);
      }

      if (mounted) {
        Navigator.of(context).pop();
        widget.onSaved();
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              action == 'DRAFT'
                  ? 'Draft saved'
                  : _when == 'later'
                      ? 'Announcement scheduled'
                      : 'Announcement sent',
            ),
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        setState(() => _isSubmitting = false);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Error: $e')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final isRoute = _audience == 'Customers on a route';
    final isTrip = _audience == 'Customers of one trip';
    final routeMissing = isRoute && (_selectedRouteId == null || _selectedRouteId!.trim().isEmpty);
    final tripMissing = isTrip && (_selectedTripId == null || _selectedTripId!.trim().isEmpty);
    final canSaveOrSend = !_isSubmitting && !routeMissing && !tripMissing;

    final routesAsync = isRoute
        ? ref.watch(resourceListProvider(const ResourceQuery('routes', pageSize: 100)))
        : null;
    final tripsAsync = isTrip
        ? ref.watch(resourceListProvider(const ResourceQuery('trips', pageSize: 100)))
        : null;

    return Dialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      child: Container(
        width: 760,
        constraints: const BoxConstraints(maxHeight: 680),
        padding: const EdgeInsets.all(24),
        child: Form(
          key: _formKey,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // Header
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    widget.existing != null
                        ? 'Edit announcement draft'
                        : 'New announcement',
                    style: const TextStyle(
                      fontSize: 20,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  IconButton(
                    icon: const Icon(Icons.close),
                    onPressed: () => Navigator.of(context).pop(),
                  ),
                ],
              ),
              const Divider(),
              Expanded(
                child: SingleChildScrollView(
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      // Form fields (Left side)
                      Expanded(
                        flex: 3,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'Title *',
                              style: TextStyle(fontWeight: FontWeight.w600),
                            ),
                            const SizedBox(height: 6),
                            TextFormField(
                              controller: _titleController,
                              decoration: const InputDecoration(
                                hintText: 'Announcement title',
                                border: OutlineInputBorder(),
                                contentPadding: EdgeInsets.symmetric(
                                  horizontal: 12,
                                  vertical: 10,
                                ),
                              ),
                              onChanged: (_) => setState(() {}),
                              validator: (val) => val == null || val.trim().isEmpty
                                  ? 'Title is required'
                                  : null,
                            ),
                            const SizedBox(height: 14),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                const Text(
                                  'Message *',
                                  style: TextStyle(fontWeight: FontWeight.w600),
                                ),
                                Text(
                                  '${_bodyController.text.length} / 240',
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: _bodyController.text.length > 240
                                        ? AbraColors.danger
                                        : Colors.grey,
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 6),
                            TextFormField(
                              controller: _bodyController,
                              maxLines: 4,
                              maxLength: 240,
                              decoration: const InputDecoration(
                                hintText: 'Write the announcement message...',
                                border: OutlineInputBorder(),
                                counterText: '',
                              ),
                              onChanged: (_) => setState(() {}),
                              validator: (val) {
                                if (val == null || val.trim().isEmpty) {
                                  return 'Message is required';
                                }
                                if (val.length > 240) {
                                  return 'Keep it under 240 characters';
                                }
                                return null;
                              },
                            ),
                            const SizedBox(height: 14),
                            const Text(
                              'Send to',
                              style: TextStyle(fontWeight: FontWeight.w600),
                            ),
                            const SizedBox(height: 6),
                            DropdownButtonFormField<String>(
                              initialValue: _audience,
                              isExpanded: true,
                              decoration: const InputDecoration(
                                border: OutlineInputBorder(),
                                contentPadding: EdgeInsets.symmetric(
                                  horizontal: 12,
                                  vertical: 10,
                                ),
                              ),
                              items: _audienceOptions
                                  .map(
                                    (o) => DropdownMenuItem(
                                      value: o,
                                      child: Text(o),
                                    ),
                                  )
                                  .toList(),
                              onChanged: (val) {
                                if (val != null) setState(() => _audience = val);
                              },
                            ),
                            if (_audience == 'Customers on a route') ...[
                              const SizedBox(height: 14),
                              const Text(
                                'Target route *',
                                style: TextStyle(fontWeight: FontWeight.w600),
                              ),
                              const SizedBox(height: 6),
                              Autocomplete<JsonMap>(
                                initialValue: TextEditingValue(text: _selectedRouteName ?? ''),
                                displayStringForOption: (option) =>
                                    (option['name'] as String?) ?? (option['id'] as String? ?? ''),
                                optionsBuilder: (textEditingValue) {
                                  final items = routesAsync?.asData?.value.items ?? const <JsonMap>[];
                                  if (textEditingValue.text.isEmpty) return items;
                                  final q = textEditingValue.text.toLowerCase();
                                  return items.where((r) {
                                    final name = (r['name'] as String? ?? '').toLowerCase();
                                    final id = (r['id'] as String? ?? '').toLowerCase();
                                    return name.contains(q) || id.contains(q);
                                  });
                                },
                                onSelected: (selection) {
                                  setState(() {
                                    _selectedRouteId = selection['id'] as String;
                                    _selectedRouteName =
                                        selection['name'] as String? ?? selection['id'] as String;
                                  });
                                },
                                fieldViewBuilder: (context, controller, focusNode, onFieldSubmitted) {
                                  return TextFormField(
                                    controller: controller,
                                    focusNode: focusNode,
                                    decoration: InputDecoration(
                                      hintText: 'Search and select route',
                                      border: const OutlineInputBorder(),
                                      contentPadding: const EdgeInsets.symmetric(
                                        horizontal: 12,
                                        vertical: 10,
                                      ),
                                      suffixIcon: _selectedRouteId != null
                                          ? IconButton(
                                              icon: const Icon(Icons.clear, size: 16),
                                              onPressed: () {
                                                controller.clear();
                                                setState(() {
                                                  _selectedRouteId = null;
                                                  _selectedRouteName = null;
                                                });
                                              },
                                            )
                                          : (routesAsync?.isLoading ?? false)
                                              ? const SizedBox(
                                                  width: 16,
                                                  height: 16,
                                                  child: Center(
                                                    child: CircularProgressIndicator(strokeWidth: 2),
                                                  ),
                                                )
                                              : const Icon(Icons.search, size: 18),
                                    ),
                                    onChanged: (text) {
                                      if (_selectedRouteId != null && text != _selectedRouteName) {
                                        setState(() {
                                          _selectedRouteId = null;
                                          _selectedRouteName = null;
                                        });
                                      }
                                    },
                                    validator: (_) {
                                      if (_selectedRouteId == null || _selectedRouteId!.trim().isEmpty) {
                                        return 'Select a route for route-specific announcements.';
                                      }
                                      return null;
                                    },
                                  );
                                },
                              ),
                            ],
                            if (_audience == 'Customers of one trip') ...[
                              const SizedBox(height: 14),
                              const Text(
                                'Target trip *',
                                style: TextStyle(fontWeight: FontWeight.w600),
                              ),
                              const SizedBox(height: 6),
                              Autocomplete<JsonMap>(
                                initialValue: TextEditingValue(text: _selectedTripName ?? ''),
                                displayStringForOption: (option) {
                                  final code = option['code'] ?? option['tripCode'] ?? option['id'] ?? '';
                                  final route = option['route'] ?? '';
                                  return route.toString().isNotEmpty ? '$code - $route' : '$code';
                                },
                                optionsBuilder: (textEditingValue) {
                                  final items = tripsAsync?.asData?.value.items ?? const <JsonMap>[];
                                  if (textEditingValue.text.isEmpty) return items;
                                  final q = textEditingValue.text.toLowerCase();
                                  return items.where((t) {
                                    final code = (t['code'] ?? t['tripCode'] ?? '').toString().toLowerCase();
                                    final route = (t['route'] ?? '').toString().toLowerCase();
                                    final id = (t['id'] ?? '').toString().toLowerCase();
                                    return code.contains(q) || route.contains(q) || id.contains(q);
                                  });
                                },
                                onSelected: (selection) {
                                  setState(() {
                                    _selectedTripId = selection['id'] as String;
                                    final code = selection['code'] ?? selection['tripCode'] ?? selection['id'] ?? '';
                                    final route = selection['route'] ?? '';
                                    _selectedTripName = route.toString().isNotEmpty ? '$code - $route' : '$code';
                                  });
                                },
                                fieldViewBuilder: (context, controller, focusNode, onFieldSubmitted) {
                                  return TextFormField(
                                    controller: controller,
                                    focusNode: focusNode,
                                    decoration: InputDecoration(
                                      hintText: 'Search and select trip',
                                      border: const OutlineInputBorder(),
                                      contentPadding: const EdgeInsets.symmetric(
                                        horizontal: 12,
                                        vertical: 10,
                                      ),
                                      suffixIcon: _selectedTripId != null
                                          ? IconButton(
                                              icon: const Icon(Icons.clear, size: 16),
                                              onPressed: () {
                                                controller.clear();
                                                setState(() {
                                                  _selectedTripId = null;
                                                  _selectedTripName = null;
                                                });
                                              },
                                            )
                                          : (tripsAsync?.isLoading ?? false)
                                              ? const SizedBox(
                                                  width: 16,
                                                  height: 16,
                                                  child: Center(
                                                    child: CircularProgressIndicator(strokeWidth: 2),
                                                  ),
                                                )
                                              : const Icon(Icons.search, size: 18),
                                    ),
                                    onChanged: (text) {
                                      if (_selectedTripId != null && text != _selectedTripName) {
                                        setState(() {
                                          _selectedTripId = null;
                                          _selectedTripName = null;
                                        });
                                      }
                                    },
                                    validator: (_) {
                                      if (_selectedTripId == null || _selectedTripId!.trim().isEmpty) {
                                        return 'Select a trip for trip-specific announcements.';
                                      }
                                      return null;
                                    },
                                  );
                                },
                              ),
                            ],
                            const SizedBox(height: 14),
                            Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      const Text(
                                        'Channel',
                                        style: TextStyle(
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                      const SizedBox(height: 6),
                                      DropdownButtonFormField<String>(
                                        initialValue: _channel,
                                        isExpanded: true,
                                        decoration: const InputDecoration(
                                          border: OutlineInputBorder(),
                                          contentPadding:
                                              EdgeInsets.symmetric(
                                            horizontal: 12,
                                            vertical: 10,
                                          ),
                                        ),
                                        items: _channelOptions
                                            .map(
                                              (c) => DropdownMenuItem(
                                                value: c,
                                                child: Text(c),
                                              ),
                                            )
                                            .toList(),
                                        onChanged: (val) {
                                          if (val != null) {
                                            setState(() => _channel = val);
                                          }
                                        },
                                      ),
                                    ],
                                  ),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      const Text(
                                        'When',
                                        style: TextStyle(
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                      const SizedBox(height: 6),
                                      DropdownButtonFormField<String>(
                                        initialValue: _when,
                                        isExpanded: true,
                                        decoration: const InputDecoration(
                                          border: OutlineInputBorder(),
                                          contentPadding:
                                              EdgeInsets.symmetric(
                                            horizontal: 12,
                                            vertical: 10,
                                          ),
                                        ),
                                        items: const [
                                          DropdownMenuItem(
                                            value: 'now',
                                            child: Text('Send now'),
                                          ),
                                          DropdownMenuItem(
                                            value: 'later',
                                            child: Text('Schedule'),
                                          ),
                                        ],
                                        onChanged: (val) {
                                          if (val != null) {
                                            setState(() => _when = val);
                                          }
                                        },
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                            if (_when == 'later') ...[
                              const SizedBox(height: 14),
                              const Text(
                                'Date and time (if scheduled) *',
                                style: TextStyle(fontWeight: FontWeight.w600),
                              ),
                              const SizedBox(height: 6),
                              InkWell(
                                onTap: _pickDateTime,
                                child: Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 12,
                                    vertical: 12,
                                  ),
                                  decoration: BoxDecoration(
                                    border: Border.all(color: Colors.grey),
                                    borderRadius: BorderRadius.circular(4),
                                  ),
                                  child: Row(
                                    mainAxisAlignment:
                                        MainAxisAlignment.spaceBetween,
                                    children: [
                                      Text(
                                        _scheduledDate != null
                                            ? DateFormat('dd MMM yyyy, hh:mm a')
                                                .format(_scheduledDate!)
                                            : 'Pick date and time',
                                      ),
                                      const Icon(
                                        Icons.calendar_today,
                                        size: 16,
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                      const SizedBox(width: 24),
                      // Live Phone Preview (Right side)
                      Expanded(
                        flex: 2,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.center,
                          children: [
                            const Text(
                              'Phone Preview',
                              style: TextStyle(
                                fontWeight: FontWeight.bold,
                                fontSize: 13,
                              ),
                            ),
                            const SizedBox(height: 10),
                            Container(
                              width: 240,
                              height: 380,
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: isDark
                                    ? const Color(0xFF0F1C27)
                                    : const Color(0xFFF1F5F9),
                                borderRadius: BorderRadius.circular(24),
                                border: Border.all(
                                  color: Colors.grey.shade400,
                                  width: 3,
                                ),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  // Top notch
                                  Center(
                                    child: Container(
                                      width: 60,
                                      height: 6,
                                      decoration: BoxDecoration(
                                        color: Colors.grey.shade400,
                                        borderRadius: BorderRadius.circular(3),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(height: 24),
                                  // Notification card
                                  Container(
                                    padding: const EdgeInsets.all(10),
                                    decoration: BoxDecoration(
                                      color: isDark
                                          ? const Color(0xFF1E293B)
                                          : Colors.white,
                                      borderRadius: BorderRadius.circular(10),
                                      boxShadow: const [
                                        BoxShadow(
                                          color: Colors.black12,
                                          blurRadius: 4,
                                          offset: Offset(0, 2),
                                        ),
                                      ],
                                    ),
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          children: [
                                            const Icon(
                                              Icons.directions_bus,
                                              size: 14,
                                              color: AbraColors.blue,
                                            ),
                                            const SizedBox(width: 4),
                                            const Text(
                                              'Abra Travels',
                                              style: TextStyle(
                                                fontSize: 11,
                                                fontWeight: FontWeight.bold,
                                              ),
                                            ),
                                            const Spacer(),
                                            Text(
                                              _channel.contains('WhatsApp')
                                                  ? 'WhatsApp'
                                                  : 'Push',
                                              style: const TextStyle(
                                                fontSize: 9,
                                                color: Colors.grey,
                                              ),
                                            ),
                                          ],
                                        ),
                                        const SizedBox(height: 6),
                                        Text(
                                          _titleController.text.isNotEmpty
                                              ? _titleController.text
                                              : 'Title',
                                          style: const TextStyle(
                                            fontSize: 12,
                                            fontWeight: FontWeight.bold,
                                          ),
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          _bodyController.text.isNotEmpty
                                              ? _bodyController.text
                                              : 'Message body will appear here...',
                                          style: const TextStyle(
                                            fontSize: 11,
                                            color: Colors.grey,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const Divider(),
              // Actions
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  OutlinedButton(
                    onPressed: _isSubmitting
                        ? null
                        : () => Navigator.of(context).pop(),
                    child: const Text('Cancel'),
                  ),
                  const SizedBox(width: 12),
                  OutlinedButton(
                    onPressed: canSaveOrSend ? () => _submit('DRAFT') : null,
                    child: const Text('Save draft'),
                  ),
                  const SizedBox(width: 12),
                  ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AbraColors.blue,
                      foregroundColor: Colors.white,
                    ),
                    onPressed: canSaveOrSend ? () => _submit('SEND') : null,
                    child: _isSubmitting
                        ? const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white,
                            ),
                          )
                        : Text(_when == 'later' ? 'Schedule' : 'Send'),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// ============================================================================
// 5. VIEW ANNOUNCEMENT DETAILS DIALOG
// ============================================================================

class _AnnouncementDetailsDialog extends StatelessWidget {
  const _AnnouncementDetailsDialog({required this.item});

  final AnnouncementItem item;

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(item.title),
      content: SizedBox(
        width: 480,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              item.body,
              style: const TextStyle(fontSize: 14),
            ),
            const SizedBox(height: 16),
            const Divider(),
            const SizedBox(height: 8),
            _infoRow('Audience:', item.audience),
            _infoRow('Channel:', item.channel),
            _infoRow('Status:', item.status),
            _infoRow(
              'Reached:',
              item.status == 'SENT'
                  ? NumberFormat('#,##,###').format(item.reach)
                  : '-',
            ),
            if (item.targetRouteId != null && item.targetRouteId!.isNotEmpty)
              _infoRow('Target route:', item.targetRouteId!),
            if (item.targetTripId != null && item.targetTripId!.isNotEmpty)
              _infoRow('Target trip:', item.targetTripId!),
            if (item.scheduledAt != null)
              _infoRow(
                'Scheduled for:',
                DateFormat('dd MMM yyyy, hh:mm a').format(item.scheduledAt!),
              ),
            if (item.sentAt != null)
              _infoRow(
                'Sent at:',
                DateFormat('dd MMM yyyy, hh:mm a').format(item.sentAt!),
              ),
            if (item.deliveryStats != null && item.deliveryStats!.isNotEmpty) ...[
              const SizedBox(height: 12),
              const Text(
                'Delivery statistics:',
                style: TextStyle(fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 6),
              for (final entry in item.deliveryStats!.entries)
                Builder(
                  builder: (context) {
                    final stats = entry.value is Map<String, dynamic>
                        ? entry.value as Map<String, dynamic>
                        : entry.value is Map
                            ? Map<String, dynamic>.from(entry.value as Map)
                            : <String, dynamic>{};
                    final delivered = stats['delivered'] ?? stats['succeeded'] ?? 0;
                    final failed = stats['failed'] ?? 0;
                    return Padding(
                      padding: const EdgeInsets.only(left: 8, bottom: 4),
                      child: Text(
                        '${entry.key.toUpperCase()}: Delivered $delivered, Failed $failed',
                        style: const TextStyle(fontSize: 12),
                      ),
                    );
                  },
                ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Close'),
        ),
      ],
    );
  }

  Widget _infoRow(String label, String value) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 120,
            child: Text(
              label,
              style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: const TextStyle(fontSize: 13),
            ),
          ),
        ],
      ),
    );
  }
}
