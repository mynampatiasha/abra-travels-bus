// The page subtitles and top-bar tooltips that used to be English only are
// shown in the chosen language.
import 'dart:io';

import 'package:client_portal/routing/portal_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_portal.dart';

Map<String, String> _arb(String path) => parseArb(File(path).readAsStringSync());

final _hindi = <String, String>{
  ..._arb('../../packages/shared_localization/l10n/app_hi.arb'),
  ..._arb('l10n/portal_hi.arb'),
};

final _translations = MemoryTranslationSource(<String, Map<String, String>>{
  'en': <String, String>{
    ..._arb('../../packages/shared_localization/l10n/app_en.arb'),
    ..._arb('l10n/portal_en.arb'),
  },
  'hi': _hindi,
});

FakeBackend _backend() {
  final backend = FakeBackend(_owner);
  final empty = FakeResponse.ok(<String, Object?>{'items': <Object?>[], 'total': 0});
  backend.overrides['GET client/driver-rules'] = (_) => FakeResponse.ok(
    <String, Object?>{'pre': <Object?>[], 'end': <Object?>[], 'reports': <Object?>[]},
  );
  backend.overrides['GET client/driver-reports'] = (_) => empty;
  backend.overrides['GET client/driver-reports/stats'] = (_) => FakeResponse.ok(
    <String, Object?>{'dueOrLate': 0, 'waitingReview': 0, 'sentBack': 0, 'tripsPastFailedCheck': 0},
  );
  backend.overrides['GET client/driver-reports/missing'] = (_) => FakeResponse.ok(<Object?>[]);
  backend.overrides['GET client/trip-checks'] = (_) => empty;
  return backend;
}

const _owner = Persona(
  name: 'Omar Operator',
  userType: 'OPERATOR_STAFF',
  roleKey: 'OPERATOR_ADMIN',
  operatorId: operatorAId,
  permissions: {
    'driver-rules.read',
    'driver-reports.read',
    'trips.read',
    'operators.read',
  },
);

Future<TestPortal> _startInHindi(WidgetTester tester) async {
  final app = TestPortal.signedIn(_backend(), translations: _translations);
  await app.dependencies.localeController.selectLocale(const Locale('hi'));
  await app.pump(tester, size: const Size(1600, 1000));
  return app;
}

void main() {
  const keys = <String>['crewReportsPageSubtitle', 'crewRulesPageSubtitle'];

  test('every new text has a translation in each of the 8 languages', () {
    final english = _arb('l10n/portal_en.arb');
    for (final lang in <String>['hi', 'te', 'kn', 'ta', 'ml', 'mr', 'bn']) {
      final messages = _arb('l10n/portal_$lang.arb');
      for (final key in keys) {
        expect(messages[key], isNotNull, reason: '$lang $key');
        expect(messages[key], isNot(english[key]), reason: '$lang $key');
      }
    }
  });

  testWidgets('Driver reports and Driver rules show their subtitle in Hindi', (
    tester,
  ) async {
    await _startInHindi(tester);
    await open(tester, PortalRoutes.driverReports);
    expect(find.text(_hindi['crewReportsPageSubtitle']!), findsOneWidget);
    expect(find.textContaining('Reports from your drivers'), findsNothing);

    await open(tester, PortalRoutes.driverRules);
    expect(find.text(_hindi['crewRulesPageSubtitle']!), findsOneWidget);
    expect(find.textContaining('The checklists your drivers'), findsNothing);
  });

  testWidgets('the top-bar tooltips are in Hindi', (tester) async {
    await _startInHindi(tester);
    for (final key in <String>[
      'commonAssistant',
      'commonNotifications',
      'commonAccount',
    ]) {
      expect(find.byTooltip(_hindi[key]!), findsOneWidget, reason: key);
    }
    expect(
      find.byTooltip(_hindi['commonSwitchToDarkMode']!).evaluate().length +
          find.byTooltip(_hindi['commonSwitchToLightMode']!).evaluate().length,
      1,
    );
    for (final english in <String>[
      'Abra assistant',
      'Notifications',
      'Account',
      'Switch to dark mode',
      'Switch to light mode',
    ]) {
      expect(find.byTooltip(english), findsNothing, reason: english);
    }
  });
}
