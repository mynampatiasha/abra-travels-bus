import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_core/shared_core.dart';
import 'package:client_portal/bootstrap/portal_environment.dart';

AppConfig config(
  String environment,
  String url, {
  TargetPlatform platform = TargetPlatform.android,
  bool release = false,
  bool web = false,
}) => PortalEnvironment(
  environmentName: environment,
  apiBaseUrl: url,
).toAppConfig(platform: platform, isReleaseBuild: release, isWeb: web);

void main() {
  test('this (debug) build compiles in the development defaults', () {
    const environment = PortalEnvironment.fromDartDefines();
    expect(environment.environmentName, 'development');
    expect(environment.apiBaseUrl, isEmpty);
  });

  test('the live address is accepted by a production release build', () {
    final live = config('production', PortalEnvironment.liveApiBaseUrl, release: true, web: true);
    expect(live.apiV1Url, Uri.parse('https://api.abra-travels.com/api/v1/'));
    expect(live.isProduction, isTrue);
  });

  test('a debug or profile run uses the backend on this machine', () {
    expect(config('development', '', web: true).apiBaseUrl, Uri.parse('http://localhost:4000'));
    expect(config('development', '').apiBaseUrl, Uri.parse('http://10.0.2.2:4000'));
    expect(
      config('development', '', platform: TargetPlatform.iOS).apiBaseUrl,
      Uri.parse('http://localhost:4000'),
    );
  });

  test('an address given at build time wins, and a release build refuses plain HTTP', () {
    expect(config('production', 'https://test.example.com', release: true).apiBaseUrl,
        Uri.parse('https://test.example.com'));
    expect(
      () => config('development', 'http://10.0.0.5:4000', release: true),
      throwsA(isA<ConfigurationException>()),
    );
  });
}
