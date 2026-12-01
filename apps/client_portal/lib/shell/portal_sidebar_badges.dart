import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../app/providers.dart';
import '../routing/portal_routes.dart';

/// How urgent a number on the side menu is: red needs action now, orange
/// soon, blue is for information (unread notifications).
enum SidebarBadgeSeverity { red, orange, blue }

/// A number shown next to an item of the side menu.
@immutable
class SidebarCountBadge {
  const SidebarCountBadge({required this.count, required this.severity});

  final int count;
  final SidebarBadgeSeverity severity;

  Color get color => switch (severity) {
    SidebarBadgeSeverity.red => const Color(0xFFE5484D),
    SidebarBadgeSeverity.orange => const Color(0xFFF59E0B),
    SidebarBadgeSeverity.blue => const Color(0xFF36BDF5),
  };

  @override
  bool operator ==(Object other) =>
      other is SidebarCountBadge &&
      other.count == count &&
      other.severity == severity;

  @override
  int get hashCode => Object.hash(count, severity);
}

/// Where each number comes from: an "attention" item of GET /client/dashboard,
/// counted by the backend, shown on the menu item with the same badge key.
/// KYC and crew have no count on the server, so they show no number rather
/// than a made-up one.
const Map<String, ({String attention, SidebarBadgeSeverity severity})>
_sources = <String, ({String attention, SidebarBadgeSeverity severity})>{
  // Trips in the next 48 hours without a driver
  'trips': (attention: 'noDriver', severity: SidebarBadgeSeverity.red),
  // Bus documents expiring in 14 days
  'buses': (attention: 'papers', severity: SidebarBadgeSeverity.orange),
  // Driver reports waiting for review
  'driverReports': (
    attention: 'reports',
    severity: SidebarBadgeSeverity.orange,
  ),
  // Refunds not paid yet
  'bookings': (attention: 'refunds', severity: SidebarBadgeSeverity.orange),
};

/// The page of each badge key, to know which number a visit has seen.
const Map<String, String> _routeOfKey = <String, String>{
  'trips': PortalRoutes.trips,
  'buses': PortalRoutes.buses,
  'driverReports': PortalRoutes.driverReports,
  'bookings': PortalRoutes.bookings,
};

/// The count of each badge key when its page was last opened. A badge is
/// shown again only once the server counts more than that.
final portalSeenBadgeCountsProvider =
    NotifierProvider<PortalSeenBadgeCounts, Map<String, int>>(
      PortalSeenBadgeCounts.new,
    );

class PortalSeenBadgeCounts extends Notifier<Map<String, int>> {
  /// The counts of the last answer from the server, before "seen" is applied.
  Map<String, int> latest = const <String, int>{};

  @override
  Map<String, int> build() => const <String, int>{};

  void markSeen(String key) {
    final count = latest[key];
    if (count == null || state[key] == count) return;
    state = <String, int>{...state, key: count};
  }
}

/// The numbers on the side menu, keyed by badge key. Read again when a
/// notification arrives (the shell invalidates it) and after a page is opened.
/// A dashboard that cannot be read (no permission, before KYC approval,
/// offline) shows no numbers.
final portalSidebarBadgesProvider =
    FutureProvider.autoDispose<Map<String, SidebarCountBadge>>((ref) async {
      final seen = ref.watch(portalSeenBadgeCountsProvider);
      final seenNotifier = ref.read(portalSeenBadgeCountsProvider.notifier);
      final client = ref.watch(appDependenciesProvider).apiClient;

      final counts = <String, int>{};
      try {
        final data = (await client.get('client/dashboard')).data;
        final attention = data is Map ? data['attention'] : null;
        if (attention is List) {
          for (final entry in _sources.entries) {
            final item = attention.whereType<Map<Object?, Object?>>().where(
              (a) => a['key'] == entry.value.attention,
            );
            final count = item.isEmpty ? null : item.first['count'];
            if (count is num) counts[entry.key] = count.toInt();
          }
        }
      } on Object {
        // No number rather than a wrong one.
        return const <String, SidebarCountBadge>{};
      }
      seenNotifier.latest = counts;

      return <String, SidebarCountBadge>{
        for (final entry in counts.entries)
          if (entry.value > 0 && entry.value > (seen[entry.key] ?? 0))
            entry.key: SidebarCountBadge(
              count: entry.value,
              severity: _sources[entry.key]!.severity,
            ),
      };
    });

/// Records that the page at [path] was opened, so its number is hidden until
/// the server counts more. Safe to call while widgets are being built: the
/// change is made after the current frame.
void markClientSectionSeen(WidgetRef ref, String path) {
  final key = _routeOfKey.entries
      .where((e) => path == e.value || path.startsWith('${e.value}/'))
      .map((e) => e.key)
      .firstOrNull;
  if (key == null) return;
  SchedulerBinding.instance.addPostFrameCallback((_) {
    try {
      ref.read(portalSeenBadgeCountsProvider.notifier).markSeen(key);
    } on Object {
      // The shell is gone; nothing to record.
    }
  });
}

/// The pill with the number, in the colour of its urgency.
class SidebarBadgeWidget extends StatelessWidget {
  const SidebarBadgeWidget({required this.badge, super.key});

  final SidebarCountBadge badge;

  @override
  Widget build(BuildContext context) {
    final text = badge.count > 99 ? '99+' : '${badge.count}';
    return Semantics(
      label: '${badge.count}',
      child: ExcludeSemantics(
        child: Container(
          constraints: const BoxConstraints(minWidth: 20),
          height: 20,
          padding: const EdgeInsets.symmetric(horizontal: 6),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: badge.color,
            borderRadius: BorderRadius.circular(10),
          ),
          child: Text(
            text,
            maxLines: 1,
            style: const TextStyle(
              color: Colors.white,
              fontSize: 11,
              fontWeight: FontWeight.w700,
              height: 1.1,
            ),
          ),
        ),
      ),
    );
  }
}
