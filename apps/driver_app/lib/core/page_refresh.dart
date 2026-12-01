import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show AsyncProviderListenable;
import 'package:shared_ui/shared_ui.dart';

/// The refresh of a screen that shows server data: the top bar's refresh
/// icon and pull-down-to-refresh both call [refreshPage] with the same
/// providers.
extension PageRefresh on WidgetRef {
  /// Loads [providers] from the server again, all at once, and waits until
  /// they are back. The providers' current data stays on screen meanwhile;
  /// a family provider (one booking, one trip) reloads that item only.
  ///
  /// A second call for the same providers while one runs joins it; it gives
  /// up after [AbraRefresh.timeout]; a failure keeps the data and shows
  /// "Couldn't refresh" (see [AbraRefresh.run]).
  Future<void> refreshPage(
    BuildContext context,
    List<AsyncProviderListenable<Object?>> providers,
  ) => AbraRefresh.run(
    context,
    key: providers,
    () => Future.wait(<Future<Object?>>[
      for (final provider in providers) refresh(provider.future),
    ]),
  );
}
