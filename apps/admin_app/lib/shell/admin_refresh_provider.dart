import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

class AdminPageRefreshNotifier extends Notifier<VoidCallback?> {
  @override
  VoidCallback? build() => null;

  void setRefresh(VoidCallback? callback) {
    state = callback;
  }
}

/// Callback registered by the active page to reload its data from the shell header.
final adminPageRefreshProvider =
    NotifierProvider<AdminPageRefreshNotifier, VoidCallback?>(
  AdminPageRefreshNotifier.new,
);

/// Hook widget that list pages wrap their content in to wire their reload to the shell header.
class AdminPageRefreshHook extends ConsumerStatefulWidget {
  const AdminPageRefreshHook({
    required this.onRefresh,
    required this.child,
    super.key,
  });

  final VoidCallback onRefresh;
  final Widget child;

  @override
  ConsumerState<AdminPageRefreshHook> createState() => _AdminPageRefreshHookState();
}

class _AdminPageRefreshHookState extends ConsumerState<AdminPageRefreshHook> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        ref.read(adminPageRefreshProvider.notifier).setRefresh(widget.onRefresh);
      }
    });
  }

  @override
  void didUpdateWidget(AdminPageRefreshHook oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.onRefresh != widget.onRefresh) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          ref.read(adminPageRefreshProvider.notifier).setRefresh(widget.onRefresh);
        }
      });
    }
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
