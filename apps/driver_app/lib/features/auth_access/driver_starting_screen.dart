import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../app/providers.dart';

/// Shown at start-up while the stored sign-in is checked. Without a
/// connection the sign-in is kept and the driver can try again.
class DriverStartingScreen extends ConsumerWidget {
  const DriverStartingScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    ref.watch(driverAuthStateProvider);
    final controller = ref.read(driverAuthStateProvider.notifier);
    final failure = controller.startupFailure;
    final l10n = AbraLocalizations.of(context);
    return Scaffold(
      body: SafeArea(
        child: failure == null
            ? const AbraLoadingView()
            : AbraStateView(
                kind: failure is TimeoutFailure
                    ? AbraStateKind.timeout
                    : failure is NetworkFailure
                    ? AbraStateKind.networkUnavailable
                    : AbraStateKind.serverFailure,
                actionLabel: l10n.text(AbraStrings.commonRetry),
                onAction: controller.restore,
              ),
      ),
    );
  }
}
