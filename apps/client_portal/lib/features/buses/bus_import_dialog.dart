import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_theme/shared_theme.dart';
import '../../app/providers.dart';
import '../../core/async_value_view.dart';
import '../../core/browser_files.dart';

// Bus import (master plan Appendix E.4 Buses "Import"). Three steps, like the crew import but
// with a check first: download the template, choose the filled CSV or Excel file and check it
// (nothing is saved), then add the right rows. Each row is checked on the server exactly like
// "Add bus"; a wrong row is listed with the reason and left out.

/// One row of the server's answer (POST client/buses/import).
class BusImportRow {
  BusImportRow({required this.row, required this.label, required this.status, required this.errors});

  final int row;
  final String label;

  /// OK (check), CREATED (saved) or ERROR.
  final String status;
  final List<String> errors;

  factory BusImportRow.fromJson(Map<String, dynamic> json) => BusImportRow(
        row: (json['row'] as num?)?.toInt() ?? 0,
        label: '${json['label'] ?? ''}',
        status: '${json['status'] ?? 'ERROR'}',
        errors: [for (final e in (json['errors'] as List?) ?? const <Object?>[]) '$e'],
      );
}

class BusImportResult {
  BusImportResult({
    required this.dryRun,
    required this.total,
    required this.accepted,
    required this.rejected,
    required this.ignoredColumns,
    required this.rows,
  });

  final bool dryRun;
  final int total;
  final int accepted;
  final int rejected;
  final List<String> ignoredColumns;
  final List<BusImportRow> rows;

  factory BusImportResult.fromJson(Map<String, dynamic> json) => BusImportResult(
        dryRun: json['dryRun'] == true,
        total: (json['total'] as num?)?.toInt() ?? 0,
        accepted: (json['accepted'] as num?)?.toInt() ?? 0,
        rejected: (json['rejected'] as num?)?.toInt() ?? 0,
        ignoredColumns: [for (final c in (json['ignoredColumns'] as List?) ?? const <Object?>[]) '$c'],
        rows: [
          for (final raw in (json['rows'] as List?) ?? const <Object?>[])
            if (raw is Map) BusImportRow.fromJson(Map<String, dynamic>.from(raw)),
        ],
      );
}

/// A chosen file: its name and its bytes.
typedef BusImportFile = ({String name, Uint8List bytes});

Future<BusImportFile?> _pickWithFilePicker() async {
  final result = await FilePicker.pickFiles(
    type: FileType.custom,
    allowedExtensions: const ['csv', 'xlsx'],
    withData: true,
  );
  final file = result?.files.firstOrNull;
  final bytes = file?.bytes;
  if (file == null || bytes == null) return null;
  return (name: file.name, bytes: bytes);
}

/// How the dialog asks for a file. Widget tests replace it (there is no file chooser in a test).
Future<BusImportFile?> Function() pickBusImportFile = _pickWithFilePicker;

String _errorText(Object error) {
  final failure = failureOf(error);
  if (failure is ApiFailure && failure.message.isNotEmpty && failure.statusCode < 500) {
    return failure.message;
  }
  if (failure is NetworkFailure) return 'No connection. Check the internet and try again.';
  return 'Something went wrong. Please try again.';
}

class BusImportDialog extends ConsumerStatefulWidget {
  const BusImportDialog({super.key, required this.onImported});

  /// Called after buses were added, to reload the list.
  final VoidCallback onImported;

  @override
  ConsumerState<BusImportDialog> createState() => _BusImportDialogState();
}

class _BusImportDialogState extends ConsumerState<BusImportDialog> {
  BusImportFile? _file;
  String? _error;
  bool _busy = false;

  /// The check (dry run) of the chosen file, then the answer of the save.
  BusImportResult? _preview;
  BusImportResult? _saved;

  ApiClient get _client => ref.read(appDependenciesProvider).apiClient;

  Future<void> _downloadTemplate(String format) async {
    try {
      final bytes = await _client.getBytes(
        format == 'xlsx' ? 'client/buses/import/template?format=xlsx' : 'client/buses/import/template',
      );
      downloadBytesFile(
        'Bus_Import_Template.$format',
        bytes,
        format == 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv',
      );
    } catch (err) {
      if (mounted) setState(() => _error = _errorText(err));
    }
  }

  Future<void> _choose() async {
    final file = await pickBusImportFile();
    if (file == null || !mounted) return;
    setState(() {
      _file = file;
      _error = null;
      _preview = null;
    });
  }

  /// Sends the file; `dryRun` true only checks. The form is built again if the upload has to be
  /// sent a second time (an expired sign-in is refreshed and the call replayed).
  Future<BusImportResult?> _send(bool dryRun) async {
    final file = _file;
    if (file == null) {
      setState(() => _error = 'Choose the filled CSV or Excel file first.');
      return null;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final path = 'client/buses/import?dryRun=$dryRun';
    FormData form() => FormData.fromMap(<String, Object?>{
          'file': MultipartFile.fromBytes(file.bytes, filename: file.name),
        });
    try {
      ApiSuccess response;
      try {
        response = await _client.postForm(path, form());
      } catch (error) {
        final failure = failureOf(error);
        if (failure is ApiFailure && failure.statusCode != 401 && failure.statusCode < 500) rethrow;
        response = await _client.postForm(path, form());
      }
      final data = response.data;
      return BusImportResult.fromJson(data is Map ? Map<String, dynamic>.from(data) : <String, dynamic>{});
    } catch (err) {
      if (mounted) setState(() => _error = _errorText(err));
      return null;
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _check() async {
    final result = await _send(true);
    if (result != null && mounted) setState(() => _preview = result);
  }

  Future<void> _confirm() async {
    final result = await _send(false);
    if (result == null || !mounted) return;
    setState(() => _saved = result);
    if (result.accepted > 0) widget.onImported();
  }

  @override
  Widget build(BuildContext context) {
    final saved = _saved;
    final preview = _preview;
    final title = saved != null
        ? 'Import summary'
        : preview != null
            ? 'Check before adding'
            : 'Import buses from a file';
    return AlertDialog(
      title: Text(title),
      content: SizedBox(
        width: 680,
        child: SingleChildScrollView(
          child: saved != null
              ? _summary(saved)
              : preview != null
                  ? _summary(preview)
                  : _form(),
        ),
      ),
      actions: [
        if (saved != null)
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Close'))
        else if (preview != null) ...[
          TextButton(
            onPressed: _busy ? null : () => setState(() => _preview = null),
            child: const Text('Choose another file'),
          ),
          FilledButton.icon(
            key: const Key('bus-import-confirm'),
            icon: _busy
                ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2))
                : const Icon(Icons.check, size: 16),
            label: Text(preview.accepted == 1 ? 'Add 1 bus' : 'Add ${preview.accepted} buses'),
            style: FilledButton.styleFrom(backgroundColor: AbraColors.blue),
            onPressed: _busy || preview.accepted == 0 ? null : _confirm,
          ),
        ] else ...[
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
          FilledButton.icon(
            key: const Key('bus-import-check'),
            icon: _busy
                ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2))
                : const Icon(Icons.fact_check_outlined, size: 16),
            label: const Text('Check file'),
            style: FilledButton.styleFrom(backgroundColor: AbraColors.blue),
            onPressed: _busy ? null : _check,
          ),
        ],
      ],
    );
  }

  Widget _box({required Widget child, Color? color, Color? border}) => Container(
        width: double.infinity,
        padding: const EdgeInsets.all(AbraSpacing.md),
        decoration: BoxDecoration(
          color: color ?? AbraColors.lightGray,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: border ?? AbraColors.border),
        ),
        child: child,
      );

  Widget _form() {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _box(
          color: const Color(0xFFF0F9FF),
          border: const Color(0xFF7DD3FC),
          child: Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            runSpacing: 8,
            spacing: 12,
            children: [
              const SizedBox(
                width: 320,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Step 1: Download the template',
                      style: TextStyle(fontWeight: FontWeight.w800, color: AbraColors.deepBlue),
                    ),
                    SizedBox(height: 3),
                    Text(
                      'It has the column names and one example row. Replace the example with your buses.',
                      style: TextStyle(fontSize: 12, color: AbraColors.textSecondary),
                    ),
                  ],
                ),
              ),
              Wrap(
                spacing: 8,
                children: [
                  FilledButton.icon(
                    icon: const Icon(Icons.download, size: 16),
                    label: const Text('Template (CSV)'),
                    style: FilledButton.styleFrom(backgroundColor: AbraColors.blue),
                    onPressed: () => _downloadTemplate('csv'),
                  ),
                  OutlinedButton.icon(
                    icon: const Icon(Icons.download, size: 16),
                    label: const Text('Template (Excel)'),
                    onPressed: () => _downloadTemplate('xlsx'),
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: AbraSpacing.md),
        _box(
          child: const Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Columns', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13)),
              SizedBox(height: 6),
              Text(
                'Required: Registration, Bus Name, Bus Type (as listed in Add bus), Seats (1 to 100).\n'
                'Optional: Layout (2+2 Seater, 2+1 Seater, 2+1 Sleeper, 1+1 Sleeper or 2+1 Semi-sleeper), '
                'Amenities (separated by ;), Make, Insurance Expiry (YYYY-MM-DD), Default Driver and '
                'Default Conductor (the phone number of a person in your crew list).\n'
                'A registration number that already exists is refused. At most 500 buses per file. '
                'Every bus added goes for approval, like a bus added by hand.',
                style: TextStyle(fontSize: 12, color: AbraColors.textSecondary, height: 1.5),
              ),
            ],
          ),
        ),
        const SizedBox(height: AbraSpacing.md),
        const Text(
          'Step 2: Choose the filled file and check it',
          style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13),
        ),
        const SizedBox(height: 6),
        Row(
          children: [
            OutlinedButton.icon(
              key: const Key('bus-import-choose'),
              icon: const Icon(Icons.attach_file, size: 16),
              label: const Text('Choose file'),
              onPressed: _busy ? null : _choose,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                _file == null ? 'No file chosen. A .csv or .xlsx file.' : _file!.name,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(color: AbraColors.textSecondary, fontSize: 12),
              ),
            ),
          ],
        ),
        if (_error != null) ...[
          const SizedBox(height: 8),
          Text(_error!, style: const TextStyle(color: AbraColors.danger, fontSize: 12)),
        ],
      ],
    );
  }

  Widget _count(String label, int value, Color fg, Color bg) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(10)),
        child: Column(
          children: [
            Text(label.toUpperCase(), style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: fg)),
            const SizedBox(height: 4),
            Text('$value', style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: fg)),
          ],
        ),
      ),
    );
  }

  String _statusText(String status) => switch (status) {
        'OK' => 'Ready to add',
        'CREATED' => 'Added',
        _ => 'Refused',
      };

  Widget _summary(BusImportResult result) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (result.dryRun)
          const Padding(
            padding: EdgeInsets.only(bottom: AbraSpacing.md),
            child: Text(
              'Nothing is saved yet. Rows marked Refused will be left out.',
              style: TextStyle(fontSize: 12, color: AbraColors.textSecondary),
            ),
          ),
        Row(
          children: [
            _count('Rows', result.total, AbraColors.navy, AbraColors.lightGray),
            const SizedBox(width: 10),
            _count(result.dryRun ? 'Ready' : 'Added', result.accepted, AbraColors.tealDark, AbraColors.tealContainer),
            const SizedBox(width: 10),
            _count('Refused', result.rejected, AbraColors.danger, AbraColors.dangerContainer),
          ],
        ),
        if (result.ignoredColumns.isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(
            'Columns not used: ${result.ignoredColumns.join(', ')}',
            style: const TextStyle(fontSize: 12, color: AbraColors.textSecondary),
          ),
        ],
        if (result.rows.isNotEmpty) ...[
          const SizedBox(height: AbraSpacing.md),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: DataTable(
              headingRowHeight: 36,
              dataRowMinHeight: 36,
              dataRowMaxHeight: 64,
              columns: const [
                DataColumn(label: Text('Row')),
                DataColumn(label: Text('Registration')),
                DataColumn(label: Text('Result')),
                DataColumn(label: Text('Reason')),
              ],
              rows: [
                for (final r in result.rows)
                  DataRow(cells: [
                    DataCell(Text('${r.row}')),
                    DataCell(Text(r.label.isEmpty ? '-' : r.label)),
                    DataCell(Text(
                      _statusText(r.status),
                      style: TextStyle(
                        fontWeight: FontWeight.w700,
                        color: r.status == 'ERROR' ? AbraColors.danger : AbraColors.tealDark,
                      ),
                    )),
                    DataCell(SizedBox(width: 320, child: Text(r.errors.isEmpty ? '-' : r.errors.join(' ')))),
                  ]),
              ],
            ),
          ),
        ],
        if (_error != null) ...[
          const SizedBox(height: 8),
          Text(_error!, style: const TextStyle(color: AbraColors.danger, fontSize: 12)),
        ],
      ],
    );
  }
}
