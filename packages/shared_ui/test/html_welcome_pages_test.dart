import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// The welcome pages of the four apps are HTML files. A widget test cannot run
/// them, so this checks the part the apps depend on: every page sends the
/// "signin" and "skip" messages through the bridge AbraHtmlWelcome listens on
/// (the AbraBridge channel in a phone web view, postMessage in a browser).
/// The look of the pages is checked in a browser, at phone and desktop sizes.
void main() {
  const pages = <String, String>{
    'driver': '../../apps/driver_app/assets/images/driver_welcome.html',
    'customer': '../../apps/customer_app/assets/images/customer_welcome.html',
    'admin': '../../apps/admin_app/assets/images/admin_welcome.html',
    'client': '../../apps/client_portal/assets/images/client_welcome.html',
  };

  for (final MapEntry(key: app, value: path) in pages.entries) {
    group('$app welcome page', () {
      late String html;
      setUpAll(() => html = File(path).readAsStringSync());

      test('sends the abra_welcome message with its app name', () {
        expect(html, contains('type:"abra_welcome"'));
        expect(html, contains('const APP="$app"'));
      });

      test('uses the phone web view channel and the browser iframe message', () {
        expect(html, contains('window.AbraBridge.postMessage(m)'));
        expect(html, contains('window.parent.postMessage(m,"*")'));
      });

      test('has a Sign in and a Skip action', () {
        expect(html, matches(RegExp(r'''["']signin["']''')));
        expect(html, matches(RegExp(r'''["']skip["']''')));
      });
    });
  }
}
