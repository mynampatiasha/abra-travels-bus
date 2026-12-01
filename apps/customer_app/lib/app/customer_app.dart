import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_authentication/shared_authentication.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

import '../features/authentication/gate/session_events.dart';
import '../features/authentication/gate/sign_in_intent.dart';
import '../features/onboarding/welcome_back_stats.dart';
import '../features/profile/profile_repository.dart';
import '../l10n/customer_strings.dart';
import '../routing/app_routes.dart';
import '../routing/customer_router.dart';
import '../routing/router_location.dart';
import 'providers.dart';

/// Root widget: the Abra theme, the selected language and the router. Also
/// where two app-wide sign-in events are handled: a session the server
/// ended (a notice over the current screen) and, after a restart, an action
/// that was waiting for sign-in (taken up again).
class CustomerApp extends ConsumerStatefulWidget {
  const CustomerApp({super.key});

  @override
  ConsumerState<CustomerApp> createState() => _CustomerAppState();
}

class _CustomerAppState extends ConsumerState<CustomerApp>
    with WidgetsBindingObserver {
  GoRouter? _router;

  /// The "welcome back" screen shown right after signing in.
  final AbraWelcomeBackController _welcomeBack = AbraWelcomeBackController();

  /// An action that waited for sign-in when the app was last closed.
  SignInIntent? _toResume;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // Starts the check of the stored session.
    ref.read(startupControllerProvider);
    _toResume = ref.read(pendingSignInIntentProvider.notifier).fresh;
  }

  @override
  void dispose() {
    _welcomeBack.dispose();
    WidgetsBinding.instance.removeObserver(this);
    _router?.routerDelegate.removeListener(_onLocationChanged);
    super.dispose();
  }

  void _attach(GoRouter router) {
    if (identical(router, _router)) return;
    _router?.routerDelegate.removeListener(_onLocationChanged);
    _router = router..routerDelegate.addListener(_onLocationChanged);
  }

  Uri? get _location {
    final router = _router;
    return router == null ? null : topLocationOf(router);
  }

  BuildContext? get _navigatorContext =>
      _router?.routerDelegate.navigatorKey.currentContext;

  /// Takes up [_toResume] once the app has arrived at its screen.
  void _onLocationChanged() {
    final intent = _toResume;
    final location = _location;
    if (intent == null || location == null) return;
    if (location.path == AppRoutes.splash) return;
    _toResume = null;
    if (location.path != Uri.parse(intent.returnLocation).path) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final context = _navigatorContext;
      if (context != null && context.mounted) {
        resumePendingSignIn(context, intent);
      }
    });
  }

  /// The language the customer chose on this device (perhaps before signing
  /// in) goes to the account, so messages use it too. Following the device is
  /// not a choice, so nothing is sent then. A failure changes nothing on screen;
  /// choosing a language again saves it.
  Future<void> _keepLanguageOnAccount() async {
    final choice = ref.read(appDependenciesProvider).localeController.userSelected;
    if (choice == null) return;
    try {
      await ref
          .read(profileRepositoryProvider)
          .update(language: choice.languageCode);
    } on Object {
      // The device already uses the language.
    }
  }

  void _onAuthChanged(AuthState? previous, AuthState next) {
    // Signing in now (not a session restored at start-up): "Welcome
    // back" with the customer's own numbers, then the app.
    if (previous is AuthSignedOut && next is AuthSignedIn) {
      final client = ref.read(appDependenciesProvider).apiClient;
      _welcomeBack.show(
        name: next.user.name,
        loadStats: (l10n) => customerWelcomeStats(client, l10n),
      );
      unawaited(_keepLanguageOnAccount());
    }
    final ended =
        previous is AuthSignedIn &&
        next == const AuthSignedOut(SignedOutReason.sessionExpired);
    final context = _navigatorContext;
    final location = _location;
    if (!ended || context == null || location == null) return;
    showSessionEndedSheet(context, location: location.toString());
  }

  @override
  void didChangeLocales(List<Locale>? locales) {
    if (locales == null) return;
    ref
        .read(appDependenciesProvider)
        .localeController
        .updateDeviceLocales(locales);
  }

  @override
  Widget build(BuildContext context) {
    final dependencies = ref.watch(appDependenciesProvider);
    final localeController = dependencies.localeController;
    final router = ref.watch(customerRouterProvider);
    _attach(router);
    ref.listen(authStateProvider, _onAuthChanged);

    final overrides = dependencies.translationOverrides;
    return ListenableBuilder(
      listenable: Listenable.merge(<Listenable?>[localeController, overrides]),
      builder: (context, _) => MaterialApp.router(
        routerConfig: router,
        debugShowCheckedModeBanner: false,
        theme: AbraTheme.light(),
        locale: localeController.locale,
        supportedLocales: localeController.config.supportedLocales,
        localizationsDelegates: <LocalizationsDelegate<Object?>>[
          AbraLocalizationsDelegate(
            config: localeController.config,
            source: dependencies.translations,
            overrides: overrides?.current,
            onMissingKey: (key, locale) => dependencies.logger.warning(
              'Missing translation',
              context: <String, Object?>{
                'key': key,
                'locale': LocaleTags.of(locale),
              },
            ),
          ),
          ...GlobalMaterialLocalizations.delegates,
        ],
        onGenerateTitle: (context) =>
            AbraLocalizations.of(context).text(CustomerStrings.appName),
        builder: (context, child) => AbraWelcomeBackHost(
          controller: _welcomeBack,
          child: child ?? const SizedBox.shrink(),
        ),
      ),
    );
  }
}
