import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:share_plus/share_plus.dart';

/// On a phone there is no browser download: the share sheet lets the person
/// save the file or open it in another app. Tests (which run on a computer)
/// only record the call.
bool get _onPhone => Platform.isAndroid || Platform.isIOS;

void _shareFile(Uint8List bytes, String name, String mimeType) {
  if (!_onPhone) return;
  unawaited(
    Share.shareXFiles(
      <XFile>[XFile.fromData(bytes, mimeType: mimeType, name: name)],
      fileNameOverrides: <String>[name],
    ),
  );
}

/// A name for a document opened from bytes, from what kind of file it is.
String _documentName(String mimeType) =>
    'document.${switch (mimeType) {
      'application/pdf' => 'pdf',
      'image/png' => 'png',
      'image/jpeg' => 'jpg',
      'image/webp' => 'webp',
      'text/csv' => 'csv',
      _ => 'bin',
    }}';

/// Saves [text] as a file the person downloads. Only a browser can; tests and
/// other platforms record the last call instead.
String? lastDownloadName;
String? lastDownloadText;
Uint8List? lastDownloadBytes;

void downloadBytesFile(
  String filename,
  Uint8List bytes, {
  required String mimeType,
}) {
  lastDownloadName = filename;
  lastDownloadBytes = bytes;
  _shareFile(bytes, filename, mimeType);
}

void downloadTextFile(
  String filename,
  String text, {
  String mimeType = 'text/csv;charset=utf-8',
}) {
  lastDownloadName = filename;
  lastDownloadText = text;
  _shareFile(utf8.encode(text), filename, mimeType.split(';').first);
}

/// Shows a file (a document): on a phone, through the share sheet.
void openFileInBrowser(Uint8List bytes, String mimeType) {
  if (!_onPhone) {
    throw UnsupportedError('Files open in a browser tab on the web only.');
  }
  _shareFile(bytes, _documentName(mimeType), mimeType);
}

/// Whether the browser has a share sheet for [text]. Outside a browser the
/// platform's own share sheet is used, so always true.
bool browserCanShare(String text) => true;

/// Printing needs a browser; elsewhere this does nothing.
void printPage() {}
