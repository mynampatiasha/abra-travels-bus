import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
import 'package:url_launcher/url_launcher.dart';

import '../app/customer_app.dart';
import '../app/providers.dart';
import '../app/startup_failure_app.dart';
import '../core/retry_policy.dart';
import '../features/home/home_banners_repository.dart';
import 'app_dependencies.dart';
import 'customer_environment.dart';
import 'error_handling.dart';

/// Opens an external URL in the system browser. Returns false if opening fails.
Future<bool> _openExternalUrl(Uri url) async {
  try {
    return await launchUrl(url, mode: LaunchMode.externalApplication);
  } on Object {
    return false;
  }
}

/// Starts the customer app: error handling first, then configuration and
/// the long-lived services, then the widget tree.
///
/// The stored session is checked after the first frame (see
/// `StartupController`), so the app never waits on the network to appear.
Future<void> bootstrap({
  CustomerEnvironment environment = const CustomerEnvironment.fromDartDefines(),
}) async {
  WidgetsFlutterBinding.ensureInitialized();
  const AppLogger logger = kReleaseMode
      ? SilentLogger()
      : DeveloperLogger(name: 'abra.customer');
  installErrorHandlers(logger);

  try {
    final dependencies = await AppDependencies.create(
      config: environment.toAppConfig(),
      logger: logger,
    );
    runApp(
      ProviderScope(
        // At most two quiet retries, so a failed first load shows quickly.
        retry: customerRetry,
        overrides: [
          appDependenciesProvider.overrideWithValue(dependencies),
          externalUrlOpenerProvider.overrideWithValue(_openExternalUrl),
        ],
        child: const CustomerApp(),
      ),
    );
  } on Object catch (error, stack) {
    // A wrong build configuration or unusable device storage. There is
    // nothing safe to run, so say so instead of showing a blank screen.
    reportError(logger, error, stack, source: 'bootstrap');
    runApp(const StartupFailureApp());
  }
}
