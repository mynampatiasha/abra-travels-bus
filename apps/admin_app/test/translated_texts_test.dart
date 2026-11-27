// The page subtitles and top-bar tooltips that used to be English only are
// shown in the chosen language.
import 'dart:io';

import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_admin.dart';

Map<String, String> _arb(String path) => parseArb(File(path).readAsStringSync());

final _hindi = <String, String>{
  ..._arb('../../packages/shared_localization/l10n/app_hi.arb'),
  ..._arb('l10n/admin_hi.arb'),
};

final _translations = MemoryTranslationSource(<String, Map<String, String>>{
  'en': <String, String>{
    ..._arb('../../packages/shared_localization/l10n/app_en.arb'),
    ..._arb('l10n/admin_en.arb'),
  },
  'hi': _hindi,
});

FakeBackend _backend() {
  final backend = FakeBackend(Persona.superAdmin);
  final empty = FakeResponse.ok(<String, Object?>{'items': <Object?>[], 'total': 0});
  backend.overrides['GET admin/driver-rules'] = (_) => FakeResponse.ok(
    <String, Object?>{'pre': <Object?>[], 'end': <Object?>[], 'reports': <Object?>[]},
  );
  backend.overrides['GET admin/driver-reports'] = (_) => empty;
  backend.overrides['GET admin/driver-reports/stats'] = (_) => FakeResponse.ok(
    <String, Object?>{'dueOrLate': 0, 'waitingReview': 0, 'sentBack': 0, 'tripsPastFailedCheck': 0},
  );
  backend.overrides['GET admin/driver-reports/missing'] = (_) => FakeResponse.ok(<Object?>[]);
  backend.overrides['GET admin/trip-checks'] = (_) => empty;
  return backend;
}

Future<TestAdmin> _startInHindi(WidgetTester tester) async {
  final app = TestAdmin.signedIn(_backend(), translations: _translations);
  await app.dependencies.localeController.selectLocale(const Locale('hi'));
  await app.pump(tester, size: const Size(1600, 1000));
  return app;
}

void main() {
  const keys = <String>[
    'drvReportsPageSubtitle',
    'drvRulesPageSubtitle',
    'navHintDriverReports',
    'navHintDriverRules',
    'settingsPageSubtitle',
  ];

  test('every new text has a translation in each of the 8 languages', () {
    final english = _arb('l10n/admin_en.arb');
    for (final lang in <String>['hi', 'te', 'kn', 'ta', 'ml', 'mr', 'bn']) {
      final messages = _arb('l10n/admin_$lang.arb');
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
    await open(tester, AdminRoutes.driverReports);
    expect(find.text(_hindi['drvReportsPageSubtitle']!), findsOneWidget);
    expect(find.textContaining('All operators: daily'), findsNothing);
    // The section hint in the top bar too.
    expect(find.text(_hindi['navHintDriverReports']!), findsOneWidget);

    await open(tester, AdminRoutes.driverRules);
    expect(find.text(_hindi['drvRulesPageSubtitle']!), findsOneWidget);
    expect(find.text(_hindi['navHintDriverRules']!), findsOneWidget);
  });

  testWidgets('Settings shows its subtitle in Hindi', (tester) async {
    await _startInHindi(tester);
    await open(tester, AdminRoutes.settings);
    expect(find.text(_hindi['settingsPageSubtitle']!), findsOneWidget);
    expect(
      find.text('Company info, booking rules and payment gateways'),
      findsNothing,
    );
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
