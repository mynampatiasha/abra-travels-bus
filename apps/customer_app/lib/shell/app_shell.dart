import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_authentication/shared_authentication.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_notifications/shared_notifications.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

import '../app/providers.dart';
import '../core/ui/responsive.dart';
import '../features/ai_assistant/floating_ai_button.dart';
import '../features/authentication/gate/require_sign_in.dart';
import '../features/authentication/gate/sign_in_intent.dart';
import '../features/discovery/screens/search_form.dart';
import '../features/my_trips/my_trips_screen.dart';
import '../features/notifications/customer_notification_opener.dart';
import '../features/profile/profile_screen.dart';
import '../features/support/support_screen.dart';
import '../l10n/customer_strings.dart';
import '../routing/app_routes.dart';

/// One section of the signed-in shell.
class AppShellTab {
  const AppShellTab({
    required this.path,
    required this.labelKey,
    required this.icon,
    required this.selectedIcon,
  });

  final String path;
  final String labelKey;
  final IconData icon;
  final IconData selectedIcon;
}

/// Lets a page inside the shell set the title of the shell's app bar.
/// Put `const ShellPageTitle(title: 'Language')` anywhere in the page's build.
/// The title is cleared again when the page closes.
class ShellPageTitle extends StatefulWidget {
  const ShellPageTitle({required this.title, super.key});

  final String title;

  @override
  State<ShellPageTitle> createState() => _ShellPageTitleState();
}

class _ShellPageTitleState extends State<ShellPageTitle> {
  void _publish() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) AppShell.pageTitle.value = widget.title;
    });
  }

  @override
  void initState() {
    super.initState();
    _publish();
  }

  @override
  void didUpdateWidget(ShellPageTitle oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.title != widget.title) _publish();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      AppShell.pageTitle.value = null;
    });
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => const SizedBox.shrink();
}

/// Frame of the app: the four main sections, as a bottom bar below 840 px
/// and a navigation rail from there (extended from 1200 px). Each section
/// keeps its own navigation history and scroll position. Guests see the
/// same frame; My trips and Profile show them a guest card, and "Log in" in
/// the bar opens the sign-in sheet over the current screen.
///
/// The app bar and the navigation stay on every page opened inside a section.
/// Whenever the person is deeper than a section's first screen, the app bar
/// shows a back arrow that is always there: it goes back one page, or to the
/// section's first screen if there is no history (for example after a link).
/// On phones the bottom bar hides on the focused flows in [_focusedFlows].
class AppShell extends ConsumerWidget {
  const AppShell({required this.navigationShell, super.key});

  final StatefulNavigationShell navigationShell;

  /// Title set by the page that is open ([ShellPageTitle]); null shows the
  /// section name.
  static final ValueNotifier<String?> pageTitle = ValueNotifier<String?>(null);

  /// Pages that hide the bottom bar on phones, matched by the start of the
  /// path. Edit this list to the booking and payment routes of the app.
  static const List<String> _focusedFlows = <String>[
    '/booking',
    '/seats',
    '/payment',
  ];

  static const List<AppShellTab> tabs = <AppShellTab>[
    AppShellTab(
      path: AppRoutes.home,
      labelKey: CustomerStrings.navHome,
      icon: Icons.home_outlined,
      selectedIcon: Icons.home,
    ),
    AppShellTab(
      path: AppRoutes.myTrips,
      labelKey: CustomerStrings.navMyTrips,
      icon: Icons.confirmation_number_outlined,
      selectedIcon: Icons.confirmation_number,
    ),
    AppShellTab(
      path: AppRoutes.support,
      labelKey: CustomerStrings.navSupport,
      icon: Icons.support_agent_outlined,
      selectedIcon: Icons.support_agent,
    ),
    AppShellTab(
      path: AppRoutes.profile,
      labelKey: CustomerStrings.navProfile,
      icon: Icons.person_outline,
      selectedIcon: Icons.person,
    ),
  ];

  void _select(int index) => navigationShell.goBranch(
    index,
    // Tapping the current section again returns to its first screen.
    initialLocation: index == navigationShell.currentIndex,
  );

  static String _trim(String path) =>
      path.length > 1 && path.endsWith('/')
          ? path.substring(0, path.length - 1)
          : path;

  /// Back one page; with no history, to the section's first screen.
  void _goBack(BuildContext context, int current) {
    if (context.canPop()) {
      context.pop();
    } else {
      context.go(tabs[current].path);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AbraLocalizations.of(context);
    final current = navigationShell.currentIndex;
    final auth = ref.watch(authStateProvider);
    final location = _trim(GoRouterState.of(context).uri.path);
    // Deeper than the section's first screen: the back arrow shows.
    final isDeeperPage = location != _trim(tabs[current].path);
    final hideBottomBar = _focusedFlows.any(location.startsWith);
    // Only on a section's first screen: deeper pages keep their own buttons at
    // the bottom right (a reply's "Send"), which this one would cover.
    final assistantButton = isDeeperPage || hideBottomBar
        ? null
        : const FloatingAiButton();

    final center = auth is AuthSignedIn
        ? ref.watch(appDependenciesProvider).notifications
        : null;
    // The page area: with notifications on, a banner asks the person to allow
    // them, and the lifecycle keeps the live channel and push registered.
    final content = center == null
        ? navigationShell
        : _NotificationLifecycle(
            center: center,
            accessToken: ref.read(sessionManagerProvider).accessToken,
            child: Column(
              children: <Widget>[
                Builder(
                  builder: (context) {
                    final l10n = AbraLocalizations.of(context);
                    return PushPermissionBanner(
                      center: center,
                      blockedMessage: l10n.text(CustomerStrings.pushBlockedMessage),
                      askMessage: l10n.text(CustomerStrings.pushAskMessage),
                      turnOnLabel: l10n.text(CustomerStrings.pushTurnOn),
                    );
                  },
                ),
                Expanded(child: navigationShell),
              ],
            ),
          );
    final sharedActions = <Widget>[
      if (center != null)
        NotificationBell(
          center: center,
          color: AbraColors.white,
          onOpen: (item) => CustomerNotificationOpener.open(context, item),
          title: l10n.text(AbraStrings.commonNotifications),
          unreadLabel: (count) => l10n.text(
            AbraStrings.commonUnreadNotifications,
            <String, Object?>{'count': count},
          ),
        ),
      if (auth is AuthSignedOut)
        TextButton.icon(
          style: TextButton.styleFrom(
            foregroundColor: AbraColors.white,
            visualDensity: VisualDensity.compact,
            padding: const EdgeInsets.symmetric(horizontal: AbraSpacing.xs),
          ),
          icon: const Icon(Icons.login),
          onPressed: () => requireSignIn(
            context,
            SignInIntent(returnLocation: currentLocation(context)),
          ),
          label: Text(l10n.text(CustomerStrings.gateActionShort)),
        ),
      IconButton(
        icon: const Icon(Icons.language),
        tooltip: l10n.text(CustomerStrings.languageChangeAction),
        onPressed: () => context.push(AppRoutes.language),
      ),
    ];

    // The bar keeps its look. On a section's first screen it is as before;
    // deeper, it is the same bar with a back arrow and the page's title.
    PreferredSizeWidget buildAppBar(String? pageTitleText) {
      if (isDeeperPage) {
        return AbraTopBar(
          title: pageTitleText ?? l10n.text(tabs[current].labelKey),
          automaticallyImplyLeading: false,
          leading: IconButton(
            icon: const Icon(Icons.arrow_back),
            color: AbraColors.white,
            tooltip: MaterialLocalizations.of(context).backButtonTooltip,
            onPressed: () => _goBack(context, current),
          ),
          actions: sharedActions,
        );
      }
      if (current == 0) {
        return AbraHomeTopBar(
          appName: l10n.text(CustomerStrings.appName),
          logo: const DecoratedBox(
            decoration: BoxDecoration(
              color: AbraColors.white,
              borderRadius: AbraRadius.medium,
              boxShadow: AbraShadows.soft,
            ),
            child: SizedBox.square(
              dimension: 30,
              child: Padding(
                padding: EdgeInsets.all(AbraSpacing.xs),
                child: Image(
                  image: AssetImage(AbraLogo.assetName, package: 'shared_ui'),
                  fit: BoxFit.contain,
                  filterQuality: FilterQuality.medium,
                ),
              ),
            ),
          ),
          actions: <Widget>[
            ...sharedActions,
            AbraRefreshButton(onRefresh: () => refreshHome(context, ref)),
          ],
        );
      }
      return AbraTopBar(
        title: l10n.text(tabs[current].labelKey),
        automaticallyImplyLeading: false,
        actions: sharedActions,
        // The section's refresh: the same one as pulling its list down.
        onRefresh: switch (current) {
          1 when auth is AuthSignedIn => () => refreshMyTrips(context, ref),
          2 => () => refreshSupport(context, ref),
          3 when auth is AuthSignedIn => () => refreshProfile(context, ref),
          _ => null,
        },
      );
    }

    return ValueListenableBuilder<String?>(
      valueListenable: pageTitle,
      builder: (context, pageTitleText, _) {
        final appBar = buildAppBar(pageTitleText);

        if (CustomerLayout.usesNavigationRail(context)) {
          final extended = CustomerLayout.usesExtendedRail(context);
          return Scaffold(
            appBar: appBar,
            floatingActionButton: assistantButton,
            body: SafeArea(
              top: false,
              child: Row(
                children: <Widget>[
                  Semantics(
                    container: true,
                    label: l10n.text(CustomerStrings.navMainLabel),
                    child: NavigationRail(
                      selectedIndex: current,
                      onDestinationSelected: _select,
                      extended: extended,
                      minExtendedWidth: AbraSizes.sideNavigation,
                      leading: Padding(
                        padding: const EdgeInsets.symmetric(
                          vertical: AbraSpacing.md,
                          horizontal: AbraSpacing.sm,
                        ),
                        child: extended
                            ? Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Container(
                                    padding: const EdgeInsets.all(8),
                                    decoration: BoxDecoration(
                                      gradient: AbraGradients.brandDeep,
                                      borderRadius: BorderRadius.circular(10),
                                    ),
                                    child: const Icon(
                                      Icons.directions_bus,
                                      color: AbraColors.white,
                                      size: 20,
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Text(
                                    l10n.text(CustomerStrings.appName),
                                    style: const TextStyle(
                                      fontWeight: FontWeight.bold,
                                      fontSize: 16,
                                      color: AbraColors.navy,
                                    ),
                                  ),
                                ],
                              )
                            : Container(
                                padding: const EdgeInsets.all(8),
                                decoration: BoxDecoration(
                                  gradient: AbraGradients.brandDeep,
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: const Icon(
                                  Icons.directions_bus,
                                  color: AbraColors.white,
                                  size: 20,
                                ),
                              ),
                      ),
                      labelType: extended
                          ? NavigationRailLabelType.none
                          : NavigationRailLabelType.all,
                      backgroundColor: AbraColors.white,
                      indicatorColor: AbraColors.skyContainer,
                      selectedIconTheme: const IconThemeData(
                        color: AbraColors.deepBlue,
                      ),
                      selectedLabelTextStyle: Theme.of(context)
                          .textTheme
                          .labelLarge
                          ?.copyWith(
                            color: AbraColors.deepBlue,
                            fontWeight: FontWeight.w700,
                          ),
                      destinations: <NavigationRailDestination>[
                        for (final tab in tabs)
                          NavigationRailDestination(
                            icon: Icon(tab.icon),
                            selectedIcon: Icon(tab.selectedIcon),
                            label: Text(l10n.text(tab.labelKey)),
                          ),
                      ],
                    ),
                  ),
                  const VerticalDivider(width: 1),
                  Expanded(child: content),
                ],
              ),
            ),
          );
        }

        return Scaffold(
          appBar: appBar,
          body: content,
          floatingActionButton: assistantButton,
          // Phones: the bar hides on booking and payment steps only.
          bottomNavigationBar: hideBottomBar
              ? null
              : Semantics(
                  container: true,
                  label: l10n.text(CustomerStrings.navMainLabel),
                  child: NavigationBar(
                    selectedIndex: current,
                    onDestinationSelected: _select,
                    backgroundColor: AbraColors.white,
                    indicatorColor: AbraColors.skyContainer,
                    destinations: <NavigationDestination>[
                      for (final tab in tabs)
                        NavigationDestination(
                          icon: Icon(tab.icon),
                          selectedIcon: Icon(
                            tab.selectedIcon,
                            color: AbraColors.deepBlue,
                          ),
                          label: l10n.text(tab.labelKey),
                        ),
                    ],
                  ),
                ),
        );
      },
    );
  }
}

/// Opens the screen a notification is about. Only places this app has are
/// opened; anything else is ignored.
void _openRoute(BuildContext context, String? route) {
  if (route != null) {
    CustomerNotificationOpener.openRoute(context, route);
  }
}

/// Starts the notifications once the person is in (live channel and push),
/// shows a toast when one arrives while the app is open, and opens the screen
/// of a push the person tapped. Stopping at sign-out is done where the person
/// signs out, while the session is still valid.
class _NotificationLifecycle extends StatefulWidget {
  const _NotificationLifecycle({
    required this.center,
    required this.accessToken,
    required this.child,
  });

  final NotificationCenter center;
  final Future<String?> Function() accessToken;
  final Widget child;

  @override
  State<_NotificationLifecycle> createState() => _NotificationLifecycleState();
}

class _NotificationLifecycleState extends State<_NotificationLifecycle> {
  StreamSubscription<NotificationItem>? _toasts;
  StreamSubscription<String>? _taps;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      unawaited(widget.center.start(widget.accessToken));
      _toasts = widget.center.arrivals.listen(_toast);
      _taps = widget.center.routeOpens.listen((route) {
        if (mounted) _openRoute(context, route);
      });
    });
  }

  void _toast(NotificationItem item) {
    if (!mounted) return;
    ScaffoldMessenger.maybeOf(context)?.showSnackBar(
      SnackBar(
        content: Text(
          '${item.title}: ${item.body}',
          maxLines: 3,
          overflow: TextOverflow.ellipsis,
        ),
        duration: const Duration(seconds: 6),
        action: SnackBarAction(
          label: 'Open',
          onPressed: () => CustomerNotificationOpener.open(context, item),
        ),
      ),
    );
  }

  @override
  void dispose() {
    unawaited(_toasts?.cancel());
    unawaited(_taps?.cancel());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
