import 'package:flutter_riverpod/flutter_riverpod.dart' show ProviderContainer;
import 'package:shared_core/shared_core.dart';

import 'async_value_view.dart' show failureOf;

/// How often a failed load is tried again quietly before the screen shows
/// the failure. Riverpod's own default is 10 times (about half a minute);
/// the customer sees a problem within a second instead.
const int customerMaxRetries = 2;

/// The retry rule for every provider of the customer app (set on the app's
/// `ProviderScope`; a provider with its own `retry` keeps it).
///
/// - at most [customerMaxRetries] retries, after 200 ms and 400 ms;
/// - never when retrying cannot help: an answer from the server that is not
///   a server fault (signed out, not allowed, not found, invalid), or a
///   programming error (Riverpod's default rule).
Duration? customerRetry(int retryCount, Object error) {
  final standard = ProviderContainer.defaultRetry(
    retryCount,
    error,
    maxRetries: customerMaxRetries,
  );
  if (standard == null) return null;
  final failure = failureOf(error);
  if (failure is ApiFailure && failure.statusCode < 500) return null;
  return standard;
}
