import 'package:driver_app/app/providers.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_core/shared_core.dart';

void main() {
  test('a release build is production and uses the live server', () {
    final config = driverAppConfig(configuredUrl: '', isReleaseBuild: true, isWeb: false);
    expect(config.isProduction, isTrue);
    expect(config.apiV1Url, Uri.parse('https://api.abra-travels.com/api/v1/'));
    expect(config.clientType, ClientType.mobile);
  });

  test('any other build uses the backend on the developer machine', () {
    final config = driverAppConfig(configuredUrl: '', isReleaseBuild: false, isWeb: true);
    expect(config.environment, AppEnvironment.development);
    expect(config.apiBaseUrl, Uri.parse('http://localhost:4000'));
    expect(config.clientType, ClientType.web);
  });

  test('the Android emulator reaches the machine at 10.0.2.2, other platforms at localhost', () {
    Uri url(TargetPlatform platform, {bool web = false}) =>
        driverAppConfig(configuredUrl: '', isReleaseBuild: false, isWeb: web, platform: platform).apiBaseUrl;
    expect(url(TargetPlatform.android), Uri.parse('http://10.0.2.2:4000'));
    expect(url(TargetPlatform.iOS), Uri.parse('http://localhost:4000'));
    expect(url(TargetPlatform.windows), Uri.parse('http://localhost:4000'));
    // A browser on an Android phone still shares the machine's localhost
    expect(url(TargetPlatform.android, web: true), Uri.parse('http://localhost:4000'));
  });

  test('an address given at build time wins', () {
    final config = driverAppConfig(configuredUrl: 'https://test.example.com', isReleaseBuild: true);
    expect(config.apiBaseUrl, Uri.parse('https://test.example.com'));
  });

  test('a release build refuses plain HTTP', () {
    expect(
      () => driverAppConfig(configuredUrl: 'http://10.0.0.5:4000', isReleaseBuild: true),
      throwsArgumentError,
    );
  });
}
