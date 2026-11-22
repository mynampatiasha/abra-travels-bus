import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_localization/shared_localization.dart';

/// What the bundled ARB files of a small app hold.
final MemoryTranslationSource bundled = MemoryTranslationSource({
  'en': {'greeting': 'Hello', 'farewell': 'Goodbye', 'onlyEnglish': 'English only'},
  'te': {'greeting': 'నమస్కారం', 'farewell': 'వీడ్కోలు'},
});

/// A stand-in for `GET /translations`: answers per namespace and language,
/// records every query, and can be switched off.
class FakeServer {
  final Map<String, ({int version, List<Map<String, Object?>> changes})>
  answers = {};
  final List<Map<String, Object?>> queries = [];
  bool online = true;

  void answer(
    String namespace,
    String language,
    int version,
    Map<String, String?> changes,
  ) => answers['$namespace/$language'] = (
    version: version,
    changes: [
      for (final entry in changes.entries)
        {'key': entry.key, 'text': entry.value},
    ],
  );

  Future<Object?> call(Map<String, Object?> query) async {
    queries.add(query);
    if (!online) throw Exception('offline');
    final found = answers['${query['namespace']}/${query['language']}'];
    final since = query['since']! as int;
    if (found == null || found.version <= since) {
      return {'version': found?.version ?? since, 'changes': <Object?>[]};
    }
    return {'version': found.version, 'changes': found.changes};
  }
}

class OverridesApp extends StatelessWidget {
  const OverridesApp({required this.locale, required this.overrides, super.key});

  final Locale locale;
  final ServerTranslationOverrides overrides;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: overrides,
    builder: (context, _) => MaterialApp(
      locale: locale,
      supportedLocales: AbraLocaleConfig().supportedLocales,
      localizationsDelegates: [
        AbraLocalizationsDelegate(
          config: AbraLocaleConfig(),
          source: bundled,
          overrides: overrides.current,
        ),
        ...GlobalMaterialLocalizations.delegates,
      ],
      home: Builder(
        builder: (context) {
          final l10n = AbraLocalizations.of(context);
          return Column(
            children: [
              Text(l10n.text('greeting'), key: const Key('greeting')),
              Text(l10n.text('farewell'), key: const Key('farewell')),
              Text(l10n.text('onlyEnglish'), key: const Key('onlyEnglish')),
            ],
          );
        },
      ),
    ),
  );
}

String textOf(WidgetTester tester, String key) =>
    tester.widget<Text>(find.byKey(Key(key))).data!;

void main() {
  late FakeServer server;
  late InMemoryPreferencesStore cache;

  ServerTranslationOverrides overridesFor([List<String>? namespaces]) =>
      ServerTranslationOverrides(
        namespaces: namespaces ?? const ['driver', 'shared'],
        fetch: server.call,
        cache: cache,
      );

  setUp(() {
    server = FakeServer();
    cache = InMemoryPreferencesStore();
  });

  testWidgets('a text changed by an administrator replaces the bundled one; '
      'other keys keep the bundled text and the English fallback', (tester) async {
    server.answer('driver', 'te', 4, {'greeting': 'హలో డ్రైవర్'});
    final overrides = overridesFor();
    await tester.pumpWidget(
      OverridesApp(locale: const Locale('te'), overrides: overrides),
    );
    await tester.pumpAndSettle();
    expect(textOf(tester, 'greeting'), 'నమస్కారం');

    await tester.runAsync(() => overrides.refresh(const Locale('te')));
    await tester.pumpAndSettle();

    expect(textOf(tester, 'greeting'), 'హలో డ్రైవర్');
    expect(textOf(tester, 'farewell'), 'వీడ్కోలు');
    expect(textOf(tester, 'onlyEnglish'), 'English only');
  });

  test('asks for Telugu and English in every namespace, starting from version 0', () async {
    await overridesFor().refresh(const Locale('te'));
    expect(
      server.queries.map((q) => '${q['namespace']}/${q['language']}/${q['since']}'),
      ['driver/te/0', 'shared/te/0', 'driver/en/0', 'shared/en/0'],
    );
  });

  test('keeps the texts and the version on the device and asks only for '
      'what changed since then', () async {
    server.answer('driver', 'te', 7, {'greeting': 'హలో'});
    await overridesFor().refresh(const Locale('te'));
    expect(
      cache.getString(ServerTranslationOverrides.cacheKeyOf('driver', 'te')),
      isNotNull,
    );

    // The next start: the cached text is there before any request.
    server.queries.clear();
    final again = overridesFor();
    expect(again.cachedVersion('driver', 'te'), 7);
    expect(
      (await again.current.load(const Locale('te')))!['greeting'],
      'హలో',
    );
    await again.refresh(const Locale('te'));
    expect(server.queries.first['since'], 7);
  });

  test('without a connection the cached texts stay in use and nothing throws', () async {
    server.answer('driver', 'te', 3, {'greeting': 'హలో'});
    await overridesFor().refresh(const Locale('te'));

    server.online = false;
    final offline = overridesFor();
    expect(await offline.refresh(const Locale('te')), isFalse);
    expect(
      (await offline.current.load(const Locale('te')))!['greeting'],
      'హలో',
    );
  });

  test('a removed override (text null) brings the bundled text back', () async {
    server.answer('driver', 'te', 3, {'greeting': 'హలో'});
    final overrides = overridesFor();
    await overrides.refresh(const Locale('te'));
    server.answer('driver', 'te', 5, {'greeting': null});
    expect(await overrides.refresh(const Locale('te')), isTrue);
    expect(await overrides.current.load(const Locale('te')), isNull);
    expect(overrides.cachedVersion('driver', 'te'), 5);
  });

  test('the app namespace wins over the shared one for the same key', () async {
    server
      ..answer('shared', 'en', 2, {'greeting': 'Shared hello'})
      ..answer('driver', 'en', 3, {'greeting': 'Driver hello'});
    final overrides = overridesFor();
    await overrides.refresh(const Locale('en'));
    expect(
      (await overrides.current.load(const Locale('en')))!['greeting'],
      'Driver hello',
    );
  });

  test('a new snapshot is made only when a text changed', () async {
    final overrides = overridesFor();
    final before = overrides.current;
    var notified = 0;
    overrides.addListener(() => notified++);
    expect(await overrides.refresh(const Locale('te')), isFalse);
    expect(identical(overrides.current, before), isTrue);
    server.answer('driver', 'te', 1, {'greeting': 'హలో'});
    expect(await overrides.refresh(const Locale('te')), isTrue);
    expect(identical(overrides.current, before), isFalse);
    expect(notified, 1);
  });

  test('a damaged answer is ignored', () async {
    final overrides = ServerTranslationOverrides(
      namespaces: const ['driver'],
      fetch: (_) async => {'version': 'x'},
      cache: cache,
    );
    expect(await overrides.refresh(const Locale('te')), isFalse);
    expect(overrides.cachedVersion('driver', 'te'), 0);
  });
}
