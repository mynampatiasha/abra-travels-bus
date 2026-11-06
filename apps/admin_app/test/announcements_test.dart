import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';

import 'support/test_admin.dart';

Map<String, Object?> announcementJson({
  String id = 'an_1',
  String title = 'Diwali Special Buses',
  String body = 'Extra buses scheduled across all routes.',
  String audience = 'All customers',
  String channel = 'Push',
  String status = 'SENT',
  int reach = 2500,
  String at = '2026-11-01T10:00:00.000Z',
}) => <String, Object?>{
  'id': id,
  'title': title,
  'body': body,
  'audience': audience,
  'channel': channel,
  'status': status,
  'reach': reach,
  'at': at,
  'createdAt': at,
  'sentAt': status == 'SENT' ? at : null,
  'scheduledAt': status == 'SCHEDULED' ? at : null,
};

FakeBackend withAnnouncements({List<Map<String, Object?>>? items}) {
  final backend = FakeBackend(Persona.superAdmin);
  backend.overrides['GET admin/announcements'] = (_) => FakeResponse.ok(
    items ?? <Object?>[
      announcementJson(),
      announcementJson(
        id: 'an_2',
        title: 'Draft Festival Notice',
        body: 'Upcoming discounts on holiday routes.',
        status: 'DRAFT',
        reach: 0,
      ),
    ],
  );
  return backend;
}

void main() {
  group('Announcements page widget tests', () {
    testWidgets('renders announcements table with items from backend', (tester) async {
      final backend = withAnnouncements();
      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1000));
      await open(tester, AdminRoutes.announcements);

      expect(find.text('Diwali Special Buses'), findsOneWidget);
      expect(find.text('Draft Festival Notice'), findsOneWidget);
      expect(find.text('All customers'), findsNWidgets(2));
      expect(find.text('SENT'), findsOneWidget);
      expect(find.text('DRAFT'), findsOneWidget);
    });

    testWidgets('shows empty state when no announcements exist', (tester) async {
      final backend = withAnnouncements(items: <Map<String, Object?>>[]);
      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(1600, 1000));
      await open(tester, AdminRoutes.announcements);

      expect(find.text('Nothing here yet'), findsOneWidget);
      expect(find.text('New items will appear here.'), findsOneWidget);
    });

    testWidgets('opens New Announcement modal with live phone preview', (tester) async {
      final backend = withAnnouncements();
      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(1920, 1080));
      await open(tester, AdminRoutes.announcements);

      final newBtn = find.text('New announcement');
      expect(newBtn, findsOneWidget);
      await tester.ensureVisible(newBtn);
      await tester.tap(newBtn);
      await settle(tester);

      expect(find.text('Phone Preview'), findsOneWidget);
      expect(find.text('Save draft'), findsOneWidget);
      expect(find.text('Send'), findsOneWidget);

      // Enter title and verify preview updates
      await tester.enterText(
        find.widgetWithText(TextFormField, '').first,
        'Special Offer',
      );
      await tester.pump();
      expect(find.text('Special Offer'), findsWidgets);
    });

    testWidgets('deletes draft announcement with confirmation', (tester) async {
      final backend = withAnnouncements();
      var deletedId = '';
      backend.overrides['DELETE admin/announcements/an_2'] = (req) {
        deletedId = 'an_2';
        return FakeResponse.ok(null);
      };

      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(1920, 1080));
      await open(tester, AdminRoutes.announcements);

      // Find delete button on draft row and scroll to it
      final deleteIcon = find.byIcon(Icons.delete_outline);
      expect(deleteIcon, findsOneWidget);

      await tester.ensureVisible(deleteIcon);
      await tester.pumpAndSettle();
      await tester.tap(deleteIcon);
      await settle(tester);

      expect(find.text('Delete draft announcement'), findsOneWidget);
      final confirmDelete = find.widgetWithText(ElevatedButton, 'Delete');
      await tester.tap(confirmDelete);
      await settle(tester);

      expect(deletedId, 'an_2');
    });

    testWidgets('route announcement disables Save and Send buttons until a route is picked', (tester) async {
      final backend = withAnnouncements();
      backend.overrides['GET routes'] = (_) => FakeResponse.ok(<Object?>[
        <String, Object?>{'id': 'r_1', 'name': 'Hyderabad to Bangalore'},
      ]);

      final app = TestAdmin.signedIn(backend);
      await app.pump(tester, size: const Size(1920, 1080));
      await open(tester, AdminRoutes.announcements);

      final newBtn = find.text('New announcement');
      await tester.ensureVisible(newBtn);
      await tester.tap(newBtn);
      await settle(tester);

      // Select "Customers on a route"
      final audienceDropdown = find.widgetWithText(DropdownButtonFormField<String>, 'All customers');
      await tester.tap(audienceDropdown);
      await settle(tester);
      await tester.tap(find.text('Customers on a route').last);
      await settle(tester);

      // Buttons should be disabled because no route is picked
      final saveDraftBtn = tester.widget<OutlinedButton>(find.widgetWithText(OutlinedButton, 'Save draft'));
      expect(saveDraftBtn.onPressed, isNull);

      final sendBtn = tester.widget<ElevatedButton>(find.widgetWithText(ElevatedButton, 'Send'));
      expect(sendBtn.onPressed, isNull);
    });
  });
}
