import 'package:client_portal/routing/portal_routes.dart';
import 'package:client_portal/shell/portal_sidebar_badges.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_portal.dart';

/// GET /client/dashboard with these "attention" counts.
FakeResponse dashboard(Map<String, int> attention) =>
    FakeResponse.ok(<String, Object?>{
      'cards': <Object?>[],
      'attention': <Object?>[
        for (final entry in attention.entries)
          <String, Object?>{'key': entry.key, 'count': entry.value},
      ],
    });

Map<String, SidebarCountBadge> badgesOf(WidgetTester tester) =>
    containerOf(tester).read(portalSidebarBadgesProvider).value ?? const {};

void main() {
  group('side menu numbers', () {
    testWidgets('come from the dashboard counts, in the colour of their '
        'urgency; a zero shows nothing', (tester) async {
      final backend = FakeBackend(Persona.owner);
      backend.overrides['GET client/dashboard'] = (_) => dashboard(
        <String, int>{'noDriver': 2, 'papers': 0, 'reports': 3, 'refunds': 1},
      );
      final app = TestPortal.signedIn(backend);
      await app.pump(tester);

      final badges = badgesOf(tester);
      expect(
        badges['trips'],
        const SidebarCountBadge(count: 2, severity: SidebarBadgeSeverity.red),
      );
      expect(
        badges['driverReports'],
        const SidebarCountBadge(
          count: 3,
          severity: SidebarBadgeSeverity.orange,
        ),
      );
      expect(
        badges['bookings'],
        const SidebarCountBadge(
          count: 1,
          severity: SidebarBadgeSeverity.orange,
        ),
      );
      expect(badges.containsKey('buses'), isFalse);
      // KYC and crew have no count on the server: never a made-up number.
      expect(badges.containsKey('kycVerification'), isFalse);
      expect(badges.containsKey('crew'), isFalse);
    });

    testWidgets(
      'opening a page hides its number until the server counts more',
      (tester) async {
        var noDriver = 2;
        final backend = FakeBackend(Persona.owner);
        backend.overrides['GET client/dashboard'] = (_) =>
            dashboard(<String, int>{'noDriver': noDriver, 'reports': 3});
        final app = TestPortal.signedIn(backend);
        await app.pump(tester);
        expect(badgesOf(tester)['trips']?.count, 2);

        await open(tester, PortalRoutes.trips);
        await settle(tester);
        expect(badgesOf(tester).containsKey('trips'), isFalse);
        // Other numbers stay.
        expect(badgesOf(tester)['driverReports']?.count, 3);

        // One more trip without a driver: the number is back.
        noDriver = 3;
        containerOf(tester).invalidate(portalSidebarBadgesProvider);
        await settle(tester);
        expect(badgesOf(tester)['trips']?.count, 3);
      },
    );

    testWidgets('a dashboard that cannot be read shows no numbers', (
      tester,
    ) async {
      final backend = FakeBackend(Persona.owner);
      backend.overrides['GET client/dashboard'] = (_) =>
          FakeResponse.error(403, 'KYC_NOT_APPROVED');
      final app = TestPortal.signedIn(backend);
      await app.pump(tester);
      expect(badgesOf(tester), isEmpty);
    });

    testWidgets('a large number is shortened to 99+', (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: Center(
            child: SidebarBadgeWidget(
              badge: SidebarCountBadge(
                count: 140,
                severity: SidebarBadgeSeverity.red,
              ),
            ),
          ),
        ),
      );
      expect(find.text('99+'), findsOneWidget);
    });
  });
}
