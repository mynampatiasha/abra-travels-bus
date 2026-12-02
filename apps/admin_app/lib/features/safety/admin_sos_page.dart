import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/providers.dart';
import '../../core/browser_files.dart';
import '../sales/admin_refunds_page.dart' show pickRefundProof, refundsApiProvider;

final adminSosListProvider = FutureProvider.autoDispose<List<Map<String, dynamic>>>((ref) async {
  // A failure stays a failure: it must never look like "no SOS alerts"
  final client = ref.watch(appDependenciesProvider).apiClient;
  final res = await client.get('admin/sos');
  final data = res.data;
  final list = data is List
      ? data
      : data is Map && data['alerts'] is List
      ? data['alerts'] as List
      : const <dynamic>[];
  return list.map((e) => Map<String, dynamic>.from(e as Map)).toList();
});

const _openStatuses = {'NEW', 'TRIGGERED', 'ACKNOWLEDGED', 'ESCALATED', 'RESPONDING'};

String _idOf(Map<String, dynamic> a) => '${a['id'] ?? a['_id']}';
String _statusOf(Map<String, dynamic> a) => '${a['status'] ?? 'TRIGGERED'}'.toUpperCase();
bool _isNew(Map<String, dynamic> a) => const {'NEW', 'TRIGGERED'}.contains(_statusOf(a));
bool _isOpen(Map<String, dynamic> a) => _openStatuses.contains(_statusOf(a));

/// The first of these fields that has something in it.
String _first(Map<String, dynamic> a, List<String> keys, [String fallback = '-']) {
  for (final key in keys) {
    final value = a[key];
    if (value != null && '$value'.trim().isNotEmpty) return '$value';
  }
  return fallback;
}

String _who(Map<String, dynamic> a) =>
    _first(a, ['customerName', 'customer', 'raisedByName', 'reportedByName'], 'Unknown person');

String _raisedBy(Map<String, dynamic> a) =>
    _first(a, ['raisedBy', 'reporterType'], 'CUSTOMER').toUpperCase() == 'DRIVER' ? 'Driver' : 'Passenger';

String _statusLabel(String status) => switch (status) {
  'NEW' || 'TRIGGERED' => 'New',
  'ACKNOWLEDGED' => 'Acknowledged',
  'ESCALATED' => 'Escalated',
  'RESPONDING' => 'Responding',
  'RESOLVED' => 'Resolved',
  'FALSE_ALARM' => 'False alarm',
  'CANCELLED' => 'Marked safe',
  _ => status,
};

String _when(Map<String, dynamic> a) {
  final raw = _first(a, ['createdAt', 'reportedAt', 'at'], '');
  final time = DateTime.tryParse(raw)?.toLocal();
  if (time == null) return raw.isEmpty ? '-' : raw;
  final minutes = DateTime.now().difference(time).inMinutes;
  final clock = '${time.hour.toString().padLeft(2, '0')}:${time.minute.toString().padLeft(2, '0')}';
  if (minutes < 1) return '$clock (just now)';
  if (minutes < 60) return '$clock ($minutes min ago)';
  return '${time.day}/${time.month}/${time.year} $clock';
}

({double lat, double lng})? _point(Map<String, dynamic> a, String latKey, String lngKey) {
  final lat = a[latKey], lng = a[lngKey];
  if (lat is! num || lng is! num) return null;
  return (lat: lat.toDouble(), lng: lng.toDouble());
}

/// What a staff dialog returns: the written text and the uploaded proof files.
typedef _Answer = ({String text, List<String> proofs});

/// SOS emergency board: who needs help, where they are, and who to call.
class AdminSosPage extends ConsumerStatefulWidget {
  const AdminSosPage({this.initialOpenId, super.key});

  final String? initialOpenId;

  @override
  ConsumerState<AdminSosPage> createState() => _AdminSosPageState();
}

enum _Filter { open, closed, all }

class _AdminSosPageState extends ConsumerState<AdminSosPage> {
  _Filter _filter = _Filter.open;
  String? _selectedId;
  bool _checkedInitial = false;
  bool _busy = false;
  StreamSubscription<Map<String, dynamic>>? _liveSub;
  Timer? _refreshTimer;

  @override
  void initState() {
    super.initState();
    _selectedId = widget.initialOpenId;
    // An alert opened from a notification may already be closed
    if (widget.initialOpenId?.isNotEmpty ?? false) _filter = _Filter.all;
    final nc = ref.read(appDependenciesProvider).notifications;
    _liveSub = nc.liveEvents.listen((event) {
      if ('${event['type']}'.startsWith('sos.')) _refresh();
    });
    // Fallback when the live connection is down
    _refreshTimer = Timer.periodic(const Duration(seconds: 30), (_) => _refresh());
  }

  @override
  void dispose() {
    _liveSub?.cancel();
    _refreshTimer?.cancel();
    super.dispose();
  }

  void _refresh() => ref.invalidate(adminSosListProvider);

  void _toast(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _send(String id, String action, String done, [Map<String, Object?>? body]) async {
    setState(() => _busy = true);
    try {
      await ref.read(appDependenciesProvider).apiClient.post('admin/sos/$id/$action', body: body);
      _refresh();
      _toast(done);
    } catch (_) {
      _toast('That did not work. Refresh and try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// A dialog with a required text and, for closing an alert, an optional
  /// reference and proof files. Null when cancelled.
  Future<_Answer?> _ask({
    required String title,
    required String label,
    required String confirm,
    String initial = '',
    bool withReference = false,
  }) => showDialog<_Answer>(
    context: context,
    builder: (_) => _TextDialog(
      title: title,
      label: label,
      confirm: confirm,
      initial: initial,
      withReference: withReference,
    ),
  );

  Future<void> _escalate(String id) async {
    final answer = await _ask(title: 'Escalate SOS', label: 'Escalate to', confirm: 'Send', initial: 'Safety lead');
    if (answer != null) {
      await _send(id, 'escalate', 'Recorded as escalated to ${answer.text}', {'escalatedTo': answer.text});
    }
  }

  Future<void> _note(String id) async {
    final answer = await _ask(title: 'Add note', label: 'Note (only staff see it)', confirm: 'Save');
    if (answer != null) await _send(id, 'notes', 'Note added', {'note': answer.text});
  }

  Future<void> _resolve(String id) async {
    final answer = await _ask(title: 'Resolve SOS', label: 'How was it resolved?', confirm: 'Save', withReference: true);
    if (answer != null) await _send(id, 'resolve', 'SOS alert resolved', _closing(answer));
  }

  Future<void> _falseAlarm(String id) async {
    final answer = await _ask(
      title: 'Mark as false alarm',
      label: 'What did the person say when you spoke to them?',
      confirm: 'Save',
      withReference: true,
    );
    if (answer != null) await _send(id, 'false-alarm', 'Marked as false alarm', _closing(answer));
  }

  Map<String, Object?> _closing(_Answer answer) => <String, Object?>{
    'reason': answer.text,
    if (answer.proofs.isNotEmpty) 'proofFileIds': answer.proofs,
  };

  /// Downloads one proof file of a closed alert, under its own name.
  Future<void> _openProof(String proofId) async {
    try {
      final client = ref.read(appDependenciesProvider).apiClient;
      final path = 'files/proofs/${Uri.encodeComponent(proofId)}';
      final info = (await client.get(path)).data;
      final bytes = await client.getBytes('$path/content');
      final name = info is Map ? info['originalName'] : null;
      final type = info is Map ? info['mimeType'] : null;
      downloadBytesFile(
        name is String ? name : 'sos-proof',
        bytes,
        mimeType: type is String ? type : 'application/octet-stream',
      );
    } catch (_) {
      _toast('The proof file could not be downloaded.');
    }
  }

  Future<void> _launch(Uri uri, String failed) async {
    var opened = false;
    try {
      opened = await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {}
    if (!opened) _toast(failed);
  }

  Future<void> _call(String phone) => _launch(Uri(scheme: 'tel', path: phone), 'Dial $phone from your phone.');

  @override
  Widget build(BuildContext context) {
    final canManage = ref.watch(accessProvider).can(PermissionKeys.safetyManage);
    final async = ref.watch(adminSosListProvider);
    final alerts = async.value ?? const <Map<String, dynamic>>[];
    final newCount = alerts.where(_isNew).length;
    final openCount = alerts.where(_isOpen).length;
    final shown = alerts.where((a) => switch (_filter) {
      _Filter.open => _isOpen(a),
      _Filter.closed => !_isOpen(a),
      _Filter.all => true,
    }).toList()..sort((a, b) => (_isNew(b) ? 1 : 0) - (_isNew(a) ? 1 : 0));

    if (!_checkedInitial && async.hasValue && (widget.initialOpenId?.isNotEmpty ?? false)) {
      _checkedInitial = true;
      if (!alerts.any((a) => _idOf(a) == widget.initialOpenId)) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) _toast(AbraLocalizations.of(context).text(AbraStrings.stateNoLongerAvailable));
        });
      }
    }

    final selected = shown.where((a) => _idOf(a) == _selectedId).firstOrNull ?? shown.firstOrNull;

    return Scaffold(
      backgroundColor: Colors.transparent,
      body: LayoutBuilder(
        builder: (context, box) {
          final wide = box.maxWidth >= 900;
          return RefreshIndicator(
            onRefresh: () async => _refresh(),
            child: ListView(
              padding: EdgeInsets.all(wide ? AbraSpacing.xl : AbraSpacing.md),
              children: [
                Row(
                  children: [
                    const Spacer(),
                    if (async.isLoading)
                      const Padding(
                        padding: EdgeInsets.only(right: AbraSpacing.sm),
                        child: SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
                      ),
                    OutlinedButton.icon(
                      onPressed: _refresh,
                      icon: const Icon(Icons.refresh, size: 18),
                      label: const Text('Refresh'),
                    ),
                  ],
                ),
                const SizedBox(height: AbraSpacing.md),
                if (async.hasError)
                  _Banner(
                    colour: AbraColors.danger,
                    background: AbraColors.dangerContainer,
                    icon: Icons.cloud_off,
                    text: alerts.isEmpty
                        ? 'Could not load SOS alerts. Do not assume there are none.'
                        : 'Could not refresh. This list may be out of date.',
                  )
                else if (async.hasValue)
                  _Banner(
                    colour: newCount > 0 ? AbraColors.danger : AbraColors.tealDark,
                    background: newCount > 0 ? AbraColors.dangerContainer : AbraColors.tealContainer,
                    icon: newCount > 0 ? Icons.warning_amber_rounded : Icons.check_circle_outline,
                    text: newCount > 0
                        ? '$newCount new SOS waiting. Acknowledge now.'
                        : openCount > 0
                        ? 'No new alerts. $openCount open and being handled.'
                        : 'No open SOS alerts.',
                  ),
                const SizedBox(height: AbraSpacing.md),
                Wrap(
                  spacing: AbraSpacing.sm,
                  children: [
                    for (final (value, label) in [
                      (_Filter.open, 'Open ($openCount)'),
                      (_Filter.closed, 'Closed (${alerts.length - openCount})'),
                      (_Filter.all, 'All'),
                    ])
                      ChoiceChip(
                        label: Text(label),
                        selected: _filter == value,
                        onSelected: (_) => setState(() => _filter = value),
                      ),
                  ],
                ),
                const SizedBox(height: AbraSpacing.md),
                if (async.isLoading && !async.hasValue)
                  const SizedBox(height: 200, child: Center(child: CircularProgressIndicator()))
                else if (shown.isEmpty)
                  _Panel(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 56),
                      child: Column(
                        children: [
                          const Icon(Icons.shield_outlined, size: 48, color: AbraColors.textDisabled),
                          const SizedBox(height: AbraSpacing.md),
                          Text(async.hasError ? 'Press Refresh to try again.' : 'No alerts in this list.'),
                        ],
                      ),
                    ),
                  )
                else if (wide)
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(flex: 2, child: _list(shown, selected)),
                      const SizedBox(width: AbraSpacing.lg),
                      Expanded(flex: 3, child: _detail(selected!, canManage)),
                    ],
                  )
                else ...[
                  _detail(selected!, canManage),
                  const SizedBox(height: AbraSpacing.lg),
                  _list(shown, selected),
                ],
              ],
            ),
          );
        },
      ),
    );
  }

  Widget _list(List<Map<String, dynamic>> shown, Map<String, dynamic>? selected) {
    return Column(
      children: [
        for (final a in shown)
          Padding(
            padding: const EdgeInsets.only(bottom: AbraSpacing.sm),
            child: Material(
              color: Theme.of(context).colorScheme.surface,
              shape: RoundedRectangleBorder(
                borderRadius: AbraRadius.medium,
                side: BorderSide(
                  color: selected != null && _idOf(a) == _idOf(selected) ? AbraColors.blue : Theme.of(context).dividerColor,
                  width: selected != null && _idOf(a) == _idOf(selected) ? 2 : 1,
                ),
              ),
              clipBehavior: Clip.antiAlias,
              child: InkWell(
                onTap: () => setState(() => _selectedId = _idOf(a)),
                child: Padding(
                  padding: const EdgeInsets.all(AbraSpacing.md),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Icon(Icons.warning_rounded, size: 18, color: _isNew(a) ? AbraColors.danger : AbraColors.textSecondary),
                          const SizedBox(width: 6),
                          Expanded(child: Text(_who(a), style: const TextStyle(fontWeight: FontWeight.w700))),
                          _StatusPill(status: _statusOf(a)),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text('${_raisedBy(a)} · ${_when(a)}', style: Theme.of(context).textTheme.bodySmall),
                      Text(
                        [_first(a, ['route', 'routeName'], ''), _first(a, ['busRegistration', 'bus'], '')]
                            .where((v) => v.isNotEmpty)
                            .join(' · '),
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }

  Widget _detail(Map<String, dynamic> a, bool canManage) {
    final id = _idOf(a);
    final here = _point(a, 'latitude', 'longitude');
    final bus = _point(a, 'busLatitude', 'busLongitude');
    final map = here ?? bus;
    final contacts = <(String, String, IconData)>[
      ('Call ${_raisedBy(a).toLowerCase()}', _first(a, ['contactPhone', 'phone', 'customerPhone'], ''), Icons.phone),
      if (_raisedBy(a) != 'Driver') ('Call driver', _first(a, ['driverPhone'], ''), Icons.airline_seat_recline_normal),
      ('Call operator', _first(a, ['operatorPhone'], ''), Icons.business),
      ('Police (112)', '112', Icons.local_police),
    ];
    final notes = a['notes'] is List ? (a['notes'] as List).whereType<Map<dynamic, dynamic>>().toList() : const <Map<dynamic, dynamic>>[];

    return _Panel(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Text(
                  '${_who(a)} · ${_first(a, ['alertNumber', 'id', '_id'])}',
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
                ),
              ),
              _StatusPill(status: _statusOf(a)),
            ],
          ),
          const SizedBox(height: AbraSpacing.md),
          if (canManage && _isOpen(a)) ...[
            Wrap(
              spacing: AbraSpacing.sm,
              runSpacing: AbraSpacing.sm,
              children: [
                if (_isNew(a))
                  FilledButton.icon(
                    onPressed: _busy ? null : () => _send(id, 'acknowledge', 'Acknowledged SOS alert'),
                    icon: const Icon(Icons.check, size: 18),
                    label: const Text('Acknowledge'),
                  ),
                if (_statusOf(a) != 'ESCALATED')
                  OutlinedButton.icon(
                    onPressed: _busy ? null : () => _escalate(id),
                    icon: const Icon(Icons.arrow_upward, size: 18),
                    label: const Text('Escalate'),
                  ),
                OutlinedButton.icon(
                  onPressed: _busy ? null : () => _note(id),
                  icon: const Icon(Icons.note_add_outlined, size: 18),
                  label: const Text('Add note'),
                ),
                FilledButton.icon(
                  style: FilledButton.styleFrom(backgroundColor: AbraColors.teal, foregroundColor: Colors.white),
                  onPressed: _busy ? null : () => _resolve(id),
                  icon: const Icon(Icons.done_all, size: 18),
                  label: const Text('Resolve'),
                ),
                OutlinedButton.icon(
                  onPressed: _busy ? null : () => _falseAlarm(id),
                  icon: const Icon(Icons.close, size: 18),
                  label: const Text('False alarm'),
                ),
              ],
            ),
            const SizedBox(height: AbraSpacing.md),
          ],
          Wrap(
            spacing: AbraSpacing.sm,
            runSpacing: AbraSpacing.sm,
            children: [
              for (final (label, phone, icon) in contacts)
                OutlinedButton.icon(
                  // No number on record: the button is off rather than pretending to call
                  onPressed: phone.isEmpty ? null : () => _call(phone),
                  icon: Icon(icon, size: 18),
                  label: Text(label),
                  style: label.startsWith('Police') ? OutlinedButton.styleFrom(foregroundColor: AbraColors.danger) : null,
                ),
            ],
          ),
          const Divider(height: AbraSpacing.xl),
          _kv('Phone', _first(a, ['contactPhone', 'phone', 'customerPhone'], 'Not on record')),
          _kv('Raised', _when(a)),
          _kv('Problem', _first(a, ['reason', 'note'])),
          _kv('Trip', _first(a, ['route', 'tripId', 'trip'])),
          _kv('Bus', _first(a, ['busRegistration', 'bus'])),
          _kv('PNR', _first(a, ['pnr'])),
          _kv('Driver', _first(a, ['driverName', 'driver'])),
          _kv('Operator', _first(a, ['operatorName', 'operator'])),
          if (a['address'] != null) _kv('Address', '${a['address']}'),
          if (a['escalatedTo'] != null) _kv('Escalated to', '${a['escalatedTo']}'),
          if (a['resolutionReason'] != null) _kv('Closing note', '${a['resolutionReason']}'),
          for (final note in notes) _kv('Note', '${note['note']}'),
          if (a['proofFileIds'] case final List<dynamic> proofs when proofs.isNotEmpty)
            Wrap(
              spacing: AbraSpacing.sm,
              runSpacing: AbraSpacing.sm,
              children: [
                for (var i = 0; i < proofs.length; i++)
                  OutlinedButton.icon(
                    onPressed: () => unawaited(_openProof('${proofs[i]}')),
                    icon: const Icon(Icons.attach_file, size: 18),
                    label: Text('Download proof ${i + 1}'),
                  ),
              ],
            ),
          const SizedBox(height: AbraSpacing.sm),
          if (map == null)
            const Text('No location was received with this alert or from the bus.')
          else ...[
            Text(
              here != null
                  ? 'Red pin: where the SOS was sent. Blue pin: the bus.'
                  : 'The phone sent no location. Blue pin: the bus.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: AbraSpacing.sm),
            ClipRRect(
              borderRadius: AbraRadius.medium,
              child: SizedBox(height: 300, child: _SosMap(key: ValueKey(id), person: here, bus: bus)),
            ),
            const SizedBox(height: AbraSpacing.sm),
            TextButton.icon(
              onPressed: () => _launch(
                Uri.https('www.google.com', '/maps/search/', {'api': '1', 'query': '${map.lat},${map.lng}'}),
                'Location: ${map.lat}, ${map.lng}',
              ),
              icon: const Icon(Icons.open_in_new, size: 18),
              label: const Text('Open in Google Maps'),
            ),
          ],
        ],
      ),
    );
  }

  Widget _kv(String key, String value) => Padding(
    padding: const EdgeInsets.only(bottom: 6),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(width: 108, child: Text(key, style: Theme.of(context).textTheme.bodySmall)),
        Expanded(child: SelectableText(value, style: const TextStyle(fontWeight: FontWeight.w600))),
      ],
    ),
  );
}

class _TextDialog extends ConsumerStatefulWidget {
  const _TextDialog({
    required this.title,
    required this.label,
    required this.confirm,
    required this.initial,
    required this.withReference,
  });

  final String title;
  final String label;
  final String confirm;
  final String initial;
  final bool withReference;

  @override
  ConsumerState<_TextDialog> createState() => _TextDialogState();
}

class _TextDialogState extends ConsumerState<_TextDialog> {
  late final _text = TextEditingController(text: widget.initial);
  final _reference = TextEditingController();
  final _files = <(String, String)>[];
  bool _uploading = false;
  String? _problem;

  Future<void> _addFile() async {
    final picked = await pickRefundProof();
    if (picked == null || !mounted) return;
    setState(() {
      _uploading = true;
      _problem = null;
    });
    try {
      final id = await ref.read(refundsApiProvider).uploadProof(picked.$1, picked.$2);
      if (mounted) setState(() => _files.add((id, picked.$1)));
    } on Object {
      if (mounted) {
        setState(() => _problem = 'The file could not be uploaded. Use a PDF, image or text file under 600 KB.');
      }
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  @override
  void dispose() {
    _text.dispose();
    _reference.dispose();
    super.dispose();
  }

  void _submit() {
    final text = _text.text.trim();
    if (text.isEmpty) return;
    final reference = _reference.text.trim();
    Navigator.of(context).pop<_Answer>((
      text: reference.isEmpty ? text : '$text (Reference: $reference)',
      proofs: <String>[for (final file in _files) file.$1],
    ));
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.title),
      content: SizedBox(
        width: 420,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              TextField(
                controller: _text,
                autofocus: true,
                minLines: 1,
                maxLines: 4,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(labelText: widget.label, border: const OutlineInputBorder()),
              ),
              if (widget.withReference) ...[
                const SizedBox(height: AbraSpacing.md),
                TextField(
                  controller: _reference,
                  decoration: const InputDecoration(
                    labelText: 'Reference (call log, police complaint number)',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: AbraSpacing.md),
                const Text('Proof (optional): photo, screenshot or PDF, up to 5 files of 600 KB'),
                const SizedBox(height: AbraSpacing.sm),
                Wrap(
                  spacing: AbraSpacing.sm,
                  runSpacing: AbraSpacing.sm,
                  children: [
                    for (final file in _files)
                      InputChip(
                        avatar: const Icon(Icons.attach_file, size: 16),
                        label: Text(file.$2),
                        onDeleted: () => setState(() => _files.remove(file)),
                      ),
                    OutlinedButton.icon(
                      onPressed: _uploading || _files.length >= 5 ? null : () => unawaited(_addFile()),
                      icon: const Icon(Icons.upload_file, size: 18),
                      label: Text(_uploading ? 'Uploading...' : 'Add proof'),
                    ),
                  ],
                ),
                if (_problem != null) ...[
                  const SizedBox(height: AbraSpacing.sm),
                  Text(_problem!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
                ],
              ],
            ],
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancel')),
        FilledButton(
          onPressed: _uploading || _text.text.trim().isEmpty ? null : _submit,
          child: Text(widget.confirm),
        ),
      ],
    );
  }
}

class _SosMap extends StatelessWidget {
  const _SosMap({required this.person, required this.bus, super.key});

  final ({double lat, double lng})? person;
  final ({double lat, double lng})? bus;

  @override
  Widget build(BuildContext context) {
    final centre = person ?? bus!;
    return GoogleMap(
      initialCameraPosition: CameraPosition(target: LatLng(centre.lat, centre.lng), zoom: 13),
      gestureRecognizers: <Factory<OneSequenceGestureRecognizer>>{
        Factory<OneSequenceGestureRecognizer>(EagerGestureRecognizer.new),
      },
      markers: <Marker>{
        if (person != null)
          Marker(
            markerId: const MarkerId('person'),
            position: LatLng(person!.lat, person!.lng),
            infoWindow: const InfoWindow(title: 'SOS sent from here'),
          ),
        if (bus != null)
          Marker(
            markerId: const MarkerId('bus'),
            position: LatLng(bus!.lat, bus!.lng),
            infoWindow: const InfoWindow(title: 'Bus'),
            icon: BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueAzure),
          ),
      },
    );
  }
}

class _Panel extends StatelessWidget {
  const _Panel({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => Container(
    width: double.infinity,
    padding: const EdgeInsets.all(AbraSpacing.lg),
    decoration: BoxDecoration(
      color: Theme.of(context).colorScheme.surface,
      borderRadius: AbraRadius.medium,
      border: Border.all(color: Theme.of(context).dividerColor),
      boxShadow: AbraShadows.soft,
    ),
    child: child,
  );
}

class _Banner extends StatelessWidget {
  const _Banner({required this.colour, required this.background, required this.icon, required this.text});

  final Color colour;
  final Color background;
  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: true,
    child: Container(
      padding: const EdgeInsets.all(AbraSpacing.md),
      decoration: BoxDecoration(color: background, borderRadius: AbraRadius.medium),
      child: Row(
        children: [
          Icon(icon, color: colour),
          const SizedBox(width: AbraSpacing.sm),
          Expanded(child: Text(text, style: TextStyle(color: colour, fontWeight: FontWeight.w700))),
        ],
      ),
    ),
  );
}

class _StatusPill extends StatelessWidget {
  const _StatusPill({required this.status});

  final String status;

  @override
  Widget build(BuildContext context) {
    final (background, foreground) = switch (status) {
      'NEW' || 'TRIGGERED' || 'ESCALATED' => (AbraColors.dangerContainer, AbraColors.danger),
      'ACKNOWLEDGED' || 'RESPONDING' => (AbraColors.orangeContainer, AbraColors.orangeDark),
      'RESOLVED' || 'CANCELLED' => (AbraColors.tealContainer, AbraColors.tealDark),
      _ => (AbraColors.navyContainer, AbraColors.navy),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
      decoration: BoxDecoration(color: background, borderRadius: BorderRadius.circular(AbraRadius.pill)),
      child: Text(_statusLabel(status), style: TextStyle(color: foreground, fontSize: 11, fontWeight: FontWeight.w700)),
    );
  }
}
