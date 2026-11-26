import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';
import '../app/providers.dart';
import '../features/assistant/assistant_client.dart';
import '../l10n/portal_strings.dart';
import '../routing/portal_routes.dart';
import 'portal_refresh_provider.dart';

const _navGroups = [
  _NavGroup('OVERVIEW', [
    _NavItem('Dashboard', PortalRoutes.dashboard, Icons.home_outlined, labelKey: PortalStrings.navDashboard),
  ], labelKey: PortalStrings.navGroupOverview),
  _NavGroup('COMPANY', [
    _NavItem('KYC verification', PortalRoutes.kycVerification, Icons.verified_user_outlined, labelKey: PortalStrings.navKycVerification),
    _NavItem('Company details', PortalRoutes.companyProfile, Icons.business_outlined, labelKey: PortalStrings.navCompanyDetails),
  ], labelKey: PortalStrings.navGroupCompany),
  _NavGroup('FLEET', [
    _NavItem('Buses', PortalRoutes.buses, Icons.directions_bus_outlined, labelKey: PortalStrings.navBuses),
    _NavItem('Seat layouts', PortalRoutes.seatLayouts, Icons.grid_view_outlined, labelKey: PortalStrings.navSeatLayouts),
    _NavItem('Drivers and crew', PortalRoutes.crew, Icons.people_outlined, labelKey: PortalStrings.navCrew),
    _NavItem('Driver reports', PortalRoutes.driverReports, Icons.bar_chart_outlined, labelKey: PortalStrings.navDriverReports),
    _NavItem('Driver rules', PortalRoutes.driverRules, Icons.rule_outlined, labelKey: PortalStrings.navDriverRules),
  ], labelKey: PortalStrings.navGroupFleet),
  _NavGroup('NETWORK', [
    _NavItem('Routes and stops', PortalRoutes.routes, Icons.route_outlined, labelKey: PortalStrings.navRoutes),
    _NavItem('Places', PortalRoutes.places, Icons.place_outlined, labelKey: PortalStrings.navPlaces),
  ], labelKey: PortalStrings.navGroupNetwork),
  _NavGroup('SALES SETUP', [
    _NavItem('Fares', PortalRoutes.fares, Icons.local_offer_outlined, labelKey: PortalStrings.navFares),
    _NavItem('Schedules', PortalRoutes.schedules, Icons.calendar_today_outlined, labelKey: PortalStrings.navSchedules),
    _NavItem('Trips', PortalRoutes.trips, Icons.directions_outlined, labelKey: PortalStrings.navTrips),
  ], labelKey: PortalStrings.navGroupSalesSetup),
  _NavGroup('SALES', [
    _NavItem('Bookings', PortalRoutes.bookings, Icons.confirmation_number_outlined, labelKey: PortalStrings.navBookings),
    _NavItem('Offers', PortalRoutes.offers, Icons.discount_outlined, labelKey: PortalStrings.navOffers),
  ], labelKey: PortalStrings.navGroupSales),
  _NavGroup('MONEY', [
    _NavItem('Earnings', PortalRoutes.earnings, Icons.account_balance_wallet_outlined, labelKey: PortalStrings.navEarnings),
    _NavItem('Commission', PortalRoutes.commission, Icons.percent_outlined, labelKey: PortalStrings.navCommission),
  ], labelKey: PortalStrings.navGroupMoney),
  _NavGroup('OPERATIONS', [
    _NavItem('Live tracking', PortalRoutes.liveTracking, Icons.near_me_outlined, labelKey: PortalStrings.navLiveTracking),
  ], labelKey: PortalStrings.navGroupOperations),
  _NavGroup('SYSTEM', [
    _NavItem('Notifications', PortalRoutes.notifications, Icons.notifications_outlined, labelKey: PortalStrings.navNotifications),
    _NavItem('Staff and roles', PortalRoutes.staffRoles, Icons.manage_accounts_outlined, labelKey: PortalStrings.navStaffRoles),
  ], labelKey: PortalStrings.navGroupSystem),
];

class _NavGroup {
  const _NavGroup(this.label, this.items, {this.labelKey});
  final String label;
  final String? labelKey;
  final List<_NavItem> items;

  String localizedLabel(AbraLocalizations l10n) =>
      labelKey != null ? l10n.text(labelKey!) : label;
}

class _NavItem {
  const _NavItem(this.label, this.route, this.icon, {this.labelKey});
  final String label;
  final String? labelKey;
  final String route;
  final IconData icon;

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
  @override
  void didUpdateWidget(PortalShell oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.currentPath != widget.currentPath) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          ref.read(portalPageRefreshProvider.notifier).setRefresh(null);
        }
      });
    }
  }
  final _scaffoldKey = GlobalKey<ScaffoldState>();

  int get _notifCount => 0;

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

  int _badgeFor(String route) {
    if (route == PortalRoutes.dashboard) return 0;
    if (route == PortalRoutes.driverReports) return 0;
    if (route == PortalRoutes.notifications) return _notifCount;
    return 0;
  }

  Widget _buildSidebar(BuildContext context) {
    return Container(
      width: 262,
      color: AbraColors.navy,
      child: Column(
        children: [
          const Padding(
            padding: EdgeInsets.fromLTRB(16, 20, 16, 0),
            child: Row(
              children: [
                Icon(Icons.directions_bus_filled, color: Colors.white, size: 24),
                SizedBox(width: 10),
                Expanded(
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
                for (final group in _navGroups) ...[
                  Padding(
                    padding: const EdgeInsets.fromLTRB(12, 14, 12, 4),
                    child: Text(
                      group.localizedLabel(AbraLocalizations.of(context)).toUpperCase(),
                      style: const TextStyle(
                        color: AbraColors.onNavyMuted,
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                        letterSpacing: 0.6,
                      ),
                    ),
                  ),
                  for (final item in group.items)
                    _buildNavItem(context, item),
                ],
              ],
            ),
          ),
          const SizedBox(height: 8),
        ],
      ),
    );
  }

  Widget _buildNavItem(BuildContext context, _NavItem item) {
    final isActive = _activeSection == item.route;
    final badge = _badgeFor(item.route);
    return Container(
      margin: const EdgeInsets.only(bottom: 2),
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
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          child: Row(
            children: [
              Icon(
                item.icon,
                color: isActive ? Colors.white : const Color(0xFFD3E2EE),
                size: 19,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  item.localizedLabel(AbraLocalizations.of(context)),
                  style: TextStyle(
                    color: isActive ? Colors.white : const Color(0xFFD3E2EE),
                    fontWeight: isActive ? FontWeight.w800 : FontWeight.w400,
                    fontSize: 14,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              if (badge > 0)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 1),
                  decoration: BoxDecoration(
                    color: AbraColors.danger,
                    borderRadius: BorderRadius.circular(99),
                  ),
                  child: Text(
                    '$badge',
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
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
          tooltip: 'Abra assistant',
          onPressed: () => _openAiAssistant(context),
        ),
        IconButton(
          icon: Icon(isDark ? Icons.light_mode_outlined : Icons.dark_mode_outlined, size: 20, color: Colors.white),
          tooltip: isDark ? 'Switch to light mode' : 'Switch to dark mode',
          onPressed: () => ref.read(themeModeProvider.notifier).toggle(),
        ),
        Stack(
          alignment: Alignment.center,
          children: [
            IconButton(
              icon: const Icon(Icons.notifications_outlined, size: 22, color: Colors.white),
              tooltip: 'Notifications',
              onPressed: () => _showNotificationsPopup(context),
            ),
            if (_notifCount > 0)
              Positioned(
                top: 6,
                right: 6,
                child: Container(
                  padding: const EdgeInsets.all(3),
                  decoration: const BoxDecoration(
                    color: AbraColors.danger,
                    shape: BoxShape.circle,
                  ),
                  constraints: const BoxConstraints(minWidth: 16, minHeight: 16),
                  child: Text(
                    '$_notifCount',
                    style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w800),
                    textAlign: TextAlign.center,
                  ),
                ),
              ),
          ],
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
      tooltip: 'Account',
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

  void _showNotificationsPopup(BuildContext context) {
    showDialog<void>(
      context: context,
      barrierColor: Colors.transparent,
      builder: (ctx) => Stack(
        children: [
          Positioned(
            top: 60,
            right: 20,
            child: Material(
              elevation: 8,
              borderRadius: BorderRadius.circular(AbraRadius.lg),
              child: Container(
                width: 360,
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(AbraRadius.lg),
                  border: Border.all(color: AbraColors.border),
                  boxShadow: AbraShadows.raised,
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Padding(
                      padding: const EdgeInsets.all(AbraSpacing.md),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Text('Notifications', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                          TextButton(
                            onPressed: () {
                              Navigator.pop(ctx);
                              context.go(PortalRoutes.notifications);
                            },
                            child: const Text('See all', style: TextStyle(fontSize: 12)),
                          ),
                        ],
                      ),
                    ),
                    const Divider(height: 1, color: AbraColors.divider),
                    const Padding(
                      padding: EdgeInsets.symmetric(horizontal: 16, vertical: 24),
                      child: Center(
                        child: Text(
                          'No new notifications',
                          style: TextStyle(color: AbraColors.textSecondary, fontSize: 13),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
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
    final width = MediaQuery.sizeOf(context).width;
    final isMobile = width < 760;
    final isDark = ref.watch(themeModeProvider) == ThemeMode.dark;
    final scaffoldBg = isDark ? const Color(0xFF0B1620) : AbraColors.lightGray;

    final sidebar = _buildSidebar(context);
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
                drawer: Drawer(child: sidebar),
                body: widget.child,
              )
            : Scaffold(
                key: _scaffoldKey,
                backgroundColor: scaffoldBg,
                body: Row(
                  children: [
                    sidebar,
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
