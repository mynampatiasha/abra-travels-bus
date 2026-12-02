import 'dart:js_interop';
import 'dart:js_interop_unsafe';

/// In a browser the map works only when the Google Maps script has loaded (it needs a key).
bool get googleMapsScriptReady {
  final google = globalContext['google'];
  return google.isA<JSObject>() && (google! as JSObject).has('maps');
}
