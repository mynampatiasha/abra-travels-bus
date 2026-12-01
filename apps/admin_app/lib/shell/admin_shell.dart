import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'admin_refresh_provider.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_authentication/shared_authentication.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_notifications/shared_notifications.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

import '../app/providers.dart';
import '../features/assistant/assistant_admin.dart';
import '../features/notifications/admin_notification_opener.dart';
import '../l10n/admin_strings.dart';
import '../routing/admin_route_guard.dart';
import '../routing/admin_routes.dart';

/// One navigation section with route, title, subtitle, icon, and optional badge.
class AdminSection {
  const AdminSection({
    required this.path,
    required this.title,
    required this.hint,
    required this.icon,
    this.titleKey,
    this.hintKey,
    this.badgeKey,
    this.isUrgentBadge = false,
  });

  final String path;
  final String title;
  final String hint;
  final String? titleKey;
  final String? hintKey;
  final IconData icon;
  final String? badgeKey;
  final bool isUrgentBadge;

  String localizedTitle(AbraLocalizations l10n) =>
      titleKey != null ? l10n.text(titleKey!) : title;

  String localizedHint(AbraLocalizations l10n) =>
      hintKey != null ? l10n.text(hintKey!) : hint;
}

/// One group of navigation sections in the side navigation bar.
class AdminNavGroup {
  const AdminNavGroup({
    required this.id,
    required this.title,
    required this.sections,
    this.titleKey,
  });

  final String id;
  final String title;
  final String? titleKey;
  final List<AdminSection> sections;

  String localizedTitle(AbraLocalizations l10n) =>
      titleKey != null ? l10n.text(titleKey!) : title;
}

/// Registry of the 11 demo groups matching prototypes/admin_demo_model.html.
abstract final class AdminNavigationRegistry {
  static const List<AdminNavGroup> groups = <AdminNavGroup>[
    // 1. Overview
    AdminNavGroup(
      id: 'overview',
      title: 'Overview',
      sections: <AdminSection>[
        AdminSection(
          path: AdminRoutes.dashboard,
          title: 'Dashboard',
          hint: 'Everything that needs attention, and how sales are going',
          icon: Icons.dashboard_outlined,
        ),
      ],
    ),

    // 2. Operators
    AdminNavGroup(
      id: 'operators',
      title: 'Operators',
      sections: <AdminSection>[
        AdminSection(
          path: AdminRoutes.invitations,
          title: 'Invitations',
          hint: 'Invite bus operators by email',
          icon: Icons.forward_to_inbox_outlined,
        ),
        AdminSection(
          path: AdminRoutes.reviews,
          title: 'KYC reviews',
          hint: 'Check every document before operators or buses go live',
          icon: Icons.verified_user_outlined,
          badgeKey: 'kyc',
        ),
        AdminSection(
          path: AdminRoutes.operators,
          title: 'Operators',
          hint: 'Every bus operator on the platform',
          icon: Icons.business_center_outlined,
        ),
        AdminSection(
          path: AdminRoutes.driverReports,
          title: 'Driver reports',
          hint: 'Daily, weekly and event reports from every operator\'s drivers',
          hintKey: AdminStrings.navHintDriverReports,
          icon: Icons.assignment_outlined,
        ),
        AdminSection(
          path: AdminRoutes.driverRules,
          title: 'Driver rules',
          hint: 'Abra default checklists and the locked minimum',
          hintKey: AdminStrings.navHintDriverRules,
          icon: Icons.rule_outlined,
        ),
      ],
    ),

    // 3. Commercial
    AdminNavGroup(
      id: 'commercial',
      title: 'Commercial',
      sections: <AdminSection>[
        AdminSection(
          path: AdminRoutes.commission,
          title: 'Commission',
          hint: 'Set what Abra earns on each booking. Operators can see it but not change it.',
          icon: Icons.percent_outlined,
        ),
        AdminSection(
          path: AdminRoutes.payout,
          title: 'Payout and fees',
          hint: 'Payout cycles, platform fees and refund slabs',
          icon: Icons.account_balance_wallet_outlined,
        ),
      ],
    ),

    // 4. Catalogue
    AdminNavGroup(
      id: 'catalogue',
      title: 'Catalogue',
      sections: <AdminSection>[
        AdminSection(
          path: AdminRoutes.places,
          title: 'Cities and places',
          hint: 'Cities, boarding points and operator requested stops',
          icon: Icons.place_outlined,
          badgeKey: 'places',
        ),
        AdminSection(
          path: AdminRoutes.busTypes,
          title: 'Bus types',
          hint: 'Bus categories, seating types and amenities',
          icon: Icons.directions_bus_filled_outlined,
        ),
        AdminSection(
          path: AdminRoutes.documentTypes,
          title: 'Required documents',
          hint: 'Documents required for company and bus KYC',
          icon: Icons.description_outlined,
        ),
        AdminSection(
          path: AdminRoutes.kycConfiguration,
          title: 'KYC questionnaire',
          hint: 'Onboarding questions and rule triggers',
          icon: Icons.quiz_outlined,
        ),
      ],
    ),

    // 5. Operations
    AdminNavGroup(
      id: 'operations',
      title: 'Operations',
      sections: <AdminSection>[
        AdminSection(
          path: AdminRoutes.buses,
          title: 'Buses',
          hint: 'Every bus on the platform and insurance tracking',
          icon: Icons.directions_bus_outlined,
        ),
        AdminSection(
          path: AdminRoutes.trips,
          title: 'Trips',
          hint: 'Trips, schedules and seat management',
          icon: Icons.event_note_outlined,
        ),
        AdminSection(
          path: AdminRoutes.inventory,
          title: 'Seat inventory',
          hint: 'Real-time occupied, held and blocked seats monitor',
          icon: Icons.event_seat_outlined,
        ),
        AdminSection(
          path: AdminRoutes.tracking,
          title: 'Live tracking',
          hint: 'Live GPS locations and route tracking',
          icon: Icons.navigation_outlined,
        ),
      ],
    ),

    // 6. Sales
    AdminNavGroup(
      id: 'sales',
      title: 'Sales',
      sections: <AdminSection>[
        AdminSection(
          path: AdminRoutes.bookings,
          title: 'Bookings',
          hint: 'Search passenger reservations by PNR, name or phone',
          icon: Icons.confirmation_number_outlined,
        ),
        AdminSection(
          path: AdminRoutes.payments,
          title: 'Payments',
          hint: 'Every payment through the gateway and reconciliation',
          icon: Icons.payment_outlined,
          badgeKey: 'payments',
        ),
        AdminSection(
          path: AdminRoutes.refunds,
          title: 'Refunds',
          hint: 'Approve, track and retry passenger refunds',
          icon: Icons.currency_exchange_outlined,
          badgeKey: 'refunds',
        ),
        AdminSection(
          path: AdminRoutes.settlements,
          title: 'Settlements',
          hint: 'Periodic operator payments, gross and net breakdown',
          icon: Icons.account_balance_outlined,
        ),
        AdminSection(
          path: AdminRoutes.partners,
          title: 'Partners',
          hint: 'Agents booking through the partner API: wallet, keys, webhooks',
          icon: Icons.handshake_outlined,
        ),
      ],
    ),

    // 7. Customers
    AdminNavGroup(
      id: 'customers',
      title: 'Customers',
      sections: <AdminSection>[
        AdminSection(
          path: AdminRoutes.customers,
          title: 'Customers',
          hint: 'Travellers who use the app',
          icon: Icons.people_outline,
        ),
        AdminSection(
          path: AdminRoutes.tickets,
          title: 'Support tickets',
          hint: 'Questions and problems from customers',
          icon: Icons.support_agent_outlined,
          badgeKey: 'tickets',
        ),
        AdminSection(
          path: AdminRoutes.messages,
          title: 'Messages sent',
          hint: 'Every WhatsApp message and email Abra sends to customers: booking, payment, cancellation, refund and delay.',
          icon: Icons.send_outlined,
        ),
        AdminSection(
          path: AdminRoutes.content,
          title: 'Help content',
          hint: 'FAQs, policy pages and support contacts',
          icon: Icons.menu_book_outlined,
        ),
      ],
    ),

    // 8. Marketing
    AdminNavGroup(
      id: 'marketing',
      title: 'Marketing',
      sections: <AdminSection>[
        AdminSection(
          path: AdminRoutes.banners,
          title: 'Banners',
          hint: 'Promotional graphics at the top of customer app',
          icon: Icons.view_carousel_outlined,
        ),
        AdminSection(
          path: AdminRoutes.offers,
          title: 'Offers & coupons',
          hint: 'Promotional discount coupons and campaign limits',
          icon: Icons.local_offer_outlined,
        ),
        AdminSection(
          path: AdminRoutes.announcements,
          title: 'Announcements',
          hint: 'Broadcast alerts and push messages to passengers',
          icon: Icons.campaign_outlined,
        ),
        AdminSection(
          path: AdminRoutes.popularRoutes,
          title: 'Popular routes',
          hint: 'Featured high-demand routes shown on search home',
          icon: Icons.star_outline,
        ),
      ],
    ),

    // 9. Safety
    AdminNavGroup(
      id: 'safety',
      title: 'Safety',
      sections: <AdminSection>[
        AdminSection(
          path: AdminRoutes.sos,
          title: 'SOS alerts',
          hint: 'Live emergency alerts from traveling passengers',
          icon: Icons.warning_amber_rounded,
          badgeKey: 'sos',
          isUrgentBadge: true,
        ),
        AdminSection(
          path: AdminRoutes.incidents,
          title: 'Incidents',
          hint: 'Passenger and crew incident investigation records',
          icon: Icons.report_problem_outlined,
        ),
        AdminSection(
          path: AdminRoutes.safetySettings,
          title: 'Safety settings',
          hint: 'Escalation time limits, police contacts and SOS config',
          icon: Icons.security_outlined,
        ),
      ],
    ),

    // 10. Insights
    AdminNavGroup(
      id: 'insights',
      title: 'Insights',
      sections: <AdminSection>[
        AdminSection(
          path: AdminRoutes.reports,
          title: 'Reports & analytics',
          hint: 'Revenue, occupancy and cancellation analytics',
          icon: Icons.bar_chart_outlined,
        ),
        AdminSection(
          path: AdminRoutes.assistantInsights,
          title: 'Assistant insights',
          hint: 'Questions per app, failures, thumbs and top tools',
          icon: Icons.auto_awesome_outlined,
        ),
      ],
    ),

    // 11. System
    AdminNavGroup(
      id: 'system',
      title: 'System',
      sections: <AdminSection>[
        AdminSection(
          path: AdminRoutes.settings,
          title: 'Settings',
          hint: 'Company info, booking rules and payment gateways',
          hintKey: AdminStrings.settingsPageSubtitle,
          icon: Icons.settings_outlined,
        ),
        AdminSection(
          path: AdminRoutes.staff,
          title: 'Staff & roles',
          hint: 'Platform staff accounts and permission levels',
          icon: Icons.admin_panel_settings_outlined,
        ),
        AdminSection(
          path: AdminRoutes.featureFlags,
          title: 'Feature flags',
          hint: 'Runtime feature flags and maintenance mode',
          icon: Icons.flag_outlined,
        ),
        AdminSection(
          path: AdminRoutes.audit,
          title: 'Audit log',
          hint: 'Sensitive actions, who did them and when',
          icon: Icons.history_outlined,
        ),
        AdminSection(
          path: AdminRoutes.translations,
          title: 'Translations',
          hint: 'App texts in the 8 languages, missing report, CSV import and export',
          icon: Icons.translate_outlined,
        ),
      ],
    ),
  ];

  static final Map<String, AdminSection> byPath = <String, AdminSection>{
    for (final group in groups)
      for (final section in group.sections) section.path: section,
  };

  /// Visible groups for current user's access state.
  static List<AdminNavGroup> visibleGroups(AccessState access) {
    final result = <AdminNavGroup>[];
    for (final group in groups) {
      final permittedSections = group.sections.where((section) {
        return AdminRouteGuard.canOpen(access, section.path);
      }).toList();
      if (permittedSections.isNotEmpty) {
        result.add(AdminNavGroup(
          id: group.id,
          title: group.title,
          sections: permittedSections,
        ));
      }
    }
    return result;
  }
}

/// Admin Shell containing left navy sidebar and pixel-matched top bar.
class AdminShell extends ConsumerStatefulWidget {
  const AdminShell({
    required this.currentPath,
    required this.child,
    super.key,
  });

  final String currentPath;
  final Widget child;

  @override
  ConsumerState<AdminShell> createState() => _AdminShellState();
}

class _AdminShellState extends ConsumerState<AdminShell> {
  @override
  void didUpdateWidget(AdminShell oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.currentPath != widget.currentPath) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          ref.read(adminPageRefreshProvider.notifier).setRefresh(null);
        }
      });
    }
  }

  Future<void> _signOut() async {
    final l10n = AbraLocalizations.of(context);
    final confirmed = await showAbraConfirmDialog(
      context,
      title: l10n.text(AbraStrings.commonSignOut),
      message: l10n.text(AdminStrings.appName),
      confirmLabel: l10n.text(AbraStrings.commonSignOut),
    );
    if (confirmed) {
      await ref.read(notificationCenterProvider).stop();
      await ref.read(sessionManagerProvider).signOut();
    }
  }

  void _openNotification(NotificationItem item) {
    AdminNotificationOpener.open(context, item);
  }

  void _openGlobalSearch() {
    showDialog<void>(
      context: context,
      builder: (dialogContext) => _GlobalSearchDialog(
        onSelect: (route) {
          Navigator.of(dialogContext).pop();
          context.go(route);
        },
      ),
    );
  }

  void _showMfaDialog() {
    showDialog<void>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Two-step verification'),
        content: const Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text('Staff sign-in asks for a six digit code from an authenticator app.'),
            SizedBox(height: AbraSpacing.md),
            Text(
              'Status: Enabled\nBackup codes remaining: 8',
              style: TextStyle(color: AbraColors.tealDark, fontWeight: FontWeight.w600),
            ),
          ],
        ),
        actions: <Widget>[
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: const Text('Done'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final access = ref.watch(accessProvider);
    final badgeCounts =
        ref.watch(navBadgeCountsProvider(widget.currentPath)).value ??
        const <String, int>{};
    final navGroups = AdminNavigationRegistry.visibleGroups(access);
    final breakpoint = AbraBreakpoint.of(context);
    final isWide = breakpoint == AbraBreakpoint.desktop;
    final screenWidth = MediaQuery.sizeOf(context).width;
    final isExtraWide = screenWidth >= 1200;
    // The sidebar grows with the screen: 264px on small laptops, 300px from
    // about 1300px up. On phones the drawer takes up to 85% of the width
    // (at most 320px) so the page is never fully covered.
    final sidebarWidth = (screenWidth * 0.23).clamp(264.0, 300.0).toDouble();
    final drawerWidth = (screenWidth * 0.85).clamp(260.0, 320.0).toDouble();
    final current = AdminNavigationRegistry.byPath[AdminRoutes.sectionOf(widget.currentPath)];
    final userName = access.user?.name ?? 'Admin User';

    Widget navigation({required bool inDrawer}) => _SideNavigation(
      groups: navGroups,
      currentPath: widget.currentPath,
      badgeCounts: badgeCounts,
      onSelect: (section) {
        if (inDrawer) Navigator.of(context).pop();
        context.go(section.path);
      },
    );

    final l10n = AbraLocalizations.of(context);
    final pageTitle = current?.localizedTitle(l10n) ?? 'Abra Travels Admin';
    // On phones the icons leave almost no room beside them, so the page name
    // gets its own line under them. Pages have no heading of their own.
    final isPhone = screenWidth < 600;
    final appBar = AbraTopBar(
      title: isPhone ? '' : pageTitle,
      bottom: isPhone ? _PhonePageTitle(pageTitle) : null,
      subtitle: (current != null && isExtraWide) ? current.localizedHint(l10n) : null,
      automaticallyImplyLeading: !isWide,
      onRefresh: ref.watch(adminPageRefreshProvider),
      actions: <Widget>[
        // Global Search Pill or Icon
        if (isExtraWide)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 12),
            child: InkWell(
              onTap: _openGlobalSearch,
              borderRadius: const BorderRadius.all(Radius.circular(10)),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                decoration: BoxDecoration(
                  color: Colors.white.withOpacity(0.12),
                  borderRadius: const BorderRadius.all(Radius.circular(10)),
                  border: Border.all(
                    color: Colors.white24,
                  ),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    const Icon(
                      Icons.search,
                      size: 16,
                      color: Colors.white70,
                    ),
                    const SizedBox(width: AbraSpacing.sm),
                    ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 200),
                      child: const Text(
                        'Search PNR, operator, bus...',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 13,
                          color: Colors.white70,
                        ),
                      ),
                    ),
                    const SizedBox(width: AbraSpacing.md),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: Colors.white.withOpacity(0.16),
                        borderRadius: const BorderRadius.all(Radius.circular(4)),
                      ),
                      child: const Text(
                        'Ctrl K',
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                          color: Colors.white70,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          )
        else
          IconButton(
            icon: const Icon(Icons.search, size: 20, color: Colors.white),
            tooltip: 'Search (Ctrl+K)',
            onPressed: _openGlobalSearch,
          ),
        if (isExtraWide) const SizedBox(width: AbraSpacing.md),

        // Role Chip
        if (isExtraWide)
          Center(
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              decoration: const BoxDecoration(
                color: AbraColors.skyContainer,
                borderRadius: BorderRadius.all(Radius.circular(99)),
              ),
              child: const Text(
                'Super Admin',
                style: TextStyle(
                  color: AbraColors.deepBlue,
                  fontWeight: FontWeight.w800,
                  fontSize: 12,
                ),
              ),
            ),
          ),
        const SizedBox(width: AbraSpacing.sm),

        // The assistant (backend tools with this staff member's permissions)
        IconButton(
          icon: const Icon(Icons.auto_awesome, size: 20, color: Colors.white),
          tooltip: l10n.text(AbraStrings.commonAssistant),
          onPressed: () => openAdminAssistant(
            context,
            ref.read(appDependenciesProvider).apiClient,
            voice: ref.read(adminAssistantVoiceProvider),
          ),
        ),

        // Theme Toggle (Dark / Light)
        IconButton(
          icon: Icon(
            isDark ? Icons.light_mode_outlined : Icons.dark_mode_outlined,
            size: 20,
            color: Colors.white,
          ),
          tooltip: l10n.text(
            isDark
                ? AbraStrings.commonSwitchToLightMode
                : AbraStrings.commonSwitchToDarkMode,
          ),
          onPressed: () => ref.read(themeModeProvider.notifier).toggle(),
        ),

        // Real notifications from NotificationCenter
        NotificationBell(
          center: ref.watch(notificationCenterProvider),
          onOpen: _openNotification,
          color: Colors.white,
          title: l10n.text(AbraStrings.commonNotifications),
          unreadLabel: (count) => l10n.text(
            AbraStrings.commonUnreadNotifications,
            <String, Object?>{'count': count},
          ),
        ),

        // Account Dropdown Menu
        PopupMenuButton<String>(
          tooltip: l10n.text(AbraStrings.commonAccount),
          offset: const Offset(0, 52),
          shape: const RoundedRectangleBorder(
            borderRadius: BorderRadius.all(Radius.circular(14)),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: AbraSpacing.xs),
            child: _UserChip(name: userName, showName: isWide),
          ),
          itemBuilder: (context) => <PopupMenuEntry<String>>[
            PopupMenuItem<String>(
              enabled: false,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  const Text(
                    'Super Admin',
                    style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                  ),
                  Text(
                    'admin@abratravels.in',
                    style: TextStyle(
                      fontSize: 12,
                      color: isDark ? const Color(0xFF9FB6C9) : AbraColors.textSecondary,
                    ),
                  ),
                ],
              ),
            ),
            const PopupMenuDivider(),
            const PopupMenuItem<String>(
              value: 'staff',
              child: Row(
                children: <Widget>[
                  Icon(Icons.admin_panel_settings_outlined, size: 18),
                  SizedBox(width: 8),
                  Expanded(child: Text('Staff and roles')),
                ],
              ),
            ),
            const PopupMenuItem<String>(
              value: 'mfa',
              child: Row(
                children: <Widget>[
                  Icon(Icons.security_outlined, size: 18),
                  SizedBox(width: 8),
                  Expanded(child: Text('Two-step verification')),
                ],
              ),
            ),
            const PopupMenuDivider(),
            const PopupMenuItem<String>(
              value: 'signout',
              child: Row(
                children: <Widget>[
                  Icon(Icons.logout, size: 18, color: AbraColors.danger),
                  SizedBox(width: 8),
                  Expanded(child: Text('Sign out', style: TextStyle(color: AbraColors.danger))),
                ],
              ),
            ),
          ],
          onSelected: (value) {
            if (value == 'staff') {
              context.go(AdminRoutes.staff);
            } else if (value == 'mfa') {
              _showMfaDialog();
            } else if (value == 'signout') {
              _signOut();
            }
          },
        ),
        const SizedBox(width: AbraSpacing.sm),
      ]    );

    final pageBody = Column(
      children: <Widget>[
        PushPermissionBanner(center: ref.watch(notificationCenterProvider)),
        Expanded(child: widget.child),
      ],
    );

    return CallbackShortcuts(
      bindings: <ShortcutActivator, VoidCallback>{
        const SingleActivator(LogicalKeyboardKey.keyK, control: true): _openGlobalSearch,
        const SingleActivator(LogicalKeyboardKey.keyK, meta: true): _openGlobalSearch,
      },
      child: Focus(
        autofocus: true,
        child: _NotificationLifecycle(
          onOpen: _openNotification,
          child: Scaffold(
            backgroundColor: isDark ? const Color(0xFF0B1620) : const Color(0xFFF3F5F7),
            appBar: !isWide ? appBar : null,
            drawer: !isWide
                ? Drawer(
                    width: drawerWidth,
                    backgroundColor: AbraColors.navy,
                    child: SafeArea(child: navigation(inDrawer: true)),
                  )
                : null,
            body: SafeArea(
              child: isWide
                  ? Row(
                      children: <Widget>[
                        SizedBox(
                          width: sidebarWidth,
                          child: navigation(inDrawer: false),
                        ),
                        Expanded(
                          child: Scaffold(
                            backgroundColor: isDark ? const Color(0xFF0B1620) : const Color(0xFFF3F5F7),
                            appBar: appBar,
                            body: pageBody,
                          ),
                        ),
                      ],
                    )
                  : pageBody,
            ),
          ),
        ),
      ),
    );
  }
}


/// Global Search Dialog modal searching PNR, operator, bus, customer, trip and ticket.
class _GlobalSearchDialog extends ConsumerStatefulWidget {
  const _GlobalSearchDialog({required this.onSelect});

  final ValueChanged<String> onSelect;

  @override
  ConsumerState<_GlobalSearchDialog> createState() =>
      _GlobalSearchDialogState();
}

class _GlobalSearchResultItem {
  const _GlobalSearchResultItem({
    required this.id,
    required this.type,
    required this.title,
    this.subtitle,
    required this.route,
    required this.icon,
  });

  final String id;
  final String type;
  final String title;
  final String? subtitle;
  final String route;
  final String icon;

  factory _GlobalSearchResultItem.fromJson(Map<String, dynamic> json) {
    return _GlobalSearchResultItem(
      id: (json['id'] ?? '').toString(),
      type: (json['type'] ?? '').toString(),
      title: (json['title'] ?? '').toString(),
      subtitle: json['subtitle']?.toString(),
      route: (json['route'] ?? '').toString(),
      icon: (json['icon'] ?? 'info').toString(),
    );
  }
}

class _GlobalSearchGroup {
  const _GlobalSearchGroup({
    required this.group,
    required this.type,
    required this.total,
    required this.seeAllRoute,
    required this.items,
  });

  final String group;
  final String type;
  final int total;
  final String seeAllRoute;
  final List<_GlobalSearchResultItem> items;

  factory _GlobalSearchGroup.fromJson(Map<String, dynamic> json) {
    final rawItems = json['items'] as List<dynamic>? ?? <dynamic>[];
    return _GlobalSearchGroup(
      group: (json['group'] ?? '').toString(),
      type: (json['type'] ?? '').toString(),
      total: int.tryParse(json['total']?.toString() ?? '0') ?? 0,
      seeAllRoute: (json['seeAllRoute'] ?? '').toString(),
      items: rawItems
          .whereType<Map<String, dynamic>>()
          .map(_GlobalSearchResultItem.fromJson)
          .toList(),
    );
  }
}

class _GlobalSearchDialogState extends ConsumerState<_GlobalSearchDialog> {
  final _searchController = TextEditingController();
  String _query = '';
  Timer? _debounceTimer;
  bool _isLoading = false;
  String? _errorMessage;
  List<_GlobalSearchGroup> _groups = <_GlobalSearchGroup>[];

  @override
  void dispose() {
    _debounceTimer?.cancel();
    _searchController.dispose();
    super.dispose();
  }

  void _onQueryChanged(String val) {
    _debounceTimer?.cancel();
    final trimmed = val.trim();
    setState(() {
      _query = trimmed;
    });

    if (trimmed.length < 2) {
      setState(() {
        _groups = <_GlobalSearchGroup>[];
        _isLoading = false;
        _errorMessage = null;
      });
      return;
    }

    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });

    _debounceTimer = Timer(const Duration(milliseconds: 250), () async {
      try {
        final client = ref.read(appDependenciesProvider).apiClient;
        final res = await client.get(
          'admin/search',
          query: <String, Object?>{'q': trimmed},
        );
        if (!mounted) return;
        final data = res.data;
        if (data is Map && data['groups'] is List) {
          final list = (data['groups'] as List)
              .whereType<Map<String, dynamic>>()
              .map(_GlobalSearchGroup.fromJson)
              .toList();
          setState(() {
            _groups = list;
            _isLoading = false;
          });
        } else {
          setState(() {
            _groups = <_GlobalSearchGroup>[];
            _isLoading = false;
          });
        }
      } catch (e) {
        if (!mounted) return;
        setState(() {
          _errorMessage = e.toString();
          _isLoading = false;
        });
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;

    return Dialog(
      backgroundColor: isDark ? const Color(0xFF13222F) : AbraColors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.all(Radius.circular(16)),
      ),
      child: Container(
        width: 640,
        constraints: const BoxConstraints(maxHeight: 560),
        padding: const EdgeInsets.all(AbraSpacing.lg),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Row(
              children: <Widget>[
                const Text(
                  'Search everything',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                ),
                const Spacer(),
                IconButton(
                  icon: const Icon(Icons.close, size: 20),
                  onPressed: () => Navigator.of(context).pop(),
                ),
              ],
            ),
            const SizedBox(height: AbraSpacing.sm),
            TextField(
              controller: _searchController,
              autofocus: true,
              decoration: InputDecoration(
                hintText: 'Search PNR, phone, operator, bus, customer...',
                prefixIcon: const Icon(Icons.search),
                filled: true,
                fillColor:
                    isDark ? const Color(0xFF0F1C27) : const Color(0xFFF3F5F7),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: BorderSide(
                    color: isDark ? const Color(0xFF2A3E50) : AbraColors.border,
                  ),
                ),
                contentPadding:
                    const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              ),
              onChanged: _onQueryChanged,
            ),
            const SizedBox(height: AbraSpacing.md),
            Expanded(
              child: _query.length < 2
                  ? Center(
                      child: Text(
                        'Type at least 2 characters to search across bookings, buses and operators.',
                        style: TextStyle(
                          color: isDark
                              ? const Color(0xFF9FB6C9)
                              : AbraColors.textSecondary,
                          fontSize: 13,
                        ),
                      ),
                    )
                  : _isLoading
                      ? const Center(
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : _errorMessage != null
                          ? Center(
                              child: Text(
                                'Error: $_errorMessage',
                                style: const TextStyle(
                                  color: AbraColors.danger,
                                  fontSize: 13,
                                ),
                              ),
                            )
                          : _groups.isEmpty
                              ? Center(
                                  child: Column(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      const Text(
                                        'No match',
                                        style: TextStyle(
                                          fontWeight: FontWeight.bold,
                                          fontSize: 15,
                                        ),
                                      ),
                                      const SizedBox(height: 4),
                                      Text(
                                        'Check the spelling or search by phone or PNR.',
                                        style: TextStyle(
                                          color: isDark
                                              ? const Color(0xFF9FB6C9)
                                              : AbraColors.textSecondary,
                                          fontSize: 13,
                                        ),
                                      ),
                                    ],
                                  ),
                                )
                              : ListView.builder(
                                  itemCount: _groups.length,
                                  itemBuilder: (context, groupIndex) {
                                    final group = _groups[groupIndex];
                                    return Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Padding(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 12,
                                            vertical: 8,
                                          ),
                                          child: Row(
                                            mainAxisAlignment:
                                                MainAxisAlignment.spaceBetween,
                                            children: [
                                              Text(
                                                '${group.group} (${group.total})',
                                                style: TextStyle(
                                                  fontSize: 12,
                                                  fontWeight: FontWeight.w700,
                                                  color: isDark
                                                      ? const Color(0xFF8BA2B9)
                                                      : const Color(0xFF64748B),
                                                  letterSpacing: 0.5,
                                                ),
                                              ),
                                              InkWell(
                                                onTap: () => widget
                                                    .onSelect(group.seeAllRoute),
                                                child: const Text(
                                                  'See all',
                                                  style: TextStyle(
                                                    fontSize: 12,
                                                    fontWeight: FontWeight.w600,
                                                    color: AbraColors.blue,
                                                  ),
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                        ...group.items.map((item) {
                                          return ListTile(
                                            dense: true,
                                            leading: Container(
                                              padding: const EdgeInsets.all(6),
                                              decoration: const BoxDecoration(
                                                color: AbraColors.skyContainer,
                                                borderRadius: BorderRadius.all(
                                                  Radius.circular(8),
                                                ),
                                              ),
                                              child: Icon(
                                                _iconFor(item.icon),
                                                size: 16,
                                                color: AbraColors.deepBlue,
                                              ),
                                            ),
                                            title: Row(
                                              children: <Widget>[
                                                Container(
                                                  padding: const EdgeInsets
                                                      .symmetric(
                                                    horizontal: 6,
                                                    vertical: 2,
                                                  ),
                                                  decoration: BoxDecoration(
                                                    color: isDark
                                                        ? const Color(0xFF1B2E3E)
                                                        : const Color(0xFFE5EAEE),
                                                    borderRadius:
                                                        const BorderRadius.all(
                                                      Radius.circular(4),
                                                    ),
                                                  ),
                                                  child: Text(
                                                    item.type,
                                                    style: TextStyle(
                                                      fontSize: 11,
                                                      fontWeight:
                                                          FontWeight.w700,
                                                      color: isDark
                                                          ? const Color(0xFF9FB6C9)
                                                          : AbraColors
                                                              .textPrimary,
                                                    ),
                                                  ),
                                                ),
                                                const SizedBox(
                                                  width: AbraSpacing.sm,
                                                ),
                                                Expanded(
                                                  child: Text(
                                                    item.title,
                                                    overflow:
                                                        TextOverflow.ellipsis,
                                                    style: const TextStyle(
                                                      fontWeight:
                                                          FontWeight.w600,
                                                    ),
                                                  ),
                                                ),
                                              ],
                                            ),
                                            subtitle: item.subtitle != null
                                                ? Text(
                                                    item.subtitle!,
                                                    overflow:
                                                        TextOverflow.ellipsis,
                                                    style: TextStyle(
                                                      fontSize: 12,
                                                      color: isDark
                                                          ? const Color(0xFF8BA2B9)
                                                          : const Color(0xFF64748B),
                                                    ),
                                                  )
                                                : null,
                                            trailing: const Icon(
                                              Icons.arrow_forward_ios,
                                              size: 12,
                                            ),
                                            onTap: () =>
                                                widget.onSelect(item.route),
                                          );
                                        }),
                                        const Divider(height: 12),
                                      ],
                                    );
                                  },
                                ),
            ),
          ],
        ),
      ),
    );
  }

  IconData _iconFor(String? type) => switch (type) {
    'ticket' => Icons.confirmation_number_outlined,
    'brief' || 'business' => Icons.business_center_outlined,
    'bus' => Icons.directions_bus_outlined,
    'cal' || 'trip' => Icons.event_note_outlined,
    'user' || 'customer' => Icons.people_outline,
    'help' => Icons.help_outline,
    'place' => Icons.place_outlined,
    _ => Icons.info_outline,
  };
}

/// The navy left side navigation: collapsible groups with badge counters.
///
/// Only one group is open at a time (accordion). The group that holds the
/// current page opens by itself, so the user always sees where they are. A
/// group with a single page (for example Overview > Dashboard) is shown as a
/// plain item, because there is nothing to collapse.
/// The page name on its own line of the top bar, used on phones.
class _PhonePageTitle extends StatelessWidget implements PreferredSizeWidget {
  const _PhonePageTitle(this.title);

  final String title;

  @override
  Size get preferredSize => const Size.fromHeight(36);

  @override
  Widget build(BuildContext context) => SizedBox(
    height: preferredSize.height,
    width: double.infinity,
    child: Padding(
      padding: const EdgeInsets.symmetric(horizontal: AbraSpacing.lg),
      child: Semantics(
        header: true,
        child: Text(
          title,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: Theme.of(context).textTheme.titleLarge?.copyWith(
            color: Colors.white,
            fontSize: 18,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
    ),
  );
}

class _SideNavigation extends StatefulWidget {
  const _SideNavigation({
    required this.groups,
    required this.currentPath,
    required this.badgeCounts,
    required this.onSelect,
  });

  final List<AdminNavGroup> groups;
  final String currentPath;
  final Map<String, int> badgeCounts;
  final ValueChanged<AdminSection> onSelect;

  @override
  State<_SideNavigation> createState() => _SideNavigationState();
}

class _SideNavigationState extends State<_SideNavigation> {
  /// The id of the open group, or null when every group is closed.
  String? _openGroupId;

  /// One icon per group, shown on the group header.
  static IconData _groupIcon(String id) => switch (id) {
    'overview' => Icons.dashboard_outlined,
    'operators' => Icons.business_outlined,
    'commercial' => Icons.payments_outlined,
    'catalogue' => Icons.category_outlined,
    'operations' => Icons.route_outlined,
    'sales' => Icons.receipt_long_outlined,
    'customers' => Icons.people_alt_outlined,
    'marketing' => Icons.campaign_outlined,
    'safety' => Icons.shield_outlined,
    'insights' => Icons.insights_outlined,
    'system' => Icons.settings_outlined,
    _ => Icons.folder_outlined,
  };

  String? _groupIdOf(String section) {
    for (final group in widget.groups) {
      for (final item in group.sections) {
        if (item.path == section) return group.id;
      }
    }
    return null;
  }

  @override
  void initState() {
    super.initState();
    _openGroupId = _groupIdOf(AdminRoutes.sectionOf(widget.currentPath));
  }

  @override
  void didUpdateWidget(_SideNavigation oldWidget) {
    super.didUpdateWidget(oldWidget);
    // The user went to another page (menu, search, a link): open its group.
    // A page that is in no group (for example Notifications) keeps the
    // current state.
    if (oldWidget.currentPath != widget.currentPath) {
      final id = _groupIdOf(AdminRoutes.sectionOf(widget.currentPath));
      if (id != null) _openGroupId = id;
    }
  }

  void _toggle(String groupId) {
    setState(() => _openGroupId = _openGroupId == groupId ? null : groupId);
  }

  Widget _item(AdminSection section, String activeSection) => _NavItem(
    section: section,
    isSelected: section.path == activeSection,
    badgeCount: section.badgeKey != null
        ? (widget.badgeCounts[section.badgeKey] ?? 0)
        : 0,
    onTap: () => widget.onSelect(section),
  );

  Widget _group(
    AdminNavGroup group,
    String activeSection,
    AbraLocalizations l10n,
    Duration duration,
  ) {
    final isOpen = _openGroupId == group.id;
    final hasActive = group.sections.any((s) => s.path == activeSection);

    // Total of the badges inside the group, shown on the header while the
    // group is closed so an urgent count (for example SOS) is never hidden.
    var total = 0;
    var urgent = false;
    for (final section in group.sections) {
      final key = section.badgeKey;
      if (key == null) continue;
      final count = widget.badgeCounts[key] ?? 0;
      total += count;
      if (count > 0 && section.isUrgentBadge) urgent = true;
    }

    // Group titles, icons and arrows are always white; an open group or the
    // group that holds the current page gets a soft highlight instead.
    const headerColor = Colors.white;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.only(top: 6, bottom: 2),
          child: Semantics(
            button: true,
            expanded: isOpen,
            child: InkWell(
              key: Key('nav-group-${group.id}'),
              borderRadius: const BorderRadius.all(Radius.circular(10)),
              hoverColor: const Color(0x14FFFFFF),
              splashColor: const Color(0x14FFFFFF),
              onTap: () => _toggle(group.id),
              child: Container(
                padding: const EdgeInsets.fromLTRB(12, 12, 10, 12),
                decoration: BoxDecoration(
                  color: isOpen || hasActive
                      ? const Color(0x1AFFFFFF)
                      : Colors.transparent,
                  borderRadius: const BorderRadius.all(Radius.circular(10)),
                ),
                child: Row(
                  children: <Widget>[
                    Icon(_groupIcon(group.id), size: 22, color: headerColor),
                    const SizedBox(width: 12),
                    // Expanded, so every arrow sits at the same right edge.
                    Expanded(
                      child: Text(
                        group.localizedTitle(l10n).toUpperCase(),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: headerColor,
                          fontSize: 13.5,
                          fontWeight: FontWeight.w800,
                          letterSpacing: 0.8,
                        ),
                      ),
                    ),
                    // Closed group that holds the current page: a small dot.
                    if (!isOpen && hasActive)
                      Container(
                        key: Key('nav-group-active-${group.id}'),
                        margin: const EdgeInsets.only(left: 8),
                        width: 7,
                        height: 7,
                        decoration: const BoxDecoration(
                          color: Color(0xFF60A5FA),
                          shape: BoxShape.circle,
                        ),
                      ),
                    if (!isOpen && total > 0)
                      Container(
                        key: Key('nav-group-badge-${group.id}'),
                        margin: const EdgeInsets.only(left: 8),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: urgent
                              ? const Color(0xFFEF4444)
                              : const Color(0xFFF59E0B),
                          borderRadius: const BorderRadius.all(
                            Radius.circular(99),
                          ),
                        ),
                        child: Text(
                          '$total',
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 12,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                    const SizedBox(width: 6),
                    AnimatedRotation(
                      turns: isOpen ? 0.5 : 0,
                      duration: duration,
                      child: const Icon(
                        Icons.expand_more,
                        size: 24,
                        color: headerColor,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
        AnimatedSize(
          duration: duration,
          curve: Curves.easeInOut,
          alignment: Alignment.topCenter,
          child: isOpen
              ? SizedBox(
                  width: double.infinity,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      for (final section in group.sections)
                        Padding(
                          padding: const EdgeInsets.only(left: 6),
                          child: _item(section, activeSection),
                        ),
                    ],
                  ),
                )
              : const SizedBox(width: double.infinity, height: 0),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final activeSection = AdminRoutes.sectionOf(widget.currentPath);
    final l10n = AbraLocalizations.of(context);
    final duration = MediaQuery.of(context).disableAnimations
        ? Duration.zero
        : const Duration(milliseconds: 220);

    return Material(
      color: AbraColors.navy,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          // Brand Logo Header
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 20, 16, 16),
            child: Row(
              children: <Widget>[
                Container(
                  width: 44,
                  height: 44,
                  decoration: const BoxDecoration(
                    color: AbraColors.blue,
                    borderRadius: BorderRadius.all(Radius.circular(10)),
                  ),
                  child: const Icon(
                    Icons.directions_bus,
                    color: Colors.white,
                    size: 26,
                  ),
                ),
                const SizedBox(width: 12),
                // Expanded so the name shortens instead of overflowing a narrow menu
                const Expanded(child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Text(
                      'Abra Travels',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.w800,
                        fontSize: 19,
                        letterSpacing: 0.2,
                      ),
                    ),
                    Text(
                      'Admin portal',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: Color(0xFFD3E2EE),
                        fontSize: 13,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ],
                )),
              ],
            ),
          ),
          const Divider(color: Color(0x1FFFFFFF), height: 1),

          // Collapsible groups
          Expanded(
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  for (final group in widget.groups)
                    if (group.sections.length == 1)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: _item(group.sections.first, activeSection),
                      )
                    else
                      _group(group, activeSection, l10n, duration),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// A navigation item matching the demo .ni class.
class _NavItem extends StatelessWidget {
  const _NavItem({
    required this.section,
    required this.isSelected,
    required this.badgeCount,
    required this.onTap,
  });

  final AdminSection section;
  final bool isSelected;
  final int badgeCount;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    // Pure white on the navy sidebar; the selected page is told apart by its
    // blue background and heavier weight.
    const foreground = Colors.white;

    return Padding(
      padding: const EdgeInsets.only(bottom: 2),
      child: Material(
        color: isSelected ? AbraColors.blue : Colors.transparent,
        borderRadius: const BorderRadius.all(Radius.circular(10)),
        child: InkWell(
          onTap: onTap,
          borderRadius: const BorderRadius.all(Radius.circular(10)),
          hoverColor: const Color(0x14FFFFFF),
          splashColor: const Color(0x14FFFFFF),
          child: Container(
            constraints: const BoxConstraints(minHeight: 48),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            child: Row(
              children: <Widget>[
                Icon(section.icon, size: 22, color: foreground),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    section.localizedTitle(AbraLocalizations.of(context)),
                    style: TextStyle(
                      color: foreground,
                      fontWeight: isSelected ? FontWeight.w800 : FontWeight.w600,
                      fontSize: 15,
                    ),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                if (badgeCount > 0)
                  Container(
                    margin: const EdgeInsets.only(left: 6),
                    padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 1),
                    decoration: BoxDecoration(
                      color: section.isUrgentBadge
                          ? const Color(0xFFEF4444)
                          : const Color(0xFFF59E0B),
                      borderRadius: const BorderRadius.all(Radius.circular(99)),
                    ),
                    child: Text(
                      '$badgeCount',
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
      ),
    );
  }
}

class _UserChip extends StatelessWidget {
  const _UserChip({required this.name, required this.showName});

  final String name;
  final bool showName;

  String get _initials {
    final words = name.trim().split(RegExp(r'\s+')).where((w) => w.isNotEmpty);
    return words.take(2).map((w) => w.characters.first.toUpperCase()).join();
  }

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        CircleAvatar(
          radius: 16,
          backgroundColor: AbraColors.navySecondary,
          child: Text(
            _initials.isEmpty ? 'A' : _initials,
            style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w700),
          ),
        ),
        if (showName) ...<Widget>[
          const SizedBox(width: AbraSpacing.sm),
          ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 160),
            child: Text(
              name,
              style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13, color: Colors.white),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ),
        ],
      ],
    );
  }
}

class _NotificationLifecycle extends ConsumerStatefulWidget {
  const _NotificationLifecycle({required this.child, required this.onOpen});

  final Widget child;
  final void Function(NotificationItem item) onOpen;

  @override
  ConsumerState<_NotificationLifecycle> createState() =>
      _NotificationLifecycleState();
}

class _NotificationLifecycleState
    extends ConsumerState<_NotificationLifecycle> {
  StreamSubscription<NotificationItem>? _toasts;
  StreamSubscription<String>? _pushSub;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final center = ref.read(notificationCenterProvider);
      unawaited(center.start(ref.read(sessionManagerProvider).accessToken));
      _toasts = center.arrivals.listen(_toast);
      _pushSub = center.routeOpens.listen((route) {
        if (mounted) AdminNotificationOpener.openRoute(context, route);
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
        duration: const Duration(seconds: 8),
        action: SnackBarAction(
          label: 'Open',
          onPressed: () => widget.onOpen(item),
        ),
      ),
    );
  }

  @override
  void dispose() {
    unawaited(_toasts?.cancel());
    unawaited(_pushSub?.cancel());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(authStateProvider, (previous, next) {
      if (next is AuthSignedOut) {
        unawaited(ref.read(notificationCenterProvider).stop());
      }
    });
    return widget.child;
  }
}
