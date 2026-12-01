import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_authentication/shared_authentication.dart';
import '../app/providers.dart';
import '../features/auth_access/driver_starting_screen.dart';
import '../features/auth_access/auth_access_driver_screen.dart';
import '../features/driver_core/driver_core_driver_screen.dart';
import '../features/driver_reports/driver_reports_driver_screen.dart';
import '../features/driver_rules/driver_rules_driver_screen.dart';
import '../features/notifications/notifications_driver_screen.dart';
import '../features/tracking/location_sharing_host.dart';
import '../features/welcome/driver_welcome_screen.dart';
import '../shell/driver_shell.dart';
import 'driver_routes.dart';

final driverRouterProvider = Provider<GoRouter>((ref) {
  // The router is built once; it only re-checks its redirect when the
  // sign-in changes (never rebuilt, so screens keep their state).
  final authChanges = ValueNotifier<int>(0);
  // The welcome page is for a driver who opens the app signed out; after a
  // session in this visit (signing out, a rejected session), sign-in opens
  // directly.
  var hadSession = false;
  ref.listen<AuthState>(
    driverAuthStateProvider,
    (_, next) {
      if (next is AuthSignedIn) {
        hadSession = true;
      }
      authChanges.value++;
    },
  );
  ref.onDispose(authChanges.dispose);
  final router = GoRouter(
    initialLocation: DriverRoutes.home,
    refreshListenable: authChanges,
    // Nobody reaches a screen of the driver app without signing in first
    redirect: (context, state) {
      final auth = ref.read(driverAuthStateProvider);
      final location = state.matchedLocation;
      final atSignIn = location == DriverRoutes.signIn;
      final atWelcome = location == DriverRoutes.welcome;
      final atStart = location == DriverRoutes.starting;
      if (auth is AuthSignedIn) {
        hadSession = true;
      }

      // Where to go once signed in: the page that was asked for
      String target() {
        final from = state.uri.queryParameters['from'];
        return from != null && from.startsWith('/') && from != DriverRoutes.welcome
            ? from
            : DriverRoutes.home;
      }

      // Remembers the page that was asked for across the start, welcome and sign-in pages
      String withFrom(String path) {
        final from = atSignIn || atStart || atWelcome
            ? state.uri.queryParameters['from']
            : state.uri.toString();
        return Uri(
          path: path,
          queryParameters: from == null ||
                  from == DriverRoutes.home ||
                  from == DriverRoutes.welcome
              ? null
              : <String, String>{'from': from},
        ).toString();
      }

      return switch (auth) {
        AuthUnknown() => atStart ? null : withFrom(DriverRoutes.starting),
        AuthSignedOut() => hadSession
            ? (atSignIn ? null : withFrom(DriverRoutes.signIn))
            : (atWelcome || atSignIn ? null : withFrom(DriverRoutes.welcome)),
        AuthSignedIn() => atStart ||
                atWelcome ||
                (atSignIn &&
                    !ref.read(driverAuthStateProvider.notifier).holdOnSignIn)
            ? target()
            : null,
      };
    },
    routes: <RouteBase>[
      GoRoute(
        path: DriverRoutes.starting,
        builder: (context, state) => const DriverStartingScreen(),
      ),
      GoRoute(
        path: DriverRoutes.welcome,
        builder: (context, state) => const DriverWelcomeScreen(),
      ),
      GoRoute(
        path: DriverRoutes.signIn,
        builder: (context, state) => const AuthAccessDriverScreen(),
      ),
      ShellRoute(
        builder: (context, state, child) => LocationSharingHost(
          child: DriverShell(
            currentPath: state.uri.path,
            child: child,
          ),
        ),
        routes: <RouteBase>[
          GoRoute(
            path: DriverRoutes.home,
            builder: (context, state) => const DriverHomeScreen(),
          ),
          GoRoute(
            path: DriverRoutes.trip,
            builder: (context, state) => const DriverTripScreen(),
          ),
          GoRoute(
            path: DriverRoutes.reports,
            builder: (context, state) => const DriverReportsScreen(),
          ),
          GoRoute(
            path: DriverRoutes.alerts,
            builder: (context, state) => const NotificationsDriverScreen(),
          ),
          GoRoute(
            path: DriverRoutes.profile,
            builder: (context, state) => const DriverProfileScreen(),
          ),
        ],
      ),
      GoRoute(
        path: DriverRoutes.preTrip,
        builder: (context, state) => DriverPreTripChecklistScreen(
          tripId: state.pathParameters['tripId'] ?? '',
        ),
      ),
      GoRoute(
        path: DriverRoutes.endTrip,
        builder: (context, state) => DriverEndTripChecklistScreen(
          tripId: state.pathParameters['tripId'] ?? '',
        ),
      ),
    ],
  );
  ref.onDispose(router.dispose);
  return router;
});
