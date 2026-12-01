import 'dart:js_interop';
import 'dart:js_interop_unsafe';
import 'dart:typed_data';

import 'package:web/web.dart' as web;

/// Saves [text] as a file the person downloads.
void downloadTextFile(
  String filename,
  String text, {
  String mimeType = 'text/csv;charset=utf-8',
}) {
  final blob = web.Blob(
    <JSAny>[text.toJS].toJS,
    web.BlobPropertyBag(type: mimeType),
  );
  final url = web.URL.createObjectURL(blob);
  (web.document.createElement('a') as web.HTMLAnchorElement)
    ..href = url
    ..download = filename
    ..click();
  web.URL.revokeObjectURL(url);
}

void downloadBytesFile(
  String filename,
  Uint8List bytes, {
  required String mimeType,
}) {
  final blob = web.Blob(
    <JSAny>[bytes.toJS].toJS,
    web.BlobPropertyBag(type: mimeType),
  );
  final url = web.URL.createObjectURL(blob);
  (web.document.createElement('a') as web.HTMLAnchorElement)
    ..href = url
    ..download = filename
    ..click();
  web.URL.revokeObjectURL(url);
}

/// Shows a file (a document) in a new browser tab.
void openFileInBrowser(Uint8List bytes, String mimeType) {
  final blob = web.Blob(
    <JSAny>[bytes.toJS].toJS,
    web.BlobPropertyBag(type: mimeType),
  );
  web.window.open(web.URL.createObjectURL(blob), '_blank');
}

/// Whether this browser has a share sheet for [text] (Web Share API). Most
/// desktop browsers outside Chrome/Edge/Safari do not.
bool browserCanShare(String text) {
  final navigator = web.window.navigator;
  if (!navigator.has('share')) return false;
  if (!navigator.has('canShare')) return true;
  return navigator.canShare(web.ShareData(text: text));
}

/// Opens the browser's print dialog for the current page (Reports: Print).
void printPage() => web.window.print();
