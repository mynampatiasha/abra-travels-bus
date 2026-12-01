import 'dart:convert';
import 'dart:io';

import 'package:customer_app/features/tracking/repositories/tracking_repositories.dart';
import 'package:customer_app/l10n/customer_strings.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_network/shared_network.dart';

class _SignedIn implements AuthTokenSource {
  @override
  Future<String?> accessToken() async => 'test-customer-token';

  @override
  Future<bool> refreshAccessToken() async => false;

  @override
  Future<void> onSessionRejected() async {}
}

/// The "SOS alert sent" screen may only state what the server reported.
void main() {
  ApiSafetyRepository repository(Map<String, Object?> reply) => ApiSafetyRepository(
    ApiClient(
      config: AppConfig(
        environment: AppEnvironment.test,
        appKind: AppKind.customer,
        apiBaseUrl: Uri.parse('http://localhost:4000'),
        clientType: ClientType.mobile,
      ),
      dio: Dio()..httpClientAdapter = FakeHttpAdapter((_) async => FakeResponse.ok(reply)),
      logger: DeveloperLogger(),
    )..attachTokenSource(_SignedIn()),
  );

  test('a reply without a contact count is "unknown", never a made-up number', () async {
    final alert = await repository(<String, Object?>{'id': 'a1'}).triggerSos('b1');
    expect(alert.contactsMessaged, isNull);
    expect(alert.locationSent, isFalse);
  });

  test('no saved contacts stays zero', () async {
    final alert = await repository(<String, Object?>{'id': 'a1', 'emergencyContactCount': 0}).triggerSos('b1');
    expect(alert.contactsMessaged, 0);
  });

  test('the count and the location come from the saved alert', () async {
    final alert = await repository(<String, Object?>{
      'id': 'a1',
      'emergencyContactCount': 3,
      'latitude': 17.4,
      'longitude': 78.4,
    }).triggerSos('b1');
    expect(alert.contactsMessaged, 3);
    expect(alert.locationSent, isTrue);
  });

  test('the phone position goes with the SOS, and nothing is sent when there is none', () async {
    final bodies = <Object?>[];
    final repo = ApiSafetyRepository(
      ApiClient(
        config: AppConfig(
          environment: AppEnvironment.test,
          appKind: AppKind.customer,
          apiBaseUrl: Uri.parse('http://localhost:4000'),
          clientType: ClientType.mobile,
        ),
        dio: Dio()
          ..httpClientAdapter = FakeHttpAdapter((req) async {
            bodies.add(req.body);
            return FakeResponse.ok(<String, Object?>{'id': 'a1'});
          }),
        logger: DeveloperLogger(),
      )..attachTokenSource(_SignedIn()),
    );
    await repo.triggerSos('b1', position: (latitude: 17.4, longitude: 78.4));
    await repo.triggerSos('b1');
    const reason = 'Emergency SOS triggered from customer app';
    expect(bodies, <Object?>[
      <String, Object?>{'bookingId': 'b1', 'reason': reason, 'latitude': 17.4, 'longitude': 78.4},
      <String, Object?>{'bookingId': 'b1', 'reason': reason},
    ]);
  });

  test('the English wording makes no promise the system does not keep', () {
    final english = (jsonDecode(File('l10n/customer_en.arb').readAsStringSync()) as Map<String, dynamic>);
    expect(english[CustomerStrings.sosAlertPolice], 'The police have not been contacted. Call 112');
    final all = <String>[
      for (final entry in english.entries)
        if (entry.key.startsWith('sos')) '${entry.value}',
    ].join(' ');
    for (final claim in <String>['Help is on the way', 'control room informed', 'every 10 seconds', 'call you in']) {
      expect(all, isNot(contains(claim)));
    }
  });
}
