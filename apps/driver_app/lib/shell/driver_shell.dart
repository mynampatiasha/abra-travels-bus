import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';
import '../app/providers.dart';
import '../core/l10n/driver_strings.dart';
import '../features/assistant/assistant_driver_screen.dart';
import '../features/driver_core/driver_core_driver_screen.dart';
import '../features/sos/sos_driver_screen.dart';
import '../routing/driver_routes.dart';

class DriverShell extends ConsumerWidget {
  const DriverShell({
    required this.currentPath,
    required this.child,
    super.key,
  });

  final String currentPath;
  final Widget child;

  int _currentIndex(String path) {
    if (path.startsWith(DriverRoutes.trip)) return 1;
    if (path.startsWith(DriverRoutes.reports)) return 2;
    if (path.startsWith(DriverRoutes.alerts)) return 3;
    if (path.startsWith(DriverRoutes.profile)) return 4;
    return 0; // home
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AbraLocalizations.of(context);
    // Live: the badge changes as soon as a notification is created.
    final center = ref.watch(driverNotificationCenterProvider);
    final currentTrip = ref.watch(driverCurrentTripProvider);
    final hasActiveTrip =
        currentTrip != null &&
        ['BOARDING', 'IN_TRANSIT', 'DELAYED'].contains(currentTrip['status']);

    final index = _currentIndex(currentPath);

    return ListenableBuilder(
      listenable: center,
      builder: (context, _) {
        final unreadNotifs = center.unreadCount;
        return Scaffold(
          body: child,
          bottomNavigationBar: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              // The assistant (left) and SOS (right) have a row of their own, so
              // they never cover a button on the page.
              Container(
                key: const Key('driver-action-row'),
                decoration: const BoxDecoration(
                  color: AbraColors.white,
                  border: Border(top: BorderSide(color: Color(0xFFE2E8F0))),
                ),
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 6,
                ),
                child: Row(
                  children: [
                    SizedBox(
                      width: 48,
                      height: 48,
                      child: FloatingActionButton(
                        heroTag: 'driver_ai_fab',
                        backgroundColor: AbraColors.navy,
                        elevation: 0,
                        shape: const CircleBorder(),
                        onPressed: () {
                          AssistantDriverSheet.show(context);
                        },
                        child: const Icon(
                          Icons.smart_toy_outlined,
                          color: Colors.white,
                          size: 26,
                        ),
                      ),
                    ),
                    const Spacer(),
                    // SOS only while a trip is active
                    if (hasActiveTrip)
                      SizedBox(
                        width: 96,
                        height: 48,
                        child: FloatingActionButton(
                          heroTag: 'driver_sos_fab',
                          backgroundColor: const Color(0xFFEF4444),
                          elevation: 0,
                          shape: const StadiumBorder(),
                          onPressed: () {
                            SosDriverSheet.show(
                              context,
                              currentTrip['id'] as String,
                            );
                          },
                          child: const Text(
                            'SOS',
                            style: TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w900,
                              fontSize: 16,
                              letterSpacing: 0.5,
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              NavigationBar(
                selectedIndex: index,
                backgroundColor: AbraColors.white,
                elevation: 8,
                indicatorColor: AbraColors.skyContainer,
                destinations: [
                  NavigationDestination(
                    icon: const Icon(Icons.home_outlined),
                    selectedIcon: const Icon(
                      Icons.home,
                      color: AbraColors.blue,
                    ),
                    label: l10n.text(DriverStrings.tabHome),
                  ),
                  NavigationDestination(
                    icon: const Icon(Icons.directions_bus_outlined),
                    selectedIcon: const Icon(
                      Icons.directions_bus,
                      color: AbraColors.blue,
                    ),
                    label: l10n.text(DriverStrings.tabTrip),
                  ),
                  NavigationDestination(
                    icon: const Icon(Icons.calendar_today_outlined),
                    selectedIcon: const Icon(
                      Icons.calendar_today,
                      color: AbraColors.blue,
                    ),
                    label: l10n.text(DriverStrings.tabReports),
                  ),
                  NavigationDestination(
                    icon: Badge(
                      isLabelVisible: unreadNotifs > 0,
                      label: Text('$unreadNotifs'),
                      child: const Icon(Icons.notifications_outlined),
                    ),
                    selectedIcon: Badge(
                      isLabelVisible: unreadNotifs > 0,
                      label: Text('$unreadNotifs'),
                      child: const Icon(
                        Icons.notifications,
                        color: AbraColors.blue,
                      ),
                    ),
                    label: l10n.text(DriverStrings.tabAlerts),
                  ),
                  NavigationDestination(
                    icon: const Icon(Icons.person_outline),
                    selectedIcon: const Icon(
                      Icons.person,
                      color: AbraColors.blue,
                    ),
                    label: l10n.text(DriverStrings.tabProfile),
                  ),
                ],
                onDestinationSelected: (idx) {
                  switch (idx) {
                    case 0:
                      context.go(DriverRoutes.home);
                      break;
                    case 1:
                      context.go(DriverRoutes.trip);
                      break;
                    case 2:
                      context.go(DriverRoutes.reports);
                      break;
                    case 3:
                      context.go(DriverRoutes.alerts);
                      break;
                    case 4:
                      context.go(DriverRoutes.profile);
                      break;
                  }
                },
              ),
            ],
          ),
        );
      },
    );
  }
}
