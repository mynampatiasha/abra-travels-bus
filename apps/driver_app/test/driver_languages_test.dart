import 'dart:io';

import 'package:dio/dio.dart';
import 'package:driver_app/app/driver_app.dart';
import 'package:driver_app/app/providers.dart';
import 'package:driver_app/core/l10n/driver_strings.dart';
import 'package:driver_app/routing/driver_router.dart';
import 'package:driver_app/routing/driver_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:driver_app/features/driver_core/driver_core_driver_screen.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/signed_in_driver.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_network/shared_network.dart';

const launchLanguages = ['en', 'hi', 'te', 'kn', 'ta', 'ml', 'mr', 'bn'];

Map<String, String> driverArb(String tag) =>
    parseArb(File('l10n/driver_$tag.arb').readAsStringSync());

Map<String, String> sharedArb(String tag) => parseArb(
  File('../../packages/shared_localization/l10n/app_$tag.arb').readAsStringSync(),
);

/// The real driver and shared ARB files of all 8 languages, read from disk
/// (the same content the app bundles).
MergedTranslationSource filesOnDisk() => MergedTranslationSource([
  MemoryTranslationSource({for (final tag in launchLanguages) tag: driverArb(tag)}),
  MemoryTranslationSource({for (final tag in launchLanguages) tag: sharedArb(tag)}),
]);

class _SignedIn implements AuthTokenSource {
  @override
  Future<String?> accessToken() async => 'test-driver-token';
  @override
  Future<bool> refreshAccessToken() async => false;
  @override
  Future<void> onSessionRejected() async {}
}

/// The real DriverApp, signed in, on the profile tab, with a fake backend.
Future<ProviderContainer> openProfile(
  WidgetTester tester, {
  TranslationSource? translations,
  String language = 'en',
}) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = const Size(800, 1600);
  addTearDown(tester.view.reset);
  final adapter = FakeHttpAdapter((request) async {
    if (request.path.endsWith('driver/profile')) {
      return FakeResponse.ok(<String, Object?>{'phone': '+91 90000 00000'});
    }
    return FakeResponse.error(404, 'RESOURCE_NOT_FOUND');
  });
  final client = ApiClient(
    config: AppConfig(
      environment: AppEnvironment.test,
      appKind: AppKind.driver,
      apiBaseUrl: Uri.parse('http://localhost:4000'),
      clientType: ClientType.mobile,
    ),
    dio: Dio()..httpClientAdapter = adapter,
  )..attachTokenSource(_SignedIn());
  final container = ProviderContainer(
    // A failed request is not retried here, so no timer outlives the test
    retry: (_, _) => null,
    overrides: [
      driverApiClientProvider.overrideWithValue(client),
      signedInDriverOverride,
      driverTranslationsProvider.overrideWithValue(translations ?? filesOnDisk()),
    ],
  );
  addTearDown(container.dispose);
  container.read(driverLanguageProvider.notifier).set(language);
  await tester.pumpWidget(
    UncontrolledProviderScope(container: container, child: const DriverApp()),
  );
  await tester.pumpAndSettle();
  container.read(driverRouterProvider).go(DriverRoutes.profile);
  await tester.pumpAndSettle();
  return container;
}

void main() {
  group('driver texts live in the shared ARB files', () {
    test('every key of DriverStrings is in driver_en.arb and nothing else', () {
      final english = driverArb('en').keys.toSet();
      expect(english, DriverStrings.all);
      expect(english.length, 275);
      expect(english.intersection(AbraStrings.all), isEmpty);
    });

    test('there is a file for each of the 8 languages', () {
      for (final tag in launchLanguages) {
        expect(File('l10n/driver_$tag.arb').existsSync(), isTrue, reason: tag);
      }
    });

    // The launch languages ship AI draft translations (documentation/multilingual.md).
    test('Telugu and Hindi keep the text the app had; all 7 are AI drafts of every text', () {
      expect(driverArb('te')[DriverStrings.profile], 'డ్రైవర్ ప్రొఫైల్');
      expect(driverArb('te')[DriverStrings.signOut], 'సైన్ అవుట్');
      expect(driverArb('hi')[DriverStrings.profile], 'ड्राइवर प्रोफ़ाइल');
      expect(driverArb('hi')[DriverStrings.language], 'भाषा');
      for (final tag in launchLanguages.skip(1)) {
        final content = File('l10n/driver_$tag.arb').readAsStringSync();
        expect(driverArb(tag).length, DriverStrings.all.length, reason: tag);
        expect(
          content,
          contains('AI draft translation, pending native-speaker review'),
          reason: tag,
        );
      }
    });

    test('translations use only English keys and keep their placeholders', () {
      final english = driverArb('en');
      Set<String> names(String text) => MessagePlaceholders.of(text);
      for (final tag in launchLanguages.skip(1)) {
        driverArb(tag).forEach((key, value) {
          expect(english.containsKey(key), isTrue, reason: '$tag:$key');
          expect(names(value), names(english[key]!), reason: '$tag:$key');
        });
      }
    });

    test('the old per-app table and its t(key, lang) lookup are gone', () {
      final sources = Directory('lib')
          .listSync(recursive: true)
          .whereType<File>()
          .where((file) => file.path.endsWith('.dart'));
      for (final file in sources) {
        final text = file.readAsStringSync();
        expect(text.contains('driverStrings['), isFalse, reason: file.path);
        expect(RegExp(r"\bt\('\w+', lang\)").hasMatch(text), isFalse, reason: file.path);
      }
    });
  });

  group('the language picker', () {
    testWidgets('shows the 8 languages, each in its own script', (tester) async {
      await openProfile(tester);
      for (final language in AbraLocaleConfig.priorityLanguages) {
        expect(
          find.byKey(ValueKey<String>('driver-language-${language.tag}')),
          findsOneWidget,
          reason: language.tag,
        );
        expect(find.text(language.nativeName), findsOneWidget, reason: language.tag);
      }
      expect(find.byKey(const ValueKey<String>('driver-language-kn')), findsOneWidget);
      expect(find.text('Driver Profile'), findsOneWidget);
    });

    testWidgets('choosing Telugu shows the Telugu text the app always had', (tester) async {
      final container = await openProfile(tester);
      await tester.tap(find.byKey(const ValueKey<String>('driver-language-te')));
      await tester.pumpAndSettle();

      expect(container.read(driverLanguageProvider), 'te');
      expect(find.text('డ్రైవర్ ప్రొఫైల్'), findsOneWidget);
      expect(find.text('భాష'), findsOneWidget);
      expect(find.text('సైన్ అవుట్'), findsOneWidget);
      expect(find.text('Driver Profile'), findsNothing);
    });

    test('the departure date is written in the chosen language', () async {
      TestWidgetsFlutterBinding.ensureInitialized();
      const departure = '2026-12-01T11:36:00.000Z';
      Future<String> written(String language) async {
        final config = AbraLocaleConfig();
        final l10n = await AbraLocalizationsDelegate(
          config: config,
          source: MemoryTranslationSource({
            language: driverArb(language),
            'en': driverArb('en'),
          }),
        ).load(config.resolve(userSelected: LocaleTags.tryParse(language)));
        return departureText(l10n, departure);
      }

      expect(await written('en'), '1 Dec 2026, 5:06 pm');
      for (final language in ['hi', 'te', 'kn', 'ta', 'ml', 'mr', 'bn']) {
        expect(await written(language), isNot(contains('Dec')), reason: language);
      }
    });

    testWidgets('Kannada shows its bundled text', (tester) async {
      final container = await openProfile(tester, language: 'kn');
      expect(container.read(driverLanguageProvider), 'kn');
      expect(find.text(driverArb('kn')[DriverStrings.profile]!), findsOneWidget);
      expect(find.text('Driver Profile'), findsNothing);
    });

    testWidgets('a key missing in Telugu falls back to English', (tester) async {
      final telugu = Map<String, String>.from(driverArb('te'))
        ..remove(DriverStrings.signOut);
      await openProfile(
        tester,
        language: 'te',
        translations: MergedTranslationSource([
          MemoryTranslationSource({'te': telugu, 'en': driverArb('en')}),
          MemoryTranslationSource({'te': sharedArb('te'), 'en': sharedArb('en')}),
        ]),
      );
      expect(find.text('డ్రైవర్ ప్రొఫైల్'), findsOneWidget);
      expect(find.text('Sign Out'), findsOneWidget);
    });

    testWidgets('an administrator-edited text is shown over the bundled one', (tester) async {
      final container = await openProfile(tester, language: 'te');
      final overrides = container.read(driverTranslationOverridesProvider);
      // What GET /translations would have stored on the device earlier
      await container.read(driverPreferencesProvider).setString(
        ServerTranslationOverrides.cacheKeyOf('driver', 'te'),
        '{"version":3,"messages":{"${DriverStrings.profile}":"డ్రైవర్ వివరాలు"}}',
      );
      final fresh = ServerTranslationOverrides(
        namespaces: overrides.namespaces,
        fetch: (_) async => <String, Object?>{'version': 3, 'changes': <Object?>[]},
        cache: container.read(driverPreferencesProvider),
      );
      expect(
        (await fresh.current.load(const Locale('te')))![DriverStrings.profile],
        'డ్రైవర్ వివరాలు',
      );
    });
  });
}
