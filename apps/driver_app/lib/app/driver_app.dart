import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';
import '../features/welcome/driver_welcome_stats.dart';
import '../routing/driver_router.dart';
import 'providers.dart';

class DriverApp extends ConsumerWidget {
  const DriverApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final router = ref.watch(driverRouterProvider);
    final themeMode = ref.watch(driverThemeModeProvider);
    final config = ref.watch(driverLocaleConfigProvider);
    final language = ref.watch(driverLanguageProvider);
    final translations = ref.watch(driverTranslationsProvider);
    final overrides = ref.watch(driverTranslationOverridesProvider);
    final welcomeBack = ref.watch(driverWelcomeBackProvider);
    // Keeps the chosen language's words ready for the places with no screen
    // to read them from (the location notice on Android).
    ref.watch(driverTextsProvider(language));

    // The driver has just signed in (the name is set by sign-in): "Welcome
    // back" with today's numbers, then the app.
    ref.listen<String>(currentDriverProvider, (previous, next) {
      if ((previous ?? '').isNotEmpty || next.isEmpty) return;
      // Only after signing in on the sign-in page, not when a reload or a
      // restart restores the sign-in
      final auth = ref.read(driverAuthStateProvider.notifier);
      if (!auth.justSignedIn) return;
      auth.justSignedIn = false;
      final client = ref.read(driverApiClientProvider);
      welcomeBack.show(
        name: next,
        loadStats: (l10n) => driverWelcomeStats(client, l10n),
      );
    });

    return ListenableBuilder(
      listenable: overrides,
      builder: (context, _) => MaterialApp.router(
        routerConfig: router,
        title: 'Abra Driver',
        debugShowCheckedModeBanner: false,
        theme: AbraTheme.light(),
        themeMode: themeMode,
        locale: config.resolve(userSelected: LocaleTags.tryParse(language)),
        supportedLocales: config.supportedLocales,
        localizationsDelegates: <LocalizationsDelegate<Object?>>[
          AbraLocalizationsDelegate(
            config: config,
            source: translations,
            overrides: overrides.current,
          ),
          ...GlobalMaterialLocalizations.delegates,
        ],
        builder: (context, child) => AbraWelcomeBackHost(
          controller: welcomeBack,
          child: child ?? const SizedBox.shrink(),
        ),
      ),
    );
  }
}
