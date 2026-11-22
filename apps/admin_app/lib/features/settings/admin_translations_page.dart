import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_permissions/shared_permissions.dart';

import '../../app/providers.dart';
import '../../core/browser_files.dart';

/// The apps whose texts can be changed, as the backend names them.
const Map<String, String> translationApps = <String, String>{
  'shared': 'Shared (every app)',
  'customer': 'Customer app',
  'admin': 'Admin app',
  'portal': 'Bus owner portal',
  'driver': 'Driver app',
};

/// One message of one language, as GET /admin/translations returns it.
class TranslationEntry {
  const TranslationEntry({
    required this.namespace,
    required this.language,
    required this.key,
    required this.english,
    required this.placeholders,
    required this.bundled,
    required this.override,
    required this.text,
    required this.missing,
    this.updatedByName,
  });

  factory TranslationEntry.fromJson(JsonMap json) => TranslationEntry(
    namespace: json['namespace'] as String,
    language: json['language'] as String,
    key: json['key'] as String,
    english: json['english'] as String? ?? '',
    placeholders: <String>[
      for (final name in json['placeholders'] as List? ?? const <Object?>[]) '$name',
    ],
    bundled: json['bundled'] as String?,
    override: json['override'] as String?,
    text: json['text'] as String?,
    missing: json['missing'] as bool? ?? false,
    updatedByName: json['updatedByName'] as String?,
  );

  final String namespace;
  final String language;
  final String key;
  final String english;
  final List<String> placeholders;
  final String? bundled;
  final String? override;
  final String? text;
  final bool missing;
  final String? updatedByName;
}

/// Picks the CSV of a filled translation pack: its name and bytes, or null.
/// Tests replace it; the browser's file chooser is used otherwise.
Future<(String, Uint8List)?> Function() pickTranslationFile = () async {
  final picked = await FilePicker.pickFiles(
    type: FileType.custom,
    allowedExtensions: const <String>['csv'],
    withData: true,
  );
  final file = picked?.files.single;
  final bytes = file?.bytes;
  return file == null || bytes == null ? null : (file.name, bytes);
};

/// The reason the server gave, in its own words (a refused placeholder,
/// for example), or a plain fallback.
String translationErrorText(Object error) {
  if (error is AppException) {
    final failure = error.failure;
    if (failure is ApiFailure) {
      final issues = failure.details['issues'];
      if (issues is List && issues.isNotEmpty && issues.first is Map) {
        final message = (issues.first as Map)['message'];
        if (message is String && message.isNotEmpty) return message;
      }
      if (failure.statusCode == 403) {
        return 'You do not have permission to change translations.';
      }
      return failure.message;
    }
  }
  return 'Something went wrong. Please try again.';
}

/// System › Translations: search every app text in one language, change a
/// text, see what is missing, and download or upload the translation pack.
/// Staff with content.read see it; content.manage may change texts.
/// Nothing here is machine translated: every text comes from a person.
class AdminTranslationsPage extends ConsumerStatefulWidget {
  const AdminTranslationsPage({super.key});

  @override
  ConsumerState<AdminTranslationsPage> createState() =>
      _AdminTranslationsPageState();
}

class _AdminTranslationsPageState extends ConsumerState<AdminTranslationsPage> {
  static const int _pageSize = 50;

  String _language = 'hi';
  String _namespace = '';
  bool _missingOnly = false;
  int _page = 1;
  final TextEditingController _search = TextEditingController();

  bool _loading = true;
  String? _error;
  List<TranslationEntry> _rows = const <TranslationEntry>[];
  int _total = 0;
  JsonMap? _report;

  ApiClient get _api => ref.read(appDependenciesProvider).apiClient;
  bool get _canManage =>
      ref.read(accessProvider).can(PermissionKeys.contentManage);

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await _api.get(
        'admin/translations',
        query: <String, Object?>{
          'language': _language,
          if (_namespace.isNotEmpty) 'namespace': _namespace,
          if (_search.text.trim().isNotEmpty) 'search': _search.text.trim(),
          'missingOnly': '$_missingOnly',
          'page': _page,
          'pageSize': _pageSize,
        },
      );
      final rows = list.decodeList(TranslationEntry.fromJson);
      final total = list.page?.total ?? rows.length;
      final report = (await _api.get(
        'admin/translations/missing',
        query: <String, Object?>{'language': _language},
      )).decodeObject((json) => json);
      if (!mounted) return;
      setState(() {
        _rows = rows;
        _total = total;
        _report = report;
        _loading = false;
      });
    } on Object catch (error) {
      if (!mounted) return;
      setState(() {
        _error = translationErrorText(error);
        _loading = false;
      });
    }
  }

  void _reload({bool firstPage = true}) {
    if (firstPage) _page = 1;
    _load();
  }

  String get _languageName => AbraLocaleConfig.priorityLanguages
      .firstWhere((l) => l.tag == _language)
      .nativeName;

  void _toast(String message) => ScaffoldMessenger.of(
    context,
  ).showSnackBar(SnackBar(content: Text(message)));

  // ----- export and import -----

  Future<void> _export() async {
    try {
      final query = _namespace.isEmpty ? '' : '?namespace=$_namespace';
      final bytes = await _api.getBytes('admin/translations/export$query');
      downloadBytesFile(
        'abra-translations-${_namespace.isEmpty ? 'all' : _namespace}.csv',
        bytes,
        mimeType: 'text/csv',
      );
      if (mounted) _toast('Translation pack downloaded.');
    } on Object catch (error) {
      if (mounted) _toast(translationErrorText(error));
    }
  }

  Future<JsonMap> _upload(String name, Uint8List bytes, {required bool dryRun}) async {
    final response = await _api.postForm(
      'admin/translations/import?dryRun=$dryRun',
      FormData.fromMap(<String, Object?>{
        'file': MultipartFile.fromBytes(bytes, filename: name),
      }),
    );
    return response.decodeObject((json) => json);
  }

  Future<void> _import() async {
    final picked = await pickTranslationFile();
    if (picked == null || !mounted) return;
    final (name, bytes) = picked;
    JsonMap check;
    try {
      check = await _upload(name, bytes, dryRun: true);
    } on Object catch (error) {
      if (mounted) _toast(translationErrorText(error));
      return;
    }
    if (!mounted) return;
    final changed = (check['changed'] as num?)?.toInt() ?? 0;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => _ImportCheckDialog(fileName: name, check: check),
    );
    if (confirmed != true || changed == 0 || !mounted) return;
    try {
      final saved = await _upload(name, bytes, dryRun: false);
      if (!mounted) return;
      _toast(
        '${saved['changed']} texts saved. The apps show them on their next start.',
      );
      _reload();
    } on Object catch (error) {
      if (mounted) _toast(translationErrorText(error));
    }
  }

  // ----- one text -----

  Future<void> _edit(TranslationEntry entry) async {
    final saved = await showDialog<bool>(
      context: context,
      builder: (context) => _EditTranslationDialog(
        entry: entry,
        languageName: _languageName,
        api: _api,
      ),
    );
    if (saved == true && mounted) {
      _toast('Saved. The apps show it on their next start.');
      _reload(firstPage: false);
    }
  }

  // ----- layout -----

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final pages = (_total / _pageSize).ceil();
    return Scaffold(
      body: ListView(
        padding: const EdgeInsets.all(24),
        children: <Widget>[
          Text('Translations', style: theme.textTheme.headlineSmall),
          const SizedBox(height: 4),
          const Text(
            'Change the wording of any app in any of the 8 languages. A change '
            'replaces the text the app came with, on its next start. Nothing is '
            'machine translated: every text here comes from a person.',
          ),
          const SizedBox(height: 16),
          Wrap(
            spacing: 12,
            runSpacing: 12,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              DropdownButton<String>(
                key: const ValueKey<String>('translations-language'),
                value: _language,
                items: <DropdownMenuItem<String>>[
                  for (final language in AbraLocaleConfig.priorityLanguages)
                    DropdownMenuItem<String>(
                      value: language.tag,
                      child: Text('${language.nativeName} (${language.tag})'),
                    ),
                ],
                onChanged: (value) {
                  if (value == null) return;
                  setState(() => _language = value);
                  _reload();
                },
              ),
              DropdownButton<String>(
                key: const ValueKey<String>('translations-app'),
                value: _namespace,
                items: <DropdownMenuItem<String>>[
                  const DropdownMenuItem<String>(value: '', child: Text('All apps')),
                  for (final entry in translationApps.entries)
                    DropdownMenuItem<String>(
                      value: entry.key,
                      child: Text(entry.value),
                    ),
                ],
                onChanged: (value) {
                  if (value == null) return;
                  setState(() => _namespace = value);
                  _reload();
                },
              ),
              SizedBox(
                width: 280,
                child: TextField(
                  key: const ValueKey<String>('translations-search'),
                  controller: _search,
                  decoration: const InputDecoration(
                    labelText: 'Search key, English or text',
                    prefixIcon: Icon(Icons.search),
                  ),
                  onSubmitted: (_) => _reload(),
                ),
              ),
              FilterChip(
                label: const Text('Missing only'),
                selected: _missingOnly,
                onSelected: (value) {
                  setState(() => _missingOnly = value);
                  _reload();
                },
              ),
              OutlinedButton.icon(
                icon: const Icon(Icons.download_outlined),
                label: const Text('Download CSV'),
                onPressed: _export,
              ),
              if (_canManage)
                OutlinedButton.icon(
                  icon: const Icon(Icons.upload_file_outlined),
                  label: const Text('Import CSV'),
                  onPressed: _import,
                ),
            ],
          ),
          const SizedBox(height: 16),
          if (_report != null) _MissingReportCard(report: _report!, languageName: _languageName),
          const SizedBox(height: 16),
          if (_loading)
            const Center(child: CircularProgressIndicator())
          else if (_error != null)
            Column(
              children: <Widget>[
                Text(_error!),
                TextButton(onPressed: _load, child: const Text('Try again')),
              ],
            )
          else if (_rows.isEmpty)
            const Text('No texts match.')
          else ...<Widget>[
            Text('$_total texts'),
            for (final entry in _rows)
              _TranslationTile(
                entry: entry,
                canManage: _canManage,
                onEdit: () => _edit(entry),
              ),
            if (pages > 1)
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: <Widget>[
                  TextButton(
                    onPressed: _page > 1
                        ? () {
                            _page -= 1;
                            _load();
                          }
                        : null,
                    child: const Text('Previous'),
                  ),
                  Text('Page $_page of $pages'),
                  TextButton(
                    onPressed: _page < pages
                        ? () {
                            _page += 1;
                            _load();
                          }
                        : null,
                    child: const Text('Next'),
                  ),
                ],
              ),
          ],
        ],
      ),
    );
  }
}

class _MissingReportCard extends StatelessWidget {
  const _MissingReportCard({required this.report, required this.languageName});

  final JsonMap report;
  final String languageName;

  @override
  Widget build(BuildContext context) {
    final namespaces = report['namespaces'] as List? ?? const <Object?>[];
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text(
              'Missing in $languageName: ${report['missing']} of ${report['total']} texts',
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: <Widget>[
                for (final item in namespaces.whereType<Map<Object?, Object?>>())
                  Chip(
                    label: Text(
                      '${translationApps[item['namespace']] ?? item['namespace']}: '
                      '${item['missing']} missing',
                    ),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _TranslationTile extends StatelessWidget {
  const _TranslationTile({
    required this.entry,
    required this.canManage,
    required this.onEdit,
  });

  final TranslationEntry entry;
  final bool canManage;
  final VoidCallback onEdit;

  @override
  Widget build(BuildContext context) {
    final status = entry.override != null
        ? 'Changed here'
        : entry.missing
        ? 'Missing'
        : 'From the app';
    return Card(
      key: ValueKey<String>('translation-${entry.namespace}-${entry.key}'),
      child: ListTile(
        title: Text(entry.key),
        subtitle: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text('${translationApps[entry.namespace] ?? entry.namespace} · English: ${entry.english}'),
            Text(entry.text ?? 'Not translated: English is shown'),
            if (entry.override != null && entry.updatedByName != null)
              Text('Changed by ${entry.updatedByName}'),
          ],
        ),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Chip(label: Text(status)),
            if (canManage)
              IconButton(
                tooltip: 'Edit',
                icon: const Icon(Icons.edit_outlined),
                onPressed: onEdit,
              ),
          ],
        ),
      ),
    );
  }
}

class _EditTranslationDialog extends StatefulWidget {
  const _EditTranslationDialog({
    required this.entry,
    required this.languageName,
    required this.api,
  });

  final TranslationEntry entry;
  final String languageName;
  final ApiClient api;

  @override
  State<_EditTranslationDialog> createState() => _EditTranslationDialogState();
}

class _EditTranslationDialogState extends State<_EditTranslationDialog> {
  late final TextEditingController _text = TextEditingController(
    text: widget.entry.text ?? '',
  );
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _save(String? text) async {
    final entry = widget.entry;
    if (text != null && text.trim().isEmpty) {
      setState(() => _error = 'Write the text, or press Cancel.');
      return;
    }
    // Checked here for a quick answer; the server checks it again.
    if (text != null &&
        !_sameNames(MessagePlaceholders.of(text), entry.placeholders.toSet())) {
      setState(
        () => _error = entry.placeholders.isEmpty
            ? 'The English text has no placeholders, so this one must have none.'
            : 'Keep exactly these placeholders: ${entry.placeholders.map((p) => '{$p}').join(' ')}',
      );
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.api.put(
        'admin/translations/${entry.namespace}/${entry.language}/${entry.key}',
        body: <String, Object?>{'text': text},
      );
      if (mounted) Navigator.of(context).pop(true);
    } on Object catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = translationErrorText(error);
      });
    }
  }

  static bool _sameNames(Set<String> a, Set<String> b) =>
      a.length == b.length && a.containsAll(b);

  @override
  Widget build(BuildContext context) {
    final entry = widget.entry;
    return AlertDialog(
      title: Text('${entry.key} · ${widget.languageName}'),
      content: SizedBox(
        width: 520,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text('English: ${entry.english}'),
            if (entry.bundled != null && entry.language != 'en')
              Text('In the app today: ${entry.bundled}'),
            if (entry.placeholders.isNotEmpty)
              Text(
                'Keep these placeholders: ${entry.placeholders.map((p) => '{$p}').join(' ')}',
              ),
            const SizedBox(height: 12),
            TextField(
              key: const ValueKey<String>('translation-text'),
              controller: _text,
              minLines: 1,
              maxLines: 6,
              maxLength: 2000,
              decoration: InputDecoration(
                labelText: 'Text in ${widget.languageName}',
                errorText: _error,
                errorMaxLines: 3,
              ),
            ),
          ],
        ),
      ),
      actions: <Widget>[
        TextButton(
          onPressed: _busy ? null : () => Navigator.of(context).pop(false),
          child: const Text('Cancel'),
        ),
        if (entry.override != null)
          TextButton(
            onPressed: _busy ? null : () => _save(null),
            child: const Text('Undo change'),
          ),
        FilledButton(
          onPressed: _busy ? null : () => _save(_text.text),
          child: const Text('Save'),
        ),
      ],
    );
  }
}

class _ImportCheckDialog extends StatelessWidget {
  const _ImportCheckDialog({required this.fileName, required this.check});

  final String fileName;
  final JsonMap check;

  @override
  Widget build(BuildContext context) {
    final changed = (check['changed'] as num?)?.toInt() ?? 0;
    final unchanged = (check['unchanged'] as num?)?.toInt() ?? 0;
    final refused = (check['refused'] as List? ?? const <Object?>[])
        .whereType<Map<Object?, Object?>>()
        .toList();
    final ignored = (check['ignoredColumns'] as List? ?? const <Object?>[]);
    return AlertDialog(
      title: Text('Import $fileName'),
      content: SizedBox(
        width: 560,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Text('$changed texts will change. $unchanged are the same as now.'),
              if (ignored.isNotEmpty)
                Text('Columns not used: ${ignored.join(', ')}.'),
              if (refused.isNotEmpty) ...<Widget>[
                const SizedBox(height: 8),
                Text('${refused.length} texts are refused and will be left out:'),
                for (final row in refused)
                  Text(
                    'Line ${row['line']} · ${row['key']}'
                    '${row['language'] == null ? '' : ' (${row['language']})'}: ${row['reason']}',
                  ),
              ],
            ],
          ),
        ),
      ),
      actions: <Widget>[
        TextButton(
          onPressed: () => Navigator.of(context).pop(false),
          child: const Text('Cancel'),
        ),
        if (changed > 0)
          FilledButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: Text('Save $changed texts'),
          ),
      ],
    );
  }
}
