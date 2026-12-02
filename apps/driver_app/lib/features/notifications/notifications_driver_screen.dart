import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_notifications/shared_notifications.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';
import '../../app/providers.dart';
import '../../core/l10n/driver_strings.dart';
import 'driver_notification_opener.dart';

/// The driver's notifications. The list and the badge come from the live
/// notification center, so a new notification appears here at once, without
/// opening or refreshing the screen. Tapping one marks it read and opens the
/// page it is about.
class NotificationsDriverScreen extends ConsumerWidget {
  const NotificationsDriverScreen({super.key});

  static String _formatTime(AbraLocalizations l10n, DateTime time) {
    final difference = DateTime.now().difference(time);
    if (difference.inMinutes < 1) return l10n.text(DriverStrings.justNow);
    if (difference.inMinutes < 60) {
      return l10n.text(DriverStrings.minutesAgo, <String, Object?>{'count': difference.inMinutes});
    }
    if (difference.inHours < 24) {
      return l10n.text(DriverStrings.hoursAgo, <String, Object?>{'count': difference.inHours});
    }
    return l10n.text(DriverStrings.daysAgo, <String, Object?>{'count': difference.inDays});
  }

  /// The list from the server again. The center keeps its items when that
  /// fails and notes the error; the refresh then says it failed.
  static Future<void> _refresh(BuildContext context, NotificationCenter center) =>
      AbraRefresh.run(context, key: center, () async {
        await center.refresh();
        final error = center.error;
        if (error != null) throw error;
      });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AbraLocalizations.of(context);
    final center = ref.watch(driverNotificationCenterProvider);
    final text = Theme.of(context).textTheme;

    return ListenableBuilder(
      listenable: center,
      builder: (context, _) {
        final list = center.items;
        final Widget body;
        if (list.isEmpty && center.isLoading) {
          body = const Center(child: CircularProgressIndicator());
        } else if (list.isEmpty && center.error != null) {
          body = Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  const Icon(Icons.error_outline, size: 48, color: AbraColors.danger),
                  const SizedBox(height: 12),
                  Text(l10n.text(DriverStrings.notificationsLoadFailed), style: text.titleMedium),
                  const SizedBox(height: 16),
                  ElevatedButton(
                    onPressed: center.refresh,
                    child: Text(l10n.text(DriverStrings.retry)),
                  ),
                ],
              ),
            ),
          );
        } else if (list.isEmpty) {
          body = ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            children: [
              const SizedBox(height: 120),
              Center(
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const Icon(Icons.notifications_none, size: 54, color: AbraColors.textSecondary),
                    const SizedBox(height: 12),
                    Text(l10n.text(DriverStrings.noNotifications), style: text.titleMedium),
                    const SizedBox(height: 4),
                    Text(
                      l10n.text(DriverStrings.notificationsEmptyBody),
                      style: text.bodyMedium?.copyWith(color: AbraColors.textSecondary),
                    ),
                  ],
                ),
              ),
            ],
          );
        } else {
          body = ListView.separated(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.all(16),
            itemCount: list.length,
            separatorBuilder: (context, _) => const SizedBox(height: 10),
            itemBuilder: (context, index) {
              final item = list[index];
              return _NotificationCard(
                item: item,
                time: _formatTime(l10n, item.createdAt),
                onTap: () => DriverNotificationOpener.open(context, item),
              );
            },
          );
        }

        return Scaffold(
          appBar: AbraTopBar(
            title: l10n.text(DriverStrings.notificationsTitle),
            actions: [
              if (center.unreadCount > 0)
                TextButton(
                  onPressed: center.markAllRead,
                  // At most two lines: the words are long in some languages
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 104),
                    child: Text(
                      l10n.text(DriverStrings.markAllRead),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: AbraColors.sky, fontSize: 12, height: 1.2),
                    ),
                  ),
                ),
            ],
            onRefresh: () => _refresh(context, center),
          ),
          body: AbraPullToRefresh(
            onRefresh: () => _refresh(context, center),
            child: body,
          ),
        );
      },
    );
  }
}

class _NotificationCard extends StatelessWidget {
  const _NotificationCard({required this.item, required this.time, required this.onTap});

  final NotificationItem item;
  final String time;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final isRead = item.read;
    return Card(
      elevation: isRead ? 0 : 2,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: BorderSide(
          color: isRead ? AbraColors.divider : AbraColors.skyBlue,
          width: isRead ? 1 : 1.5,
        ),
      ),
      color: isRead ? AbraColors.pageBackground : AbraColors.white,
      child: ListTile(
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
        leading: CircleAvatar(
          backgroundColor: isRead ? AbraColors.divider : AbraColors.lightBlue,
          child: Icon(
            Icons.notifications_active_outlined,
            color: isRead ? AbraColors.textSecondary : AbraColors.blue,
            size: 20,
          ),
        ),
        title: Text(
          item.title,
          style: text.titleSmall?.copyWith(
            fontWeight: isRead ? FontWeight.w600 : FontWeight.w700,
          ),
        ),
        subtitle: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const SizedBox(height: 4),
            Text(item.body, style: text.bodyMedium?.copyWith(color: AbraColors.textSecondary)),
            const SizedBox(height: 6),
            Text(time, style: text.bodySmall?.copyWith(color: AbraColors.textSecondary)),
          ],
        ),
        trailing: isRead
            ? null
            : Container(
                width: 10,
                height: 10,
                decoration: const BoxDecoration(color: AbraColors.blue, shape: BoxShape.circle),
              ),
        onTap: onTap,
      ),
    );
  }
}
