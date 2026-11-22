import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';

/// Admin: how the assistant is doing (GET /admin/assistant/insights), counted
/// on the server from the turn log, which never holds what people wrote.
final assistantInsightsProvider = FutureProvider.autoDispose.family<Map<String, Object?>, int>((ref, days) async {
  final client = ref.watch(appDependenciesProvider).apiClient;
  final res = await client.get('admin/assistant/insights', query: <String, Object?>{'days': days});
  return res.data is Map ? Map<String, Object?>.from(res.data as Map) : <String, Object?>{};
});

class AssistantInsightsPage extends ConsumerStatefulWidget {
  const AssistantInsightsPage({super.key});

  @override
  ConsumerState<AssistantInsightsPage> createState() => _AssistantInsightsPageState();
}

class _AssistantInsightsPageState extends ConsumerState<AssistantInsightsPage> {
  int _days = 7;

  @override
  Widget build(BuildContext context) {
    final insights = ref.watch(assistantInsightsProvider(_days));
    return ListView(
      padding: const EdgeInsets.all(AbraSpacing.xl),
      children: <Widget>[
        Row(
          children: <Widget>[
            Expanded(
              child: Text('Assistant insights', style: Theme.of(context).textTheme.headlineSmall),
            ),
            SegmentedButton<int>(
              segments: const <ButtonSegment<int>>[
                ButtonSegment<int>(value: 7, label: Text('7 days')),
                ButtonSegment<int>(value: 30, label: Text('30 days')),
              ],
              selected: <int>{_days},
              onSelectionChanged: (value) => setState(() => _days = value.first),
            ),
          ],
        ),
        const SizedBox(height: AbraSpacing.sm),
        const Text('Counted from the assistant log, which keeps facts about each answer and never what people wrote.'),
        const SizedBox(height: AbraSpacing.lg),
        insights.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (error, _) => const Text('The insights could not be loaded. Try again.'),
          data: (data) => _Insights(data: data),
        ),
      ],
    );
  }
}

class _Insights extends StatelessWidget {
  const _Insights({required this.data});

  final Map<String, Object?> data;

  int _int(String key) => (data[key] as num?)?.toInt() ?? 0;

  List<Map<Object?, Object?>> _list(String key) =>
      (data[key] is List ? data[key] as List : const <Object?>[]).whereType<Map<Object?, Object?>>().toList();

  @override
  Widget build(BuildContext context) {
    final thumbs = data['thumbsUpPercent'];
    final cards = <(String, String)>[
      ('Questions', '${_int('questions')}'),
      ('Failed', '${_int('failed')} (${_int('errorRatePercent')}%)'),
      ('Average answer time', '${(_int('averageMs') / 1000).toStringAsFixed(1)} s'),
      ('Thumbs up', thumbs == null ? 'No ratings yet' : '$thumbs% of ${_int('thumbsUp') + _int('thumbsDown')}'),
      ('Tokens', '${_int('promptTokens') + _int('completionTokens')}'),
      ('Streamed answers', '${_int('streamed')}'),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Wrap(
          spacing: AbraSpacing.md,
          runSpacing: AbraSpacing.md,
          children: <Widget>[
            for (final (label, value) in cards)
              SizedBox(
                width: 200,
                child: Card(
                  child: Padding(
                    padding: const EdgeInsets.all(AbraSpacing.md),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(label, style: Theme.of(context).textTheme.bodySmall),
                        const SizedBox(height: AbraSpacing.xs),
                        Text(value, style: Theme.of(context).textTheme.titleLarge),
                      ],
                    ),
                  ),
                ),
              ),
          ],
        ),
        const SizedBox(height: AbraSpacing.xl),
        Text('Questions per app', style: Theme.of(context).textTheme.titleMedium),
        if (_list('perApp').isEmpty) const Text('No questions in this period.'),
        for (final row in _list('perApp'))
          ListTile(
            dense: true,
            title: Text('${row['app']}'),
            trailing: Text('${row['questions']} questions, ${row['failed']} failed'),
          ),
        const SizedBox(height: AbraSpacing.lg),
        Text('Tools used most', style: Theme.of(context).textTheme.titleMedium),
        for (final row in _list('topTools'))
          ListTile(dense: true, title: Text('${row['tool']}'), trailing: Text('${row['uses']}')),
        const SizedBox(height: AbraSpacing.lg),
        Text('Latest failures', style: Theme.of(context).textTheme.titleMedium),
        if (_list('latestFailures').isEmpty) const Text('No failures in this period.'),
        for (final row in _list('latestFailures'))
          ListTile(dense: true, title: Text('${row['error']}'), subtitle: Text('${row['app']} · ${row['at']}')),
      ],
    );
  }
}
