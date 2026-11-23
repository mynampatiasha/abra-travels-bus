import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// The store ids and the permissions of the phone builds (owner decision: com.abratravels.driver,
/// next to the customer app's com.abratravels.customer).
void main() {
  String read(String path) => File(path).readAsStringSync();

  test('Android application id and namespace are com.abratravels.driver', () {
    final gradle = read('android/app/build.gradle.kts');
    expect(gradle, contains('applicationId = "com.abratravels.driver"'));
    expect(gradle, contains('namespace = "com.abratravels.driver"'));
    expect(read('android/app/src/main/kotlin/com/abratravels/driver/MainActivity.kt'), contains('package com.abratravels.driver'));
  });

  test('iOS bundle id is com.abratravels.driver', () {
    final ids = RegExp(r'PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);')
        .allMatches(read('ios/Runner.xcodeproj/project.pbxproj'))
        .map((m) => m.group(1))
        .toSet();
    expect(ids, <String>{'com.abratravels.driver', 'com.abratravels.driver.RunnerTests'});
  });

  test('microphone and speech: Android permission and queries, iOS usage texts', () {
    final manifest = read('android/app/src/main/AndroidManifest.xml');
    expect(manifest, contains('android.permission.RECORD_AUDIO'));
    expect(manifest, contains('android.speech.RecognitionService'));
    expect(manifest, contains('android.intent.action.TTS_SERVICE'));
    expect(manifest, contains('android.permission.INTERNET'));
    final plist = read('ios/Runner/Info.plist');
    expect(plist, contains('NSMicrophoneUsageDescription'));
    expect(plist, contains('NSSpeechRecognitionUsageDescription'));
  });
}
