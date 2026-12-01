// Faults found in the live test of 1 December 2026.
import 'dart:ui';

import 'package:customer_app/features/support/controllers/support_controller.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_network/shared_network.dart';

import 'package:customer_app/app/providers.dart';

import 'support/test_app.dart';

void main() {
  group('My tickets', () {
    test('a guest asks the server nothing, and signing in loads the list', () async {
      final app = TestApp(
        stored: storedSession,
        handler: (request) async => request.path == 'customer/support/tickets'
            ? FakeResponse.ok(<Object?>[])
            : currentUserResponse,
      );
      final container = ProviderContainer(
        overrides: [appDependenciesProvider.overrideWithValue(app.dependencies)],
      );
      addTearDown(container.dispose);
      int asked() => app.requestedPaths
          .where((path) => path == 'customer/support/tickets')
          .length;
      final subscription = container.listen(supportTicketsProvider, (_, _) {});
      addTearDown(subscription.close);

      // Not signed in yet: nothing is requested, so nothing can fail.
      expect(await container.read(supportTicketsProvider.future), isEmpty);
      expect(asked(), 0);

      await app.sessionManager.restore();
      await Future<void>.delayed(const Duration(milliseconds: 20));
      await container.read(supportTicketsProvider.future);
      expect(asked(), 1);
    });
  });

  group('clock times', () {
    test('every language shows AM and PM in full, never a lone "a" or "p"', () async {
      await AbraFormatters.ensureInitialized();
      for (final tag in ['en', 'hi', 'te', 'kn', 'ta', 'ml', 'mr', 'bn']) {
        final formatters = AbraFormatters(Locale(tag));
        for (final time in [DateTime(2026, 12, 10, 21, 30), DateTime(2026, 12, 11, 2, 30)]) {
          final text = formatters.time(time);
          expect(text, isNot(matches(RegExp(r' [ap]$'))), reason: '$tag: $text');
        }
      }
      expect(AbraFormatters(const Locale('kn')).time(DateTime(2026, 12, 10, 21, 30)), '9:30 PM');
      expect(AbraFormatters(const Locale('kn')).time(DateTime(2026, 12, 11, 2, 30)), '2:30 AM');
    });
  });
}
