import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_ui/shared_ui.dart';
import '../../app/providers.dart';
import '../../core/l10n/driver_strings.dart';
import '../../routing/driver_routes.dart';
import '../driver_core/driver_core_driver_screen.dart';
import 'driver_api_helpers.dart';

/// One checklist as the server sends it: `GET /driver/trips/:id/checklist` or `/end-checklist`.
class ChecklistData {
  ChecklistData({
    required this.tripCode,
    required this.route,
    required this.bus,
    required this.items,
  });

  factory ChecklistData.fromJson(Map<String, dynamic> json) => ChecklistData(
        tripCode: '${json['tripCode'] ?? ''}',
        route: '${json['route'] ?? ''}',
        bus: '${json['busRegistration'] ?? ''}',
        items: ((json['items'] as List?) ?? const <Object?>[])
            .whereType<Map>()
            .map((m) => ChecklistItem.fromJson(m.cast<String, dynamic>()))
            .toList(),
      );

  final String tripCode;
  final String route;
  final String bus;
  final List<ChecklistItem> items;
}

class ChecklistItem {
  ChecklistItem({
    required this.id,
    required this.label,
    required this.type,
    required this.level,
    required this.photo,
    required this.locked,
    required this.opts,
    required this.bad,
    this.autoOk,
    this.autoMessage,
    this.hint,
  });

  factory ChecklistItem.fromJson(Map<String, dynamic> json) {
    final auto = json['autoResult'];
    return ChecklistItem(
      id: '${json['id']}',
      label: '${json['label']}',
      type: '${json['type'] ?? 'yesno'}',
      level: '${json['level'] ?? 'WARN'}',
      photo: json['photo'] == true,
      locked: json['locked'] == true,
      opts: ((json['opts'] as List?) ?? const <Object?>[]).map((e) => '$e').toList(),
      bad: json['bad'] == null ? null : '${json['bad']}',
      autoOk: auto is Map ? auto['ok'] == true : null,
      autoMessage: auto is Map ? '${auto['msg'] ?? ''}' : null,
      hint: json['hint'] == null ? null : '${json['hint']}',
    );
  }

  final String id;
  final String label;
  final String type; // auto | yesno | choice | number
  final String level; // BLOCK | WARN
  final bool photo;
  final bool locked;
  final List<String> opts;
  final String? bad;
  final bool? autoOk;
  final String? autoMessage;

  /// Set for an automatic item the server cannot know (location sharing): shown under the question.
  final String? hint;

  bool get isAuto => type == 'auto';
  bool get blocks => level == 'BLOCK';
  List<String> get choices => type == 'yesno' ? const ['Yes', 'No'] : opts;
}

final preTripChecklistProvider = FutureProvider.autoDispose.family<ChecklistData, String>((ref, tripId) async {
  final res = await ref.watch(driverApiClientProvider).get('/driver/trips/$tripId/checklist');
  return ChecklistData.fromJson((res.data as Map).cast<String, dynamic>());
});

final endTripChecklistProvider = FutureProvider.autoDispose.family<ChecklistData, String>((ref, tripId) async {
  final res = await ref.watch(driverApiClientProvider).get('/driver/trips/$tripId/end-checklist');
  return ChecklistData.fromJson((res.data as Map).cast<String, dynamic>());
});

/// The answers the driver gives; shared by "Before you start" and "End of trip".
mixin _ChecklistAnswers<T extends ConsumerStatefulWidget> on ConsumerState<T> {
  final TextEditingController odometer = TextEditingController();
  final Map<String, String> answers = <String, String>{};
  final Map<String, List<String>> proofs = <String, List<String>>{};
  String? error;
  bool busy = false;

  void disposeAnswers() => odometer.dispose();

  /// The checklist's own odometer question ("odo" before the trip, "odo_end" after).
  static bool hasOdometerItem(List<ChecklistItem> items) =>
      items.any((i) => i.id == 'odo' || i.id == 'odo_end');

  /// The reading reports use: from that question, or from the separate box that
  /// is shown only when an operator has no such question.
  num? odometerReading(List<ChecklistItem> items) {
    for (final item in items) {
      if (item.id == 'odo' || item.id == 'odo_end') {
        return num.tryParse(answers[item.id] ?? '');
      }
    }
    return num.tryParse(odometer.text.trim());
  }

  bool isBad(ChecklistItem item) {
    final value = answers[item.id];
    final bad = item.bad;
    return value != null && bad != null && value.toLowerCase() == bad.toLowerCase();
  }

  Future<void> attach(String key) async {
    try {
      final files = await ref.read(proofPickerProvider)();
      if (files.isEmpty) return;
      final ids = <String>[];
      for (final file in files) {
        ids.add(await uploadProof(ref, file));
      }
      setState(() => proofs[key] = [...?proofs[key], ...ids]);
    } catch (e) {
      if (mounted) setState(() => error = plainError(AbraLocalizations.of(context), e));
    }
  }

  List<Map<String, Object?>> answerBody(List<ChecklistItem> items) => [
        for (final item in items.where((i) => !i.isAuto))
          if (answers[item.id] != null)
            <String, Object?>{
              'id': item.id,
              'label': item.label,
              'value': answers[item.id],
              'files': proofs[item.id] ?? const <String>[],
            },
      ];

  Widget itemInput(ChecklistItem item) {
    if (item.type == 'number') {
      return TextField(
        key: Key('answer-${item.id}'),
        keyboardType: TextInputType.number,
        decoration: const InputDecoration(border: OutlineInputBorder(), isDense: true),
        onChanged: (v) => setState(() {
          if (v.trim().isEmpty) {
            answers.remove(item.id);
          } else {
            answers[item.id] = v.trim();
          }
        }),
      );
    }
    return Wrap(
      spacing: 8,
      children: [
        for (final option in item.choices)
          ChoiceChip(
            key: Key('answer-${item.id}-$option'),
            label: Text(switch (option) {
              'Yes' => AbraLocalizations.of(context).text(DriverStrings.yesAnswer),
              'No' => AbraLocalizations.of(context).text(DriverStrings.noAnswer),
              _ => option,
            }),
            selected: answers[item.id] == option,
            onSelected: (_) => setState(() => answers[item.id] = option),
          ),
      ],
    );
  }

  Widget itemTile(ChecklistItem item) {
    final l10n = AbraLocalizations.of(context);
    final bad = isBad(item);
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(color: bad ? const Color(0xFFEF4444) : const Color(0xFFE2E8F0)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(child: Text(item.label, style: const TextStyle(fontWeight: FontWeight.w700))),
                _LevelBadge(blocks: item.blocks),
              ],
            ),
            if (item.hint != null && item.hint!.isNotEmpty) ...[
              const SizedBox(height: 4),
              Text(item.hint!, key: Key('hint-${item.id}'), style: const TextStyle(color: Color(0xFF64748B), fontSize: 12)),
            ],
            const SizedBox(height: 8),
            itemInput(item),
            if (item.photo || bad) ...[
              const SizedBox(height: 8),
              Row(
                children: [
                  OutlinedButton.icon(
                    key: Key('photo-${item.id}'),
                    icon: const Icon(Icons.attach_file, size: 18),
                    label: Text(item.photo ? l10n.text(DriverStrings.addPhoto) : l10n.text(DriverStrings.addProof)),
                    onPressed: () => attach(item.id),
                  ),
                  const SizedBox(width: 8),
                  if ((proofs[item.id] ?? const <String>[]).isNotEmpty)
                    Text(l10n.text(DriverStrings.filesAttached, <String, Object?>{'count': proofs[item.id]!.length}), style: const TextStyle(color: Color(0xFF16A34A))),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget odometerField() => TextField(
        key: const Key('odometer'),
        controller: odometer,
        keyboardType: TextInputType.number,
        decoration: InputDecoration(
          labelText: AbraLocalizations.of(context).text(DriverStrings.odometer),
          border: const OutlineInputBorder(),
        ),
      );

  Widget errorBanner() => error == null
      ? const SizedBox.shrink()
      : Container(
          key: const Key('checklist-error'),
          margin: const EdgeInsets.only(bottom: 12),
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: const Color(0xFFFEF2F2),
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: const Color(0xFFFCA5A5)),
          ),
          child: Text(error!, style: const TextStyle(color: Color(0xFFB91C1C), fontWeight: FontWeight.w600)),
        );
}

class _LevelBadge extends StatelessWidget {
  const _LevelBadge({required this.blocks});
  final bool blocks;

  @override
  Widget build(BuildContext context) {
    final color = blocks ? const Color(0xFFDC2626) : const Color(0xFFD97706);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(20)),
      child: Text(blocks ? AbraLocalizations.of(context).text(DriverStrings.mustPass) : AbraLocalizations.of(context).text(DriverStrings.warningWord), style: TextStyle(color: color, fontSize: 11, fontWeight: FontWeight.w700)),
    );
  }
}

// ===== "Before you start" =====
class DriverPreTripChecklistScreen extends ConsumerStatefulWidget {
  const DriverPreTripChecklistScreen({required this.tripId, super.key});

  final String tripId;

  @override
  ConsumerState<DriverPreTripChecklistScreen> createState() => _PreTripState();
}

class _PreTripState extends ConsumerState<DriverPreTripChecklistScreen> with _ChecklistAnswers {
  final TextEditingController _reason = TextEditingController();

  @override
  void dispose() {
    disposeAnswers();
    _reason.dispose();
    super.dispose();
  }

  Future<void> _start(ChecklistData data) async {
    final l10n = AbraLocalizations.of(context);
    setState(() {
      busy = true;
      error = null;
    });
    final client = ref.read(driverApiClientProvider);
    try {
      final reason = _reason.text.trim();
      final reading = odometerReading(data.items);
      await client.post('/driver/trips/${widget.tripId}/checklist', body: <String, Object?>{
        'odometer': ?reading,
        'items': answerBody(data.items),
        if (reason.isNotEmpty)
          'override': <String, Object?>{'reason': reason, 'files': proofs['override'] ?? const <String>[]},
      });
      await client.post('/driver/trips/${widget.tripId}/start');
      ref.invalidate(driverTripsProvider);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(l10n.text(DriverStrings.tripStartedLocationOn))));
      context.go(DriverRoutes.home);
    } catch (e) {
      if (mounted) setState(() => error = plainError(l10n, e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final checklist = ref.watch(preTripChecklistProvider(widget.tripId));
    return Scaffold(
      appBar: AbraTopBar(
        title: l10n.text(DriverStrings.beforeYouStart),
      ),
      body: checklist.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Text(plainError(l10n, e), textAlign: TextAlign.center),
              const SizedBox(height: 12),
              OutlinedButton(onPressed: () => ref.invalidate(preTripChecklistProvider(widget.tripId)), child: Text(l10n.text(AbraStrings.commonRetry))),
            ]),
          ),
        ),
        data: (data) {
          final autos = data.items.where((i) => i.isAuto).toList();
          final questions = data.items.where((i) => !i.isAuto).toList();
          final blockingBad = questions.any((i) => i.blocks && isBad(i)) || autos.any((i) => i.blocks && i.autoOk == false);
          final unanswered = questions.where((i) => i.blocks && answers[i.id] == null).toList();
          final lockedBad = [...questions.where((i) => i.locked && isBad(i)), ...autos.where((i) => i.locked && i.autoOk == false)];
          final needsOverride = questions.any((i) => i.blocks && isBad(i));
          final canStart = !busy && unanswered.isEmpty && lockedBad.isEmpty && (!needsOverride || _reason.text.trim().isNotEmpty) && !autos.any((i) => i.blocks && i.autoOk == false);
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Text('${data.route}  ${data.bus.isEmpty ? '' : '· ${data.bus}'}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
              const SizedBox(height: 14),
              errorBanner(),
              if (autos.isNotEmpty) ...[
                Text(l10n.text(DriverStrings.automaticChecks), style: TextStyle(fontWeight: FontWeight.w800)),
                const SizedBox(height: 8),
                for (final item in autos)
                  ListTile(
                    key: Key('auto-${item.id}'),
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(
                      item.autoOk == false ? Icons.cancel : Icons.check_circle,
                      color: item.autoOk == false ? const Color(0xFFEF4444) : const Color(0xFF16A34A),
                    ),
                    title: Text(item.label),
                    subtitle: Text(item.autoMessage ?? ''),
                    trailing: _LevelBadge(blocks: item.blocks),
                  ),
                const SizedBox(height: 12),
              ],
              if (questions.isNotEmpty) ...[
                Text(l10n.text(DriverStrings.answerThese), style: TextStyle(fontWeight: FontWeight.w800)),
                const SizedBox(height: 8),
                for (final item in questions) itemTile(item),
              ],
              const SizedBox(height: 4),
              if (!_ChecklistAnswers.hasOdometerItem(data.items)) odometerField(),
              if (needsOverride && lockedBad.isEmpty) ...[
                const SizedBox(height: 14),
                Text(l10n.text(DriverStrings.mustPassExplain), style: const TextStyle(color: Color(0xFFB91C1C))),
                const SizedBox(height: 8),
                TextField(
                  key: const Key('override-reason'),
                  controller: _reason,
                  maxLines: 2,
                  onChanged: (_) => setState(() {}),
                  decoration: InputDecoration(labelText: l10n.text(DriverStrings.overrideReason), border: const OutlineInputBorder()),
                ),
                const SizedBox(height: 8),
                Row(children: [
                  OutlinedButton.icon(
                    key: const Key('photo-override'),
                    icon: const Icon(Icons.attach_file, size: 18),
                    label: Text(l10n.text(DriverStrings.addPhoto)),
                    onPressed: () => attach('override'),
                  ),
                  const SizedBox(width: 8),
                  if ((proofs['override'] ?? const <String>[]).isNotEmpty) Text(l10n.text(DriverStrings.filesAttached, <String, Object?>{'count': proofs['override']!.length})),
                ]),
              ],
              if (lockedBad.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: Text(
                    l10n.text(DriverStrings.abraMinimum, <String, Object?>{'item': lockedBad.first.label}),
                    style: const TextStyle(color: Color(0xFFB91C1C), fontWeight: FontWeight.w700),
                  ),
                ),
              if (blockingBad && unanswered.isNotEmpty) const SizedBox.shrink(),
              const SizedBox(height: 18),
              FilledButton.icon(
                key: const Key('start-trip'),
                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52), backgroundColor: const Color(0xFF10B981)),
                icon: busy
                    ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                    : const Icon(Icons.play_arrow_rounded),
                label: Text(l10n.text(DriverStrings.startTripButton), style: TextStyle(fontWeight: FontWeight.w800)),
                onPressed: canStart ? () => _start(data) : null,
              ),
              if (unanswered.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text(l10n.text(DriverStrings.answerToStart, <String, Object?>{'count': unanswered.length}), textAlign: TextAlign.center, style: const TextStyle(color: Color(0xFF64748B))),
                ),
            ],
          );
        },
      ),
    );
  }
}

// ===== "End of trip" =====
class DriverEndTripChecklistScreen extends ConsumerStatefulWidget {
  const DriverEndTripChecklistScreen({required this.tripId, super.key});

  final String tripId;

  @override
  ConsumerState<DriverEndTripChecklistScreen> createState() => _EndTripState();
}

class _EndTripState extends ConsumerState<DriverEndTripChecklistScreen> with _ChecklistAnswers {
  @override
  void dispose() {
    disposeAnswers();
    super.dispose();
  }

  Future<void> _end(ChecklistData data) async {
    final l10n = AbraLocalizations.of(context);
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final reading = odometerReading(data.items);
      await ref.read(driverApiClientProvider).post('/driver/trips/${widget.tripId}/end-checklist', body: <String, Object?>{
        'odometer': ?reading,
        'items': answerBody(data.items),
      });
      ref.invalidate(driverTripsProvider);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(l10n.text(DriverStrings.tripEndedToast))));
      context.go(DriverRoutes.home);
    } catch (e) {
      if (mounted) setState(() => error = plainError(l10n, e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final checklist = ref.watch(endTripChecklistProvider(widget.tripId));
    return Scaffold(
      appBar: AbraTopBar(
        title: l10n.text(DriverStrings.endTrip),
      ),
      body: checklist.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Text(plainError(l10n, e), textAlign: TextAlign.center),
              const SizedBox(height: 12),
              OutlinedButton(onPressed: () => ref.invalidate(endTripChecklistProvider(widget.tripId)), child: Text(l10n.text(AbraStrings.commonRetry))),
            ]),
          ),
        ),
        data: (data) => ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text('${data.route}  ${data.bus.isEmpty ? '' : '· ${data.bus}'}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
            const SizedBox(height: 14),
            errorBanner(),
            for (final item in data.items.where((i) => !i.isAuto)) itemTile(item),
            if (!_ChecklistAnswers.hasOdometerItem(data.items)) odometerField(),
            const SizedBox(height: 18),
            FilledButton.icon(
              key: const Key('end-trip'),
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52), backgroundColor: const Color(0xFFEF4444)),
              icon: const Icon(Icons.flag_rounded),
              label: Text(l10n.text(DriverStrings.endTripButton), style: TextStyle(fontWeight: FontWeight.w800)),
              onPressed: busy ? null : () => _end(data),
            ),
          ],
        ),
      ),
    );
  }
}

// Kept so other screens can reference the picked file type without importing file_picker.
typedef ProofFile = PlatformFile;
