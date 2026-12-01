import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../app/providers.dart';
import '../../routing/admin_route_guard.dart';
import '../../routing/admin_routes.dart';
import '../../shell/admin_refresh_provider.dart';
// Pages that can be shown inside the overlay (same imports the router uses).
import '../assistant/assistant_insights_page.dart';
import '../audit/audit_admin_manage_screen.dart';
import '../banners/admin_banners_manage.dart';
import '../buses/buses_admin_manage_screen.dart';
import '../catalogue/pages/bus_types_page.dart';
import '../catalogue/pages/cities_page.dart';
import '../catalogue/pages/document_types_page.dart';
import '../catalogue/pages/locations_page.dart';
import '../catalogue/pages/operators_page.dart';
import '../catalogue/pages/routes_page.dart';
import '../commission/commission_admin_manage_screen.dart';
import '../customers/admin_customers.dart';
import '../invitations/invitations_page.dart';
import '../kyc/admin_kyc_configuration.dart';
import '../marketing/admin_announcements_page.dart';
import '../marketing/admin_offers_page.dart';
import '../marketing/admin_popular_routes_page.dart';
import '../operations/admin_tracking_page.dart';
import '../operators/admin_driver_reports_page.dart';
import '../operators/admin_driver_rules_page.dart';
import '../operators/operators_admin_manage_screen.dart';
import '../payout/payout_cfg_admin_manage_screen.dart';
import '../places/places_admin_manage_screen.dart';
import '../reports/admin_reports_page.dart';
import '../reviews/review_detail_page.dart';
import '../reviews/reviews_page.dart';
import '../safety/admin_incidents_page.dart';
import '../safety/admin_safety_settings_page.dart';
import '../safety/admin_sos_page.dart';
import '../sales/admin_bookings_page.dart';
import '../sales/admin_partners_page.dart';
import '../sales/admin_payments_page.dart';
import '../sales/admin_refunds_page.dart';
import '../sales/admin_settlements_page.dart';
import '../settings/admin_feature_flags_page.dart';
import '../settings/admin_translations_page.dart';
import '../settings/settings_page.dart';
import '../staff/staff_admin_manage_screen.dart';
import '../support/admin_content_page.dart';
import '../support/admin_messages_page.dart';
import '../support/admin_tickets_page.dart';
import '../trips/trips_admin_manage_screen.dart';

/// Opens the detail overlay on top of the dashboard.
///
/// The overlay shows the tapped number (headline and caption) and, under it,
/// the page the item used to navigate to (the records behind the number).
/// "Open full page" closes the overlay and navigates there, as before.
/// Wide screens get a centred dialog, small screens a full-screen sheet.
Future<void> showDashboardDetail(
  BuildContext context, {
  required String title,
  required String goTo,
  IconData icon = Icons.insights_outlined,
  Color accent = AbraColors.blue,
  String? headline,
  String? caption,
}) {
  final router = GoRouter.of(context);
  final size = MediaQuery.sizeOf(context);
  final compact = size.width < 700;
  return showDialog<void>(
    context: context,
    barrierColor: Colors.black54,
    builder: (dialogContext) {
      final body = DashboardDetailOverlay(
        router: router,
        title: title,
        goTo: goTo,
        icon: icon,
        accent: accent,
        headline: headline,
        caption: caption,
        compact: compact,
      );
      if (compact) {
        return Dialog.fullscreen(child: body);
      }
      final horizontalInset = size.width >= 1200 ? 64.0 : 28.0;
      final width = (size.width - horizontalInset * 2).clamp(320.0, 1180.0);
      final height = size.height * 0.88;
      return Dialog(
        insetPadding: EdgeInsets.symmetric(
          horizontal: horizontalInset,
          vertical: 24,
        ),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        clipBehavior: Clip.antiAlias,
        child: SizedBox(width: width, height: height, child: body),
      );
    },
  );
}

/// The page a dashboard link points to, or null when it cannot be embedded.
Widget? _embeddedPage(Uri uri) {
  final search = uri.queryParameters['search'];
  final openId = uri.queryParameters['open'];

  // Detail addresses such as /tickets/123.
  if (uri.pathSegments.length == 2) {
    final id = uri.pathSegments[1];
    switch ('/${uri.pathSegments[0]}') {
      case AdminRoutes.operators:
        return OperatorDetailPage(
          id: id,
          initialTab: uri.queryParameters['tab'],
        );
      case AdminRoutes.reviews:
        return ReviewDetailPage(id: id);
      case AdminRoutes.tickets:
        return AdminTicketsPage(initialOpenId: id);
      case AdminRoutes.settlements:
        return AdminSettlementsPage(initialOpenId: id);
      case AdminRoutes.refunds:
        return AdminRefundsPage(initialOpenId: id);
      case AdminRoutes.sos:
        return AdminSosPage(initialOpenId: id);
    }
    return null;
  }

  return switch (uri.path) {
    AdminRoutes.invitations => const InvitationsPage(),
    AdminRoutes.reviews => const ReviewsPage(),
    AdminRoutes.operators => OperatorsPage(initialSearch: search),
    AdminRoutes.driverReports => const AdminDriverReportsPage(),
    AdminRoutes.driverRules => const AdminDriverRulesPage(),
    AdminRoutes.commission => const CommissionAdminManageScreen(),
    AdminRoutes.payout => const PayoutCfgPage(),
    AdminRoutes.places => const PlacesAdminManageScreen(),
    AdminRoutes.cities => const CitiesPage(),
    AdminRoutes.locations => const LocationsPage(),
    AdminRoutes.busTypes => const BusTypesPage(),
    AdminRoutes.documentTypes => const DocumentTypesPage(),
    AdminRoutes.kycConfiguration => const AdminKycConfigurationPage(),
    AdminRoutes.buses => BusesAdminManageScreen(initialSearch: search),
    AdminRoutes.trips => AdminTripsPage(initialSearch: search),
    AdminRoutes.inventory => const AdminInventoryPage(),
    AdminRoutes.tracking => const AdminTrackingPage(),
    AdminRoutes.routes => const RoutesPage(),
    AdminRoutes.bookings => AdminBookingsPage(initialSearch: search),
    AdminRoutes.payments => const AdminPaymentsPage(),
    AdminRoutes.refunds => AdminRefundsPage(initialOpenId: openId),
    AdminRoutes.settlements => AdminSettlementsPage(initialOpenId: openId),
    AdminRoutes.partners => const AdminPartnersPage(),
    AdminRoutes.customers => AdminCustomersPage(initialSearch: search),
    AdminRoutes.tickets => AdminTicketsPage(
      initialSearch: search,
      initialOpenId: openId,
    ),
    AdminRoutes.messages => const AdminMessagesPage(),
    AdminRoutes.content => const AdminContentPage(),
    AdminRoutes.banners => const AdminBannersPage(),
    AdminRoutes.offers => const AdminOffersPage(),
    AdminRoutes.announcements => const AdminAnnouncementsPage(),
    AdminRoutes.popularRoutes => const AdminPopularRoutesPage(),
    AdminRoutes.sos => AdminSosPage(initialOpenId: openId),
    AdminRoutes.incidents => const AdminIncidentsPage(),
    AdminRoutes.safetySettings => const AdminSafetySettingsPage(),
    AdminRoutes.reports => const AdminReportsPage(),
    AdminRoutes.assistantInsights => const AssistantInsightsPage(),
    AdminRoutes.settings => const SettingsPage(),
    AdminRoutes.staff => const StaffAdminManageScreen(),
    AdminRoutes.featureFlags => const AdminFeatureFlagsPage(),
    AdminRoutes.audit => const AuditAdminManageScreen(),
    AdminRoutes.translations => const AdminTranslationsPage(),
    _ => null,
  };
}

Color _tint(Color color, double opacity) =>
    color.withAlpha((opacity * 255).round());

class DashboardDetailOverlay extends ConsumerStatefulWidget {
  const DashboardDetailOverlay({
    required this.router,
    required this.title,
    required this.goTo,
    required this.icon,
    required this.accent,
    required this.compact,
    this.headline,
    this.caption,
    super.key,
  });

  final GoRouter router;
  final String title;
  final String goTo;
  final IconData icon;
  final Color accent;
  final String? headline;
  final String? caption;
  final bool compact;

  @override
  ConsumerState<DashboardDetailOverlay> createState() =>
      _DashboardDetailOverlayState();
}

class _DashboardDetailOverlayState
    extends ConsumerState<DashboardDetailOverlay> {
  late final Uri _target = Uri.parse(widget.goTo);
  late final bool _hasTarget = widget.goTo.trim().isNotEmpty;
  late final Widget? _page = _hasTarget ? _embeddedPage(_target) : null;
  late final ProviderContainer _container;
  late final String _startLocation;
  bool _closing = false;

  String _location() =>
      widget.router.routerDelegate.currentConfiguration.uri.toString();

  @override
  void initState() {
    super.initState();
    _container = ProviderScope.containerOf(context, listen: false);
    _startLocation = _location();
    widget.router.routerDelegate.addListener(_onRouteChanged);
  }

  /// A page inside the overlay may navigate (for example to a detail page).
  /// The overlay then closes so it never stays on top of the new page.
  void _onRouteChanged() {
    if (_closing || !mounted) return;
    if (_location() == _startLocation) return;
    _closing = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) Navigator.of(context).pop();
    });
  }

  @override
  void dispose() {
    widget.router.routerDelegate.removeListener(_onRouteChanged);
    // An embedded page may have set the top bar's refresh button; clear it.
    Future<void>.microtask(() {
      try {
        _container.read(adminPageRefreshProvider.notifier).setRefresh(null);
      } on Object {
        // The app is shutting down; nothing to reset.
      }
    });
    super.dispose();
  }

  void _close() {
    if (_closing) return;
    _closing = true;
    Navigator.of(context).pop();
  }

  void _openFullPage() {
    if (_closing) return;
    _closing = true;
    Navigator.of(context).pop();
    widget.router.go(widget.goTo);
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final surface = isDark ? const Color(0xFF13222F) : Colors.white;
    final border = isDark ? const Color(0xFF2A3E50) : const Color(0xFFE2E8F0);
    final titleColor = isDark ? Colors.white : AbraColors.navy;
    final muted = isDark ? const Color(0xFF9FB6C9) : AbraColors.textSecondary;
    final access = ref.watch(accessProvider);
    final allowed =
        _hasTarget && AdminRouteGuard.canOpen(access, _target.path);

    Widget content;
    if (!_hasTarget) {
      content = _Notice(
        icon: Icons.info_outline,
        text: 'No detail page is linked to this item.',
        color: muted,
      );
    } else if (!allowed) {
      content = const AbraStateView(kind: AbraStateKind.forbidden);
    } else if (_page == null) {
      content = _Notice(
        icon: Icons.open_in_new,
        text:
            'This item opens a page that cannot be shown here. Use "Open full page".',
        color: muted,
      );
    } else {
      content = LayoutBuilder(
        builder: (context, box) {
          // Pages choose their layout from the screen size; give them the
          // size of the overlay instead so they fit it.
          final media = MediaQuery.of(context);
          return MediaQuery(
            data: media.copyWith(size: Size(box.maxWidth, box.maxHeight)),
            child: ClipRect(child: _page),
          );
        },
      );
    }

    return Material(
      color: surface,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Padding(
            padding: EdgeInsets.fromLTRB(
              widget.compact ? 16 : 24,
              widget.compact ? 12 : 18,
              widget.compact ? 8 : 16,
              12,
            ),
            child: SafeArea(
              bottom: false,
              child: Row(
                children: <Widget>[
                  Container(
                    width: 44,
                    height: 44,
                    decoration: BoxDecoration(
                      color: _tint(widget.accent, 0.14),
                      borderRadius: BorderRadius.circular(14),
                    ),
                    child: Icon(widget.icon, color: widget.accent),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          widget.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w800,
                            color: titleColor,
                          ),
                        ),
                        if (widget.caption != null &&
                            widget.caption!.isNotEmpty)
                          Text(
                            widget.caption!,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(fontSize: 12.5, color: muted),
                          ),
                      ],
                    ),
                  ),
                  if (widget.headline != null) ...<Widget>[
                    const SizedBox(width: 8),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: _tint(widget.accent, 0.12),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Text(
                        widget.headline!,
                        style: TextStyle(
                          fontSize: widget.compact ? 16 : 20,
                          fontWeight: FontWeight.w800,
                          color: widget.accent,
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(width: 8),
                  if (_hasTarget)
                    widget.compact
                        ? IconButton(
                            key: const Key('overlay-open-full'),
                            tooltip: 'Open full page',
                            onPressed: _openFullPage,
                            icon: const Icon(Icons.open_in_new),
                          )
                        : FilledButton.tonalIcon(
                            key: const Key('overlay-open-full'),
                            onPressed: _openFullPage,
                            icon: const Icon(Icons.open_in_new, size: 18),
                            label: const Text('Open full page'),
                          ),
                  IconButton(
                    key: const Key('overlay-close'),
                    tooltip: 'Close',
                    onPressed: _close,
                    icon: const Icon(Icons.close),
                  ),
                ],
              ),
            ),
          ),
          Divider(height: 1, color: border),
          Expanded(child: content),
        ],
      ),
    );
  }
}

class _Notice extends StatelessWidget {
  const _Notice({required this.icon, required this.text, required this.color});

  final IconData icon;
  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: const EdgeInsets.all(32),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Icon(icon, size: 36, color: color),
          const SizedBox(height: 12),
          Text(text, textAlign: TextAlign.center, style: TextStyle(color: color)),
        ],
      ),
    ),
  );
}
