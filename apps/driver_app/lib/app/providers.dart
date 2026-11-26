import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_notifications/shared_notifications.dart';
import 'package:shared_ui/shared_ui.dart';

class DriverTokenSource implements AuthTokenSource {
  String? token;

  @override
  Future<String?> accessToken() async => token;

  @override
  Future<bool> refreshAccessToken() async => false;

  @override
  Future<void> onSessionRejected() async {
    token = null;
  }
}

final driverTokenSourceProvider = Provider<DriverTokenSource>((ref) {
  return DriverTokenSource();
});

final driverApiClientProvider = Provider<ApiClient>((ref) {
  const baseUrl = String.fromEnvironment(
    'ABRA_API_BASE_URL',
    defaultValue: 'http://localhost:4003',
  );
  final config = AppConfig(
    environment: AppEnvironment.development,
    appKind: AppKind.driver,
    apiBaseUrl: Uri.parse(baseUrl),
    clientType: ClientType.mobile,
  );
  final client = ApiClient(
    config: config,
    logger: DeveloperLogger(),
    languageTag: () => ref.watch(driverLanguageProvider),
  );
  client.attachTokenSource(ref.watch(driverTokenSourceProvider));
  return client;
});

final driverNotificationsRepositoryProvider =
    Provider<NotificationsRepository>((ref) {
  return NotificationsRepository(ref.watch(driverApiClientProvider));
});

// Active driver name
final currentDriverProvider = NotifierProvider<_CurrentDriverNotifier, String>(
  _CurrentDriverNotifier.new,
);

class _CurrentDriverNotifier extends Notifier<String> {
  @override
  String build() => '';

  void set(String name) => state = name;
}

/// The "welcome back" screen shown right after the driver signs in.
final driverWelcomeBackProvider = Provider<AbraWelcomeBackController>((ref) {
  final controller = AbraWelcomeBackController();
  ref.onDispose(controller.dispose);
  return controller;
});

// Active language: a language tag of AbraLocaleConfig.priorityLanguages
// (en, hi, te, kn, ta, ml, mr, bn). Kept for the running app, as before.
final driverLanguageProvider = NotifierProvider<_LangNotifier, String>(
  _LangNotifier.new,
);

class _LangNotifier extends Notifier<String> {
  @override
  String build() => 'en';
  void set(String lang) => state = lang;
}

/// The languages the driver can choose: the same 8 as every Abra app.
final driverLocaleConfigProvider = Provider<AbraLocaleConfig>(
  (ref) => AbraLocaleConfig(),
);

/// The driver app's own texts (`l10n/driver_<locale>.arb`) over the shared
/// ones (`shared_localization/l10n/app_<locale>.arb`).
const TranslationSource driverBundledTranslations =
    MergedTranslationSource(<TranslationSource>[
      AssetTranslationSource(package: null, filePrefix: 'driver_'),
      AssetTranslationSource(),
    ]);

final driverTranslationsProvider = Provider<TranslationSource>(
  (ref) => driverBundledTranslations,
);

/// Device storage for the cached admin-edited texts. main() puts the real
/// device store in; tests use memory.
final driverPreferencesProvider = Provider<PreferencesStore>(
  (ref) => InMemoryPreferencesStore(),
);

/// Texts changed by administrators (`GET /translations`, namespaces
/// `driver` then `shared`), layered over the bundled ones. main() refreshes
/// them at start and when the language changes.
final driverTranslationOverridesProvider = Provider<ServerTranslationOverrides>(
  (ref) {
    final overrides = ServerTranslationOverrides(
      namespaces: const <String>['driver', 'shared'],
      fetch: (query) async => (await ref
              .read(driverApiClientProvider)
              .get('translations', query: query, authenticated: false))
          .data,
      cache: ref.watch(driverPreferencesProvider),
    );
    ref.onDispose(overrides.dispose);
    return overrides;
  },
);

/// The driver's texts for one language tag, outside the widget tree's
/// localizations (the assistant sheet): bundled files, then admin-edited
/// texts, then English, exactly as the app itself looks them up.
final driverTextsProvider = FutureProvider.family<AbraLocalizations, String>((
  ref,
  language,
) async {
  final config = ref.watch(driverLocaleConfigProvider);
  final overrides = ref.watch(driverTranslationOverridesProvider);
  return AbraLocalizationsDelegate(
    config: config,
    source: ref.watch(driverTranslationsProvider),
    overrides: overrides.current,
  ).load(config.resolve(userSelected: LocaleTags.tryParse(language)));
});

// Theme mode
final driverThemeModeProvider = NotifierProvider<_ThemeModeNotifier, ThemeMode>(
  _ThemeModeNotifier.new,
);

class _ThemeModeNotifier extends Notifier<ThemeMode> {
  @override
  ThemeMode build() => ThemeMode.light;
  void toggle() => state = state == ThemeMode.dark ? ThemeMode.light : ThemeMode.dark;
}
