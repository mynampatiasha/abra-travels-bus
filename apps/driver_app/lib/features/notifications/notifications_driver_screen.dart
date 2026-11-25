import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_notifications/shared_notifications.dart';
import '../../app/providers.dart';

final driverNotificationsProvider =
    FutureProvider.autoDispose<List<NotificationItem>>((ref) async {
  final repo = ref.watch(driverNotificationsRepositoryProvider);
  final page = await repo.list(pageSize: 50);
  return page.items;
});

class NotificationsDriverScreen extends ConsumerWidget {
  const NotificationsDriverScreen({super.key});

  static String _formatTime(DateTime time) {
    final difference = DateTime.now().difference(time);
    if (difference.inMinutes < 1) return 'Just now';
    if (difference.inMinutes < 60) return '${difference.inMinutes}m ago';
    if (difference.inHours < 24) return '${difference.inHours}h ago';
    return '${difference.inDays}d ago';
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final center = ref.watch(driverNotificationCenterProvider);
    final theme = Theme.of(context);

    return ListenableBuilder(
      listenable: center,
      builder: (context, _) {
        final list = center.items;
        final unread = center.unreadCount;

        return Scaffold(
          appBar: AppBar(
            title: Text(
              'Notifications',
              style: theme.textTheme.titleLarge?.copyWith(
                fontWeight: FontWeight.w700,
                color: Colors.white,
              ),
            ),
            backgroundColor: const Color(0xFF12304A),
            foregroundColor: Colors.white,
            actions: [
              if (unread > 0)
                TextButton(
                  onPressed: center.markAllRead,
                  child: Text(
                    'Mark all read',
                    style: theme.textTheme.labelLarge?.copyWith(
                      color: const Color(0xFF36BDF5),
                    ),
                  ),
                ),
            ],
          ),
          body: RefreshIndicator(
            onRefresh: center.refresh,
            child: center.isLoading && list.isEmpty
                ? const Center(child: CircularProgressIndicator())
                : center.error != null && list.isEmpty
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(24),
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              const Icon(
                                Icons.error_outline,
                                size: 48,
                                color: Color(0xFFDC2626),
                              ),
                              const SizedBox(height: 12),
                              Text(
                                'Unable to load notifications',
                                style: theme.textTheme.titleMedium?.copyWith(
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              const SizedBox(height: 8),
                              Text(
                                center.error.toString(),
                                textAlign: TextAlign.center,
                                style: theme.textTheme.bodySmall?.copyWith(
                                  color: const Color(0xFF64748B),
                                ),
                              ),
                              const SizedBox(height: 16),
                              ElevatedButton(
                                onPressed: center.refresh,
                                child: const Text('Retry'),
                              ),
                            ],
                          ),
                        ),
                      )
                    : list.isEmpty
                        ? ListView(
                            physics: const AlwaysScrollableScrollPhysics(),
                            children: [
                              const SizedBox(height: 120),
                              Center(
                                child: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    const Icon(
                                      Icons.notifications_none,
                                      size: 54,
                                      color: Color(0xFF94A3B8),
                                    ),
                                    const SizedBox(height: 12),
                                    Text(
                                      'No notifications',
                                      style:
                                          theme.textTheme.titleMedium?.copyWith(
                                        fontWeight: FontWeight.bold,
                                        color: const Color(0xFF475569),
                                      ),
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      'Trip updates from your operator and Abra appear here.',
                                      style:
                                          theme.textTheme.bodyMedium?.copyWith(
                                        color: const Color(0xFF94A3B8),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          )
                        : ListView.separated(
                            physics: const AlwaysScrollableScrollPhysics(),
                            padding: const EdgeInsets.all(16),
                            itemCount: list.length,
                            separatorBuilder: (context, _) =>
                                const SizedBox(height: 10),
                            itemBuilder: (context, index) {
                              final item = list[index];
                              final isRead = item.read;

                              return Card(
                                elevation: isRead ? 0 : 2,
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(14),
                                  side: BorderSide(
                                    color: isRead
                                        ? const Color(0xFFE2E8F0)
                                        : const Color(0xFF36BDF5),
                                    width: isRead ? 1 : 1.5,
                                  ),
                                ),
                                color: isRead
                                    ? const Color(0xFFF8FAFC)
                                    : Colors.white,
                                child: ListTile(
                                  contentPadding: const EdgeInsets.symmetric(
                                    horizontal: 16,
                                    vertical: 8,
                                  ),
                                  leading: CircleAvatar(
                                    backgroundColor: isRead
                                        ? const Color(0xFFE2E8F0)
                                        : const Color(0xFFE0F2FE),
                                    child: Icon(
                                      Icons.notifications_active_outlined,
                                      color: isRead
                                          ? const Color(0xFF64748B)
                                          : const Color(0xFF0284C7),
                                      size: 20,
                                    ),
                                  ),
                                  title: Text(
                                    item.title,
                                    style:
                                        theme.textTheme.titleMedium?.copyWith(
                                      fontWeight: isRead
                                          ? FontWeight.w600
                                          : FontWeight.w700,
                                      color: const Color(0xFF0F172A),
                                    ),
                                  ),
                                  subtitle: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      const SizedBox(height: 4),
                                      Text(
                                        item.body,
                                        style: theme.textTheme.bodyMedium
                                            ?.copyWith(
                                          color: const Color(0xFF475569),
                                        ),
                                      ),
                                      const SizedBox(height: 6),
                                      Text(
                                        _formatTime(item.createdAt),
                                        style: theme.textTheme.bodySmall
                                            ?.copyWith(
                                          color: const Color(0xFF94A3B8),
                                        ),
                                      ),
                                    ],
                                  ),
                                  trailing: isRead
                                      ? null
                                      : Container(
                                          width: 10,
                                          height: 10,
                                          decoration: const BoxDecoration(
                                            color: Color(0xFF0284C7),
                                            shape: BoxShape.circle,
                                          ),
                                        ),
                                  onTap: () async {
                                    if (!item.read) {
                                      await center.markRead(item);
                                    }
                                  },
                                ),
                              );
                            },
                          ),
          ),
        );
      },
    );
  }
}
