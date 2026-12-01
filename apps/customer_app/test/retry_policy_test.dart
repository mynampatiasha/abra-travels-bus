import 'package:customer_app/core/retry_policy.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_core/shared_core.dart';

void main() {
  test('a connection problem is retried twice, quickly, then shown', () {
    const error = AppException(NetworkFailure());
    expect(customerRetry(0, error), const Duration(milliseconds: 200));
    expect(customerRetry(1, error), const Duration(milliseconds: 400));
    expect(customerRetry(2, error), isNull);
  });

  test('a server fault is retried', () {
    const error = AppException(
      ApiFailure(code: 'INTERNAL', message: 'boom', statusCode: 503),
    );
    expect(customerRetry(0, error), isNotNull);
  });

  test('an answer that retrying cannot change is shown at once', () {
    for (final status in <int>[400, 401, 403, 404]) {
      final error = AppException(
        ApiFailure(code: 'X', message: 'no', statusCode: status),
      );
      expect(customerRetry(0, error), isNull, reason: '$status');
    }
  });

  test('a programming error is not retried', () {
    expect(customerRetry(0, StateError('bug')), isNull);
  });
}
