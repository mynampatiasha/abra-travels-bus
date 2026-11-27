import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

class PortalPageRefreshNotifier extends Notifier<VoidCallback?> {
  @override
  VoidCallback? build() => null;

  void setRefresh(VoidCallback? callback) {
    state = callback;
  }
}

/// Callback registered by the active page to reload its data from the shell header.
final portalPageRefreshProvider =
    NotifierProvider<PortalPageRefreshNotifier, VoidCallback?>(
  PortalPageRefreshNotifier.new,
);

/// Hook widget that list pages wrap their content in to wire their reload to the shell header.
class PortalPageRefreshHook extends ConsumerStatefulWidget {
  const PortalPageRefreshHook({
    required this.onRefresh,
    required this.child,
    super.key,
  });

  final VoidCallback onRefresh;
  final Widget child;

  @override
  ConsumerState<PortalPageRefreshHook> createState() => _PortalPageRefreshHookState();
}

class _PortalPageRefreshHookState extends ConsumerState<PortalPageRefreshHook> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        ref.read(portalPageRefreshProvider.notifier).setRefresh(widget.onRefresh);
      }
    });
  }

  @override
  void didUpdateWidget(PortalPageRefreshHook oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.onRefresh != widget.onRefresh) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          ref.read(portalPageRefreshProvider.notifier).setRefresh(widget.onRefresh);
        }
      });
    }
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
