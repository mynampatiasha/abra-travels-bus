import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_authentication/shared_authentication.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_notifications/shared_notifications.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';
import '../app/providers.dart';
import '../features/assistant/assistant_client.dart';
import '../features/notifications/client_notification_opener.dart';
import '../l10n/portal_strings.dart';
import '../routing/portal_routes.dart';
import 'portal_refresh_provider.dart';
import 'portal_sidebar_badges.dart';

const _navGroups = [
  _NavGroup(
    id: 'overview',
    label: 'OVERVIEW',
    icon: Icons.dashboard_outlined,
    items: [
      _NavItem('Dashboard', PortalRoutes.dashboard, Icons.home_outlined, labelKey: PortalStrings.navDashboard),
    ],
    labelKey: PortalStrings.navGroupOverview,
  ),
  _NavGroup(
    id: 'company',
    label: 'COMPANY',
    icon: Icons.business_outlined,
    items: [
      _NavItem('KYC verification', PortalRoutes.kycVerification, Icons.verified_user_outlined, labelKey: PortalStrings.navKycVerification, badgeKey: 'kycVerification'),
      _NavItem('Company details', PortalRoutes.companyProfile, Icons.business_outlined, labelKey: PortalStrings.navCompanyDetails),
    ],
    labelKey: PortalStrings.navGroupCompany,
  ),
  _NavGroup(
    id: 'fleet',
    label: 'FLEET',
    icon: Icons.directions_bus_outlined,
    items: [
      _NavItem('Buses', PortalRoutes.buses, Icons.directions_bus_outlined, labelKey: PortalStrings.navBuses, badgeKey: 'buses'),
      _NavItem('Seat layouts', PortalRoutes.seatLayouts, Icons.grid_view_outlined, labelKey: PortalStrings.navSeatLayouts),
      _NavItem('Drivers and crew', PortalRoutes.crew, Icons.people_outlined, labelKey: PortalStrings.navCrew, badgeKey: 'crew'),
      _NavItem('Driver reports', PortalRoutes.driverReports, Icons.bar_chart_outlined, labelKey: PortalStrings.navDriverReports, badgeKey: 'driverReports'),
      _NavItem('Driver rules', PortalRoutes.driverRules, Icons.rule_outlined, labelKey: PortalStrings.navDriverRules),
    ],
    labelKey: PortalStrings.navGroupFleet,
  ),
  _NavGroup(
    id: 'network',
    label: 'NETWORK',
    icon: Icons.route_outlined,
    items: [
      _NavItem('Routes and stops', PortalRoutes.routes, Icons.route_outlined, labelKey: PortalStrings.navRoutes),
      _NavItem('Places', PortalRoutes.places, Icons.place_outlined, labelKey: PortalStrings.navPlaces),
    ],
    labelKey: PortalStrings.navGroupNetwork,
  ),
  _NavGroup(
    id: 'salesSetup',
    label: 'SALES SETUP',
    icon: Icons.calendar_today_outlined,
    items: [
      _NavItem('Fares', PortalRoutes.fares, Icons.local_offer_outlined, labelKey: PortalStrings.navFares),
      _NavItem('Schedules', PortalRoutes.schedules, Icons.calendar_today_outlined, labelKey: PortalStrings.navSchedules),
      _NavItem('Trips', PortalRoutes.trips, Icons.directions_outlined, labelKey: PortalStrings.navTrips, badgeKey: 'trips'),
    ],
    labelKey: PortalStrings.navGroupSalesSetup,
  ),
  _NavGroup(
    id: 'sales',
    label: 'SALES',
    icon: Icons.confirmation_number_outlined,
    items: [
      _NavItem('Bookings', PortalRoutes.bookings, Icons.confirmation_number_outlined, labelKey: PortalStrings.navBookings, badgeKey: 'bookings'),
      _NavItem('Offers', PortalRoutes.offers, Icons.discount_outlined, labelKey: PortalStrings.navOffers),
    ],
    labelKey: PortalStrings.navGroupSales,
  ),
  _NavGroup(
    id: 'money',
    label: 'MONEY',
    icon: Icons.account_balance_wallet_outlined,
    items: [
      _NavItem('Earnings', PortalRoutes.earnings, Icons.account_balance_wallet_outlined, labelKey: PortalStrings.navEarnings),
      _NavItem('Commission', PortalRoutes.commission, Icons.percent_outlined, labelKey: PortalStrings.navCommission),
    ],
    labelKey: PortalStrings.navGroupMoney,
  ),
  _NavGroup(
    id: 'operations',
    label: 'OPERATIONS',
    icon: Icons.near_me_outlined,
    items: [
      _NavItem('Live tracking', PortalRoutes.liveTracking, Icons.near_me_outlined, labelKey: PortalStrings.navLiveTracking),
    ],
    labelKey: PortalStrings.navGroupOperations,
  ),
  _NavGroup(
    id: 'system',
    label: 'SYSTEM',
    icon: Icons.settings_outlined,
    items: [
      _NavItem('Notifications', PortalRoutes.notifications, Icons.notifications_outlined, labelKey: PortalStrings.navNotifications),
      _NavItem('Staff and roles', PortalRoutes.staffRoles, Icons.manage_accounts_outlined, labelKey: PortalStrings.navStaffRoles),
    ],
    labelKey: PortalStrings.navGroupSystem,
  ),
];

class _NavGroup {
  const _NavGroup({
    required this.id,
    required this.label,
    required this.icon,
    required this.items,
    this.labelKey,
  });

  final String id;
  final String label;
  final IconData icon;
  final String? labelKey;
  final List<_NavItem> items;

  String localizedLabel(AbraLocalizations l10n) =>
      labelKey != null ? l10n.text(labelKey!) : label;
}

class _NavItem {
  const _NavItem(
    this.label,
    this.route,
    this.icon, {
    this.labelKey,
    this.badgeKey,
  });

  final String label;
  final String? labelKey;
  final String route;
  final IconData icon;
  final String? badgeKey;

  String localizedLabel(AbraLocalizations l10n) =>
      labelKey != null ? l10n.text(labelKey!) : label;
}

/// The full-sidebar shell for the operator portal.
class PortalShell extends ConsumerStatefulWidget {
  const PortalShell({
    required this.currentPath,
    required this.child,
    super.key,
  });

  final String currentPath;
  final Widget child;

  @override
  ConsumerState<PortalShell> createState() => _PortalShellState();
}

class _PortalShellState extends ConsumerState<PortalShell> {
  final _scaffoldKey = GlobalKey<ScaffoldState>();
  bool _sidebarCollapsed = false;

  /// Id of the open sidebar group (one at a time), or null when every group
  /// is closed. The group holding the current page opens by itself.
  String? _openGroupId;

  StreamSubscription<NotificationItem>? _toasts;
  StreamSubscription<String>? _pushSub;
  late final NotificationCenter _notificationCenter;

  @override
  void initState() {
    super.initState();
    _openGroupId = _groupIdOf(_activeSection);
    _notificationCenter = ref.read(notificationCenterProvider);
    // Live notifications for as long as someone is signed in (the shell is
    // only shown then): the socket, with a short refresh as a backup.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      unawaited(
        _notificationCenter.start(ref.read(sessionManagerProvider).accessToken),
      );
      _toasts = _notificationCenter.arrivals.listen((item) {
        _toast(item);
        ref.invalidate(portalSidebarBadgesProvider);
      });
      _pushSub = _notificationCenter.routeOpens.listen((route) {
        if (mounted) ClientNotificationOpener.openRoute(context, route);
      });
      markClientSectionSeen(ref, widget.currentPath);
      _loadState();
    });
  }

  /// The id of the group that holds [section], or null.
  String? _groupIdOf(String section) {
    for (final g in _navGroups) {
      if (g.items.any((i) => i.route == section)) return g.id;
    }
    return null;
  }

  /// Only the "sidebar shrunk to icons" choice is remembered. The groups
  /// always start closed, apart from the one holding the current page.
  void _loadState() {
    try {
      final prefs = ref.read(appDependenciesProvider).preferences;
      final savedCollapsed = prefs.getBool('portal_sidebar_collapsed');
      if (savedCollapsed != null && mounted) {
        setState(() => _sidebarCollapsed = savedCollapsed);
      }
    } catch (_) {}
  }

  /// Opens the group of the current page. A page that is in no group keeps
  /// the current state.
  void _autoExpandActiveGroup() {
    final id = _groupIdOf(_activeSection);
    if (id != null) _openGroupId = id;
  }

  @override
  void didUpdateWidget(PortalShell oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.currentPath != widget.currentPath) {
      markClientSectionSeen(ref, widget.currentPath);
      _autoExpandActiveGroup();
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          ref.read(portalPageRefreshProvider.notifier).setRefresh(null);
        }
      });
    }
  }

  void _toggleSidebarCollapsed() {
    setState(() {
      _sidebarCollapsed = !_sidebarCollapsed;
      try {
        final prefs = ref.read(appDependenciesProvider).preferences;
        unawaited(prefs.setBool('portal_sidebar_collapsed', value: _sidebarCollapsed));
      } catch (_) {}
    });
  }

  /// Opens [groupId] and closes the one that was open; tapping the open
  /// group closes it.
  void _toggleGroup(String groupId) {
    setState(() => _openGroupId = _openGroupId == groupId ? null : groupId);
  }

  @override
  void dispose() {
    _toasts?.cancel();
    _pushSub?.cancel();
    unawaited(_notificationCenter.stop());
    super.dispose();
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
        duration: const Duration(seconds: 8),
        action: SnackBarAction(
          label: 'Open',
          onPressed: () => ClientNotificationOpener.open(context, item),
        ),
      ),
    );
  }

  int get _notifCount => ref.watch(notificationCenterProvider).unreadCount;

  String get _activeSection {
    final p = widget.currentPath;
    if (p.startsWith(PortalRoutes.dashboard)) return PortalRoutes.dashboard;
    if (p.startsWith(PortalRoutes.kycVerification)) return PortalRoutes.kycVerification;
    if (p.startsWith(PortalRoutes.companyProfile)) return PortalRoutes.companyProfile;
    if (p.startsWith(PortalRoutes.buses)) return PortalRoutes.buses;
    if (p.startsWith(PortalRoutes.seatLayouts)) return PortalRoutes.seatLayouts;
    if (p.startsWith(PortalRoutes.crew)) return PortalRoutes.crew;
    if (p.startsWith(PortalRoutes.driverReports)) return PortalRoutes.driverReports;
    if (p.startsWith(PortalRoutes.driverRules)) return PortalRoutes.driverRules;
    if (p.startsWith(PortalRoutes.routes)) return PortalRoutes.routes;
    if (p.startsWith(PortalRoutes.places)) return PortalRoutes.places;
    if (p.startsWith(PortalRoutes.fares)) return PortalRoutes.fares;
    if (p.startsWith(PortalRoutes.schedules)) return PortalRoutes.schedules;
    if (p.startsWith(PortalRoutes.trips)) return PortalRoutes.trips;
    if (p.startsWith(PortalRoutes.bookings)) return PortalRoutes.bookings;
    if (p.startsWith(PortalRoutes.offers)) return PortalRoutes.offers;
    if (p.startsWith(PortalRoutes.earnings)) return PortalRoutes.earnings;
    if (p.startsWith(PortalRoutes.commission)) return PortalRoutes.commission;
    if (p.startsWith(PortalRoutes.liveTracking)) return PortalRoutes.liveTracking;
    if (p.startsWith(PortalRoutes.notifications)) return PortalRoutes.notifications;
    if (p.startsWith(PortalRoutes.staffRoles)) return PortalRoutes.staffRoles;
    return PortalRoutes.dashboard;
  }

  String _pageTitle(AbraLocalizations l10n) {
    final section = _activeSection;
    for (final g in _navGroups) {
      for (final i in g.items) {
        if (i.route == section) return i.localizedLabel(l10n);
      }
    }
    return l10n.text(PortalStrings.navDashboard);
  }

  SidebarCountBadge? _badgeFor(_NavItem item, Map<String, SidebarCountBadge> badges) {
    if (item.badgeKey != null && badges.containsKey(item.badgeKey)) {
      return badges[item.badgeKey];
    }
    if (item.route == PortalRoutes.notifications && _notifCount > 0) {
      return SidebarCountBadge(count: _notifCount, severity: SidebarBadgeSeverity.blue);
    }
    return null;
  }

  SidebarCountBadge? _groupBadge(_NavGroup group, Map<String, SidebarCountBadge> badges) {
    int total = 0;
    bool hasUrgent = false;
    bool hasWarning = false;
    bool hasAny = false;

    for (final item in group.items) {
      final b = _badgeFor(item, badges);
      if (b != null && b.count > 0) {
        total += b.count;
        hasAny = true;
        if (b.severity == SidebarBadgeSeverity.red) {
          hasUrgent = true;
        } else if (b.severity == SidebarBadgeSeverity.orange) {
          hasWarning = true;
        }
      }
    }

    if (!hasAny || total <= 0) return null;
    return SidebarCountBadge(
      count: total,
      severity: hasUrgent
          ? SidebarBadgeSeverity.red
          : hasWarning
              ? SidebarBadgeSeverity.orange
              : SidebarBadgeSeverity.blue,
    );
  }

  List<_NavGroup> _visibleGroups(AccessState access) {
    final list = <_NavGroup>[];
    for (final group in _navGroups) {
      final items = group.items.where((item) {
        final perm = PortalRoutes.requiredPermission[item.route];
        return perm == null || access.can(perm);
      }).toList();
      if (items.isNotEmpty) {
        list.add(_NavGroup(
          id: group.id,
          label: group.label,
          icon: group.icon,
          labelKey: group.labelKey,
          items: items,
        ));
      }
    }
    return list;
  }

  Widget _buildSidebar(BuildContext context, {required bool isDrawer}) {
    final access = ref.watch(accessProvider);
    final badges = ref.watch(portalSidebarBadgesProvider).value ??
        const <String, SidebarCountBadge>{};
    final visibleGroups = _visibleGroups(access);
    final isCollapsed = !isDrawer && _sidebarCollapsed;

    if (isCollapsed) {
      return Container(
        width: 68.0,
        color: AbraColors.navy,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 16),
              child: Container(
                width: 38,
                height: 38,
                decoration: const BoxDecoration(
                  color: AbraColors.blue,
                  borderRadius: BorderRadius.all(Radius.circular(10)),
                ),
                child: const Icon(
                  Icons.directions_bus,
                  color: Colors.white,
                  size: 22,
                ),
              ),
            ),
            IconButton(
              icon: const Icon(Icons.chevron_right, color: Colors.white70),
              tooltip: 'Expand sidebar',
              onPressed: _toggleSidebarCollapsed,
            ),
            const Divider(color: AbraColors.navyDivider, height: 1),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.symmetric(vertical: 8),
                children: [
                  for (final group in visibleGroups) ...[
                    Builder(
                      builder: (ctx) {
                        final isGroupActive = group.items.any((i) => i.route == _activeSection);
                        final groupBadge = _groupBadge(group, badges);

                        return Padding(
                          padding: const EdgeInsets.symmetric(vertical: 4, horizontal: 8),
                          child: PopupMenuButton<_NavItem>(
                            tooltip: group.localizedLabel(AbraLocalizations.of(context)),
                            offset: const Offset(56, 0),
                            color: AbraColors.navy,
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(10),
                              side: const BorderSide(color: Color(0x33FFFFFF)),
                            ),
                            itemBuilder: (context) => <PopupMenuEntry<_NavItem>>[
                              PopupMenuItem<_NavItem>(
                                enabled: false,
                                child: Row(
                                  children: [
                                    Icon(group.icon, size: 16, color: AbraColors.blue),
                                    const SizedBox(width: 8),
                                    Text(
                                      group.localizedLabel(AbraLocalizations.of(context)).toUpperCase(),
                                      style: const TextStyle(
                                        color: Colors.white,
                                        fontWeight: FontWeight.w800,
                                        fontSize: 12,
                                        letterSpacing: 0.5,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              const PopupMenuDivider(height: 1),
                              for (final item in group.items)
                                PopupMenuItem<_NavItem>(
                                  value: item,
                                  child: Row(
                                    children: [
                                      Icon(
                                        item.icon,
                                        size: 18,
                                        color: item.route == _activeSection
                                            ? AbraColors.blue
                                            : const Color(0xFFD3E2EE),
                                      ),
                                      const SizedBox(width: 10),
                                      Expanded(
                                        child: Text(
                                          item.localizedLabel(AbraLocalizations.of(context)),
                                          style: TextStyle(
                                            color: item.route == _activeSection
                                                ? Colors.white
                                                : const Color(0xFFD3E2EE),
                                            fontWeight: item.route == _activeSection
                                                ? FontWeight.w800
                                                : FontWeight.w400,
                                          ),
                                        ),
                                      ),
                                      if (_badgeFor(item, badges) != null) ...[
                                        const SizedBox(width: 6),
                                        SidebarBadgeWidget(badge: _badgeFor(item, badges)!),
                                      ],
                                    ],
                                  ),
                                ),
                            ],
                            onSelected: (item) {
                              context.go(item.route);
                              if (_scaffoldKey.currentState?.isDrawerOpen == true) {
                                Navigator.of(context).pop();
                              }
                            },
                            child: Container(
                              width: 44,
                              height: 44,
                              decoration: BoxDecoration(
                                color: isGroupActive
                                    ? Colors.white.withOpacity(0.12)
                                    : Colors.transparent,
                                borderRadius: BorderRadius.circular(10),
                              ),
                              child: Stack(
                                alignment: Alignment.center,
                                children: [
                                  Icon(
                                    group.icon,
                                    color: isGroupActive ? Colors.white : const Color(0xFF8FA9BF),
                                    size: 22,
                                  ),
                                  if (groupBadge != null)
                                    Positioned(
                                      top: 4,
                                      right: 4,
                                      child: Container(
                                        width: 8,
                                        height: 8,
                                        decoration: BoxDecoration(
                                          color: groupBadge.color,
                                          shape: BoxShape.circle,
                                        ),
                                      ),
                                    ),
                                ],
                              ),
                            ),
                          ),
                        );
                      },
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      );
    }

    return Container(
      width: 262,
      color: AbraColors.navy,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 20, 12, 0),
            child: Row(
              children: [
                const Icon(Icons.directions_bus_filled, color: Colors.white, size: 24),
                const SizedBox(width: 10),
                const Expanded(
                  child: Text(
                    'Abra Travels',
                    style: TextStyle(
                      color: Colors.white,
                      fontWeight: FontWeight.w800,
                      fontSize: 18,
                    ),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                if (!isDrawer)
                  IconButton(
                    icon: const Icon(Icons.chevron_left, color: Colors.white70, size: 20),
                    tooltip: 'Collapse sidebar',
                    onPressed: _toggleSidebarCollapsed,
                  ),
              ],
            ),
          ),
          const Padding(
            padding: EdgeInsets.fromLTRB(16, 4, 16, 12),
            child: Align(
              alignment: Alignment.centerLeft,
              child: Text(
                'Operator Portal',
                style: TextStyle(
                  color: AbraColors.onNavyMuted,
                  fontSize: 12,
                ),
              ),
            ),
          ),
          const Divider(color: AbraColors.navyDivider, height: 1),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              children: [
                for (final group in visibleGroups)
                  // A group with a single page has nothing to collapse:
                  // show that page as a plain item.
                  group.items.length == 1
                      ? Padding(
                          padding: const EdgeInsets.only(bottom: 4),
                          child: _buildNavItem(
                            context,
                            group.items.first,
                            _badgeFor(group.items.first, badges),
                          ),
                        )
                      : _buildCollapsibleGroup(context, group, badges),
              ],
            ),
          ),
          const SizedBox(height: 8),
        ],
      ),
    );
  }

  Widget _buildCollapsibleGroup(
    BuildContext context,
    _NavGroup group,
    Map<String, SidebarCountBadge> badges,
  ) {
    final isExpanded = _openGroupId == group.id;
    final isGroupActive = group.items.any((i) => i.route == _activeSection);
    final groupBadge = _groupBadge(group, badges);
    final duration = MediaQuery.of(context).disableAnimations
        ? Duration.zero
        : const Duration(milliseconds: 220);

    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Header with arrow (▸ / ▾)
          Material(
            color: isGroupActive ? Colors.white.withOpacity(0.08) : Colors.transparent,
            borderRadius: BorderRadius.circular(8),
            child: InkWell(
              key: Key('portal-group-${group.id}'),
              onTap: () => _toggleGroup(group.id),
              borderRadius: BorderRadius.circular(8),
              hoverColor: const Color(0x14FFFFFF),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                child: Row(
                  children: [
                    Icon(
                      group.icon,
                      size: 17,
                      color: isGroupActive ? Colors.white : const Color(0xFF8FA9BF),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        group.localizedLabel(AbraLocalizations.of(context)).toUpperCase(),
                        style: TextStyle(
                          color: isGroupActive ? Colors.white : AbraColors.onNavyMuted,
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 0.6,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    // If closed, show aggregate badge
                    if (!isExpanded && groupBadge != null) ...[
                      SidebarBadgeWidget(badge: groupBadge),
                      const SizedBox(width: 6),
                    ],
                    Icon(
                      isExpanded ? Icons.keyboard_arrow_down : Icons.keyboard_arrow_right,
                      size: 18,
                      color: const Color(0xFF8FA9BF),
                    ),
                  ],
                ),
              ),
            ),
          ),

          // Child items when expanded (slides open and closed)
          AnimatedSize(
            duration: duration,
            curve: Curves.easeInOut,
            alignment: Alignment.topCenter,
            child: isExpanded
                ? SizedBox(
                    width: double.infinity,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const SizedBox(height: 2),
                        for (final item in group.items)
                          _buildNavItem(context, item, _badgeFor(item, badges)),
                      ],
                    ),
                  )
                : const SizedBox(width: double.infinity, height: 0),
          ),
        ],
      ),
    );
  }

  Widget _buildNavItem(BuildContext context, _NavItem item, SidebarCountBadge? badge) {
    final isActive = _activeSection == item.route;
    return Container(
      margin: const EdgeInsets.only(bottom: 2, left: 6),
      decoration: BoxDecoration(
        color: isActive ? AbraColors.blue : Colors.transparent,
        borderRadius: BorderRadius.circular(10),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(10),
        onTap: () {
          context.go(item.route);
          if (_scaffoldKey.currentState?.isDrawerOpen == true) {
            Navigator.of(context).pop();
          }
        },
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          child: Row(
            children: [
              Icon(
                item.icon,
                color: isActive ? Colors.white : const Color(0xFFD3E2EE),
                size: 18,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  item.localizedLabel(AbraLocalizations.of(context)),
                  style: TextStyle(
                    color: isActive ? Colors.white : const Color(0xFFD3E2EE),
                    fontWeight: isActive ? FontWeight.w800 : FontWeight.w400,
                    fontSize: 13.5,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              if (badge != null && badge.count > 0)
                SidebarBadgeWidget(badge: badge),
            ],
          ),
        ),
      ),
    );
  }

  PreferredSizeWidget _buildTopBar(BuildContext context, bool isMobile) {
    final l10n = AbraLocalizations.of(context);
    final isDark = ref.watch(themeModeProvider) == ThemeMode.dark;

    return AbraTopBar(
      title: _pageTitle(l10n),
      automaticallyImplyLeading: isMobile,
      onRefresh: ref.watch(portalPageRefreshProvider),
      actions: [
        if (!isMobile) ...[
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 12),
            child: InkWell(
              borderRadius: BorderRadius.circular(10),
              onTap: () => _openGlobalSearch(context),
              child: Container(
                height: 38,
                width: 260,
                decoration: BoxDecoration(
                  color: Colors.white.withOpacity(0.12),
                  border: Border.all(color: Colors.white24),
                  borderRadius: BorderRadius.circular(10),
                ),
                padding: const EdgeInsets.symmetric(horizontal: 12),
                child: const Row(
                  children: [
                    Icon(Icons.search, color: Colors.white70, size: 16),
                    SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Search PNR, trip, bus...',
                        style: TextStyle(color: Colors.white70, fontSize: 13),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    Text(
                      'Ctrl K',
                      style: TextStyle(
                        color: Colors.white70,
                        fontSize: 11,
                        fontFamily: 'monospace',
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(width: 12),
          Center(
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              decoration: BoxDecoration(
                color: AbraColors.skyContainer,
                borderRadius: BorderRadius.circular(99),
              ),
              child: Text(
                ref.watch(accessProvider).user != null
                    ? portalRoleLabel(ref.watch(accessProvider).permissions.roleKeys)
                    : 'Partner',
                style: const TextStyle(
                  color: AbraColors.deepBlue,
                  fontWeight: FontWeight.w800,
                  fontSize: 12,
                ),
              ),
            ),
          ),
          const SizedBox(width: 6),
        ],
        IconButton(
          icon: const Icon(Icons.auto_awesome, size: 20, color: Colors.white),
          tooltip: l10n.text(AbraStrings.commonAssistant),
          onPressed: () => _openAiAssistant(context),
        ),
        IconButton(
          icon: Icon(isDark ? Icons.light_mode_outlined : Icons.dark_mode_outlined, size: 20, color: Colors.white),
          tooltip: l10n.text(
            isDark
                ? AbraStrings.commonSwitchToLightMode
                : AbraStrings.commonSwitchToDarkMode,
          ),
          onPressed: () => ref.read(themeModeProvider.notifier).toggle(),
        ),
        NotificationBell(
          center: ref.watch(notificationCenterProvider),
          color: Colors.white,
          onOpen: (item) => ClientNotificationOpener.open(context, item),
          title: l10n.text(AbraStrings.commonNotifications),
          unreadLabel: (count) => l10n.text(
            AbraStrings.commonUnreadNotifications,
            <String, Object?>{'count': count},
          ),
        ),
        const SizedBox(width: 4),
        _buildAccountMenu(context),
        const SizedBox(width: 8),
      ],
    );
  }

  Widget _buildAccountMenu(BuildContext context) {
    final access = ref.watch(accessProvider);
    final user = access.user;
    final userName = user?.name ?? 'Partner Staff';
    final userEmail = user?.email ?? '';
    final userRole = portalRoleLabel(access.permissions.roleKeys);

    return PopupMenuButton<String>(
      tooltip: AbraLocalizations.of(context).text(AbraStrings.commonAccount),
      offset: const Offset(0, 48),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AbraRadius.lg),
        side: const BorderSide(color: AbraColors.border),
      ),
      icon: Container(
        width: 32,
        height: 32,
        decoration: const BoxDecoration(
          color: AbraColors.lightBlue,
          shape: BoxShape.circle,
        ),
        child: Center(
          child: Text(
            userName.isNotEmpty ? userName.substring(0, 1).toUpperCase() : 'O',
            style: const TextStyle(
              color: AbraColors.deepBlue,
              fontWeight: FontWeight.w800,
              fontSize: 13,
            ),
          ),
        ),
      ),
      onSelected: (value) async {
        if (value == 'profile') {
          context.go(PortalRoutes.companyProfile);
        } else if (value == 'staff') {
          context.go(PortalRoutes.staffRoles);
        } else if (value == 'kyc') {
          context.go(PortalRoutes.kycVerification);
        } else if (value == 'logout') {
          // While the session is still valid, so this device leaves the push list
          await ref.read(notificationCenterProvider).stop();
          await ref.read(sessionManagerProvider).signOut();
          if (context.mounted) {
            context.go(PortalRoutes.signIn);
          }
        }
      },
      itemBuilder: (ctx) => [
        PopupMenuItem<String>(
          enabled: false,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                userName,
                style: const TextStyle(
                  fontWeight: FontWeight.w700,
                  fontSize: 14,
                  color: AbraColors.textPrimary,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                userEmail,
                style: const TextStyle(
                  fontSize: 12,
                  color: AbraColors.textSecondary,
                ),
              ),
              const SizedBox(height: 6),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                decoration: const BoxDecoration(
                  color: AbraColors.skyContainer,
                  borderRadius: BorderRadius.all(Radius.circular(99)),
                ),
                child: Text(
                  userRole,
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    color: AbraColors.deepBlue,
                  ),
                ),
              ),
              const SizedBox(height: 8),
              const Divider(height: 1),
            ],
          ),
        ),
        const PopupMenuItem<String>(
          value: 'profile',
          child: Row(
            children: [
              Icon(Icons.business_outlined, size: 18, color: AbraColors.textSecondary),
              SizedBox(width: 12),
              Text('Company profile'),
            ],
          ),
        ),
        const PopupMenuItem<String>(
          value: 'staff',
          child: Row(
            children: [
              Icon(Icons.manage_accounts_outlined, size: 18, color: AbraColors.textSecondary),
              SizedBox(width: 12),
              Text('Staff and roles'),
            ],
          ),
        ),
        const PopupMenuItem<String>(
          value: 'kyc',
          child: Row(
            children: [
              Icon(Icons.verified_user_outlined, size: 18, color: AbraColors.textSecondary),
              SizedBox(width: 12),
              Text('KYC verification'),
            ],
          ),
        ),
        const PopupMenuDivider(),
        const PopupMenuItem<String>(
          value: 'logout',
          child: Row(
            children: [
              Icon(Icons.logout, size: 18, color: AbraColors.danger),
              SizedBox(width: 12),
              Text(
                'Log out',
                style: TextStyle(
                  color: AbraColors.danger,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  void _openGlobalSearch(BuildContext context) {
    showDialog<void>(
      context: context,
      builder: (ctx) => _GlobalSearchDialog(),
    );
  }

  void _openAiAssistant(BuildContext context) {
    openClientAssistant(
      context,
      ref.read(appDependenciesProvider).apiClient,
      voice: ref.read(clientAssistantVoiceProvider),
    );
  }

  @override
  Widget build(BuildContext context) {
    // The session ended (expired, or signed out elsewhere): the live channel stops too
    ref.listen<AuthState>(authStateProvider, (_, next) {
      if (next is AuthSignedOut) {
        unawaited(ref.read(notificationCenterProvider).stop());
      }
    });
    final width = MediaQuery.sizeOf(context).width;
    final isMobile = width < 760;
    final isDark = ref.watch(themeModeProvider) == ThemeMode.dark;
    final scaffoldBg = isDark ? const Color(0xFF0B1620) : AbraColors.lightGray;

    final topBar = _buildTopBar(context, isMobile);

    return CallbackShortcuts(
      bindings: {
        const SingleActivator(LogicalKeyboardKey.keyK, control: true): () => _openGlobalSearch(context),
        const SingleActivator(LogicalKeyboardKey.keyK, meta: true): () => _openGlobalSearch(context),
      },
      child: Focus(
        autofocus: true,
        child: isMobile
            ? Scaffold(
                key: _scaffoldKey,
                backgroundColor: scaffoldBg,
                appBar: topBar,
                drawer: Drawer(child: _buildSidebar(context, isDrawer: true)),
                body: widget.child,
              )
            : Scaffold(
                key: _scaffoldKey,
                backgroundColor: scaffoldBg,
                body: Row(
                  children: [
                    SizedBox(
                      width: _sidebarCollapsed ? 68.0 : 262.0,
                      child: _buildSidebar(context, isDrawer: false),
                    ),
                    Expanded(
                      child: Scaffold(
                        backgroundColor: scaffoldBg,
                        appBar: topBar,
                        body: widget.child,
                      ),
                    ),
                  ],
                ),
              ),
      ),
    );
  }
}

/// Global Search Dialog for Ctrl+K
class _GlobalSearchDialog extends StatefulWidget {
  @override
  State<_GlobalSearchDialog> createState() => _GlobalSearchDialogState();
}

class _GlobalSearchDialogState extends State<_GlobalSearchDialog> {
  final _controller = TextEditingController();
  String _query = '';

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Dialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AbraRadius.lg)),
      child: Container(
        width: 580,
        constraints: const BoxConstraints(maxHeight: 520),
        padding: const EdgeInsets.all(AbraSpacing.lg),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                const Icon(Icons.search, color: AbraColors.blue, size: 22),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    controller: _controller,
                    autofocus: true,
                    decoration: const InputDecoration(
                      hintText: 'Search PNR, trip, bus registration, crew member...',
                      border: InputBorder.none,
                    ),
                    onChanged: (val) => setState(() => _query = val),
                  ),
                ),
                if (_query.isNotEmpty)
                  IconButton(
                    icon: const Icon(Icons.clear, size: 18),
                    onPressed: () {
                      _controller.clear();
                      setState(() => _query = '');
                    },
                  ),
                const SizedBox(width: 4),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: AbraColors.lightGray,
                    borderRadius: BorderRadius.circular(4),
                  ),
                  child: const Text('ESC', style: TextStyle(fontSize: 10, color: AbraColors.textSecondary)),
                ),
              ],
            ),
            const Divider(),
            Expanded(
              child: _query.isEmpty
                  ? const Center(
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(Icons.manage_search, size: 48, color: AbraColors.textSecondary),
                          SizedBox(height: 8),
                          Text('Type to search across bookings, trips, buses & crew',
                              style: TextStyle(color: AbraColors.textSecondary, fontSize: 13)),
                        ],
                      ),
                    )
                  : Center(
                      child: Text('No results found for "$_query"',
                          style: const TextStyle(color: AbraColors.textSecondary)),
                    ),
            ),
          ],
        ),
      ),
    );
  }
}

/// What the header calls the signed-in person: the owner, or the role their owner gave them.
String portalRoleLabel(Set<String> roleKeys) {
  if (roleKeys.contains('OPERATOR_ADMIN')) return 'Owner';
  if (roleKeys.contains('ADMIN')) return 'Manager';
  if (roleKeys.contains('ACCOUNTS')) return 'Accounts';
  if (roleKeys.contains('SUPPORT')) return 'Booking staff';
  return 'Staff';
}
