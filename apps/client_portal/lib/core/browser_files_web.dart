import 'dart:js_interop';
import 'dart:typed_data';

import 'package:web/web.dart' as web;

/// Saves [text] as a file the person downloads.
void downloadTextFile(String filename, String text) {
  final blob = web.Blob(
    <JSAny>[text.toJS].toJS,
    web.BlobPropertyBag(type: 'text/csv;charset=utf-8'),
  );
  final url = web.URL.createObjectURL(blob);
  (web.document.createElement('a') as web.HTMLAnchorElement)
    ..href = url
    ..download = filename
    ..click();
  web.URL.revokeObjectURL(url);
}

/// Saves [bytes] as a file the person downloads (a document, or the sample CSV).
void downloadBytesFile(String filename, Uint8List bytes, String mimeType) {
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

/// Opens a web address (for example a WhatsApp chat) in a new browser tab.
void openWebAddress(String address) {
  web.window.open(address, '_blank');
}

/// Shows a file (a document) in a new browser tab.
void openFileInBrowser(Uint8List bytes, String mimeType) {
  final blob = web.Blob(
    <JSAny>[bytes.toJS].toJS,
    web.BlobPropertyBag(type: mimeType),
  );
  web.window.open(web.URL.createObjectURL(blob), '_blank');
}

/// Opens a link such as tel:+91... (Call passenger) in the browser, which hands it to the phone app.
void openLink(String url) {
  (web.document.createElement('a') as web.HTMLAnchorElement)
    ..href = url
    ..click();
}
