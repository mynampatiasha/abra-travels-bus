import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';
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
      ),
    );
  }
}
