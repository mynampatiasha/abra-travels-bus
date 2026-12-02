import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_authentication/shared_authentication.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_notifications/shared_notifications.dart';
import 'package:shared_storage/shared_storage.dart';
import 'package:shared_ui/shared_ui.dart';

/// The live server (the same for every Abra app). The live updates use it too:
/// Socket.IO connects to this address over wss.
const driverLiveApiBaseUrl = 'https://api.abra-travels.com';

/// A release build (the .aab for the Play Store) is production and talks to
/// [driverLiveApiBaseUrl]; debug and profile runs talk to the backend on the
/// developer machine. `--dart-define=ABRA_API_BASE_URL=...` always wins.
/// Production accepts HTTPS addresses only.
///
/// In a browser the refresh token is an HttpOnly cookie of its own (the web
/// flow, like the other Abra web apps); on Android and iOS it is kept in the
/// platform keystore.
AppConfig driverAppConfig({
  String configuredUrl = const String.fromEnvironment('ABRA_API_BASE_URL'),
  bool isReleaseBuild = kReleaseMode,
  bool isWeb = kIsWeb,
  TargetPlatform? platform,
}) => AppConfig(
  environment: isReleaseBuild
      ? AppEnvironment.production
      : AppEnvironment.development,
  appKind: AppKind.driver,
  apiBaseUrl: Uri.parse(
    configuredUrl.isNotEmpty
        ? configuredUrl
        : isReleaseBuild
        ? driverLiveApiBaseUrl
        : _driverDevelopmentUrl(isWeb, platform ?? defaultTargetPlatform),
  ),
  clientType: isWeb ? ClientType.web : ClientType.mobile,
);

/// The backend on this machine. The Android emulator reaches the machine at
/// 10.0.2.2; a browser, the iOS simulator and a desktop share its localhost.
String _driverDevelopmentUrl(bool isWeb, TargetPlatform platform) =>
    !isWeb && platform == TargetPlatform.android
    ? 'http://10.0.2.2:4000'
    : 'http://localhost:4000';

final driverAppConfigProvider = Provider<AppConfig>((ref) => driverAppConfig());

/// The HTTP engine. Null uses the real one; tests put a fake adapter in.
final driverDioProvider = Provider<Dio?>((ref) => null);

/// Where the session is kept: memory in a browser (the refresh token is the
/// HttpOnly cookie), the platform keystore on a phone.
final driverSecureStoreProvider = Provider<SecureStore>(
  (ref) => kIsWeb ? InMemorySecureStore() : KeystoreSecureStore(),
);

/// One API client for the whole run of the app. The language is read at
/// request time, so changing it never rebuilds the client (or anything that
/// depends on it).
final driverApiClientProvider = Provider<ApiClient>((ref) {
  return ApiClient(
    config: ref.watch(driverAppConfigProvider),
    dio: ref.watch(driverDioProvider),
    logger: DeveloperLogger(),
    languageTag: () => ref.read(driverLanguageProvider),
  );
});

/// The driver's session: sign-in, restoring it on start, renewing it and
/// signing out (the same session manager as every Abra app).
final driverSessionProvider = Provider<AuthSessionManager>((ref) {
  final config = ref.watch(driverAppConfigProvider);
  final client = ref.watch(driverApiClientProvider);
  final session = AuthSessionManager(
    api: AuthApi(
      client,
      clientType: config.clientType,
      deviceName: 'Driver app',
    ),
    client: client,
    tokenStore: AuthTokenStore(ref.watch(driverSecureStoreProvider)),
    clientType: config.clientType,
    logger: DeveloperLogger(),
  );
  ref.onDispose(session.dispose);
  return session;
});

/// Who is signed in. Starts as [AuthUnknown] while the stored session is
/// checked ([DriverAuthController.restore]), then follows the session.
final driverAuthStateProvider =
    NotifierProvider<DriverAuthController, AuthState>(DriverAuthController.new);

class DriverAuthController extends Notifier<AuthState> {
  /// Why the stored session could not be checked (no connection), or null.
  AppFailure? startupFailure;

  /// True while the sign-in screen finishes a sign-in (driver check, own
  /// password): the app opens only after that.
  bool holdOnSignIn = false;

  /// Set by the sign-in screen when the driver has just signed in (not when a
  /// stored sign-in is restored on start): the "welcome back" screen shows then.
  bool justSignedIn = false;
  @override
  AuthState build() {
    final session = ref.watch(driverSessionProvider);
    final subscription = session.states.listen(_follow);
    ref.onDispose(subscription.cancel);
    if (session.state is AuthUnknown) Future<void>.microtask(restore);
    return session.state;
  }

  void _follow(AuthState next) {
    // The driver app is only for driver accounts
    if (next is AuthSignedIn && next.user.userType != UserType.driver) {
      unawaited(ref.read(driverSessionProvider).signOut());
      return;
    }
    state = next;
    _notificationsFor(next);
  }

  /// Live notifications run exactly while a driver is signed in.
  void _notificationsFor(AuthState auth) {
    final center = ref.read(driverNotificationCenterProvider);
    if (auth is AuthSignedIn) {
      unawaited(center.start(ref.read(driverSessionProvider).accessToken));
    } else if (auth is AuthSignedOut) {
      unawaited(center.stop());
    }
  }

  /// Checks the stored session (start-up, or "Try again" without a connection).
  Future<void> restore() async {
    startupFailure = null;
    final Result<AuthState> result;
    try {
      result = await ref.read(driverSessionProvider).restore();
    } on Object {
      // The device store could not be read: start signed out
      if (ref.mounted) state = const AuthSignedOut();
      return;
    }
    if (!ref.mounted) return;
    startupFailure = result.failureOrNull;
    // Rebuild listeners also when the state stayed unknown (offline)
    final current = ref.read(driverSessionProvider).state;
    if (current is AuthSignedIn && current.user.userType != UserType.driver) {
      await ref.read(driverSessionProvider).signOut();
      return;
    }
    state = current;
    ref.notifyListeners();
    _notificationsFor(current);
  }

  Future<void> signOut() => ref.read(driverSessionProvider).signOut();
}

final driverNotificationsRepositoryProvider =
    Provider<NotificationsRepository>((ref) {
  return NotificationsRepository(ref.watch(driverApiClientProvider));
});

/// The live channel to the server (Socket.IO). Tests put a fake in.
final driverLiveNotificationSourceProvider = Provider<LiveNotificationSource>(
  (ref) => SocketLiveNotificationSource(
    ref.watch(driverAppConfigProvider).apiBaseUrl.origin,
  ),
);

/// How often the list is fetched while the live channel is down (null in
/// screen tests, which drive the channel themselves).
final driverNotificationFallbackProvider = Provider<Duration?>(
  (ref) => NotificationCenter.recommendedFallback,
);

/// The driver's notifications, live: the badge and the open list update as
/// soon as the server creates one, with a short automatic refresh while the
/// live channel is down. Runs while the driver is signed in.
final driverNotificationCenterProvider = Provider<NotificationCenter>((ref) {
  final center = NotificationCenter(
    repository: ref.watch(driverNotificationsRepositoryProvider),
    live: ref.watch(driverLiveNotificationSourceProvider),
    fallbackInterval: ref.watch(driverNotificationFallbackProvider),
  );
  ref.onDispose(center.dispose);
  return center;
});

// Active driver name: the signed-in account's name
final currentDriverProvider = NotifierProvider<_CurrentDriverNotifier, String>(
  _CurrentDriverNotifier.new,
);

class _CurrentDriverNotifier extends Notifier<String> {
  @override
  String build() {
    final auth = ref.watch(driverAuthStateProvider);
    return auth is AuthSignedIn ? (auth.user.name ?? auth.user.phone ?? '') : '';
  }

  void set(String name) => state = name;
}

/// The "welcome back" screen shown right after the driver signs in.
final driverWelcomeBackProvider = Provider<AbraWelcomeBackController>((ref) {
  final controller = AbraWelcomeBackController();
  ref.onDispose(controller.dispose);
  return controller;
});

// Active language: a language tag of AbraLocaleConfig.priorityLanguages
// (en, hi, te, kn, ta, ml, mr, bn), kept on the device.
final driverLanguageProvider = NotifierProvider<_LangNotifier, String>(
  _LangNotifier.new,
);

class _LangNotifier extends Notifier<String> {
  static const _key = 'abra.driver.language';

  // The driver's choice is kept on the device, so it survives a restart
  @override
  String build() => ref.read(driverPreferencesProvider).getString(_key) ?? 'en';

  void set(String lang) {
    state = lang;
    unawaited(ref.read(driverPreferencesProvider).setString(_key, lang));
  }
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
