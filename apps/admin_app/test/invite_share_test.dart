import 'package:admin_app/routing/admin_routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_ui/shared_ui.dart';

import 'support/test_admin.dart';

Finder formField(String label) => find.widgetWithText(TextFormField, label);
Finder button(String label) => find.widgetWithText(AbraButton, label);

Future<void> tapOn(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder);
  await settle(tester);
}

const _link = 'http://localhost:5001/accept-invite?token=TESTTOKEN';
const _phoneLabel = "Owner's mobile number (optional, for example 9876543210)";

/// The prefilled message for Anita Rao of Alpha Lines, URL-encoded by hand.
const _encodedMessage =
    'Hello%20Anita%20Rao%2C%20Abra%20Travels%20has%20invited%20Alpha%20Lines%20'
    'to%20join%20as%20a%20bus%20operator.%20Open%20this%20link%20to%20set%20'
    'your%20password%20and%20get%20started%3A%20http%3A%2F%2Flocalhost%3A5001'
    '%2Faccept-invite%3Ftoken%3DTESTTOKEN';

void main() {
  late List<Uri> opened;
  late String? clipboard;
  late bool opens;

  setUp(() {
    opened = <Uri>[];
    opens = true;
    AbraShare.opener = (uri) async {
      opened.add(uri);
      return opens;
    };
  });

  Future<TestAdmin> openInvitations(
    WidgetTester tester,
    FakeBackend backend,
  ) async {
    clipboard = null;
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      SystemChannels.platform,
      (call) async {
        if (call.method == 'Clipboard.setData') {
          clipboard =
              (call.arguments as Map<Object?, Object?>)['text'] as String?;
        }
        return null;
      },
    );
    final app = TestAdmin.signedIn(backend);
    await app.pump(tester);
    await open(tester, AdminRoutes.invitations);
    return app;
  }

  Future<void> invite(WidgetTester tester, {String? phone}) async {
    await tapOn(tester, button('Add'));
    await tester.enterText(formField('Company name'), 'Alpha Lines');
    await tester.enterText(formField("Owner's name"), 'Anita Rao');
    await tester.enterText(formField("Owner's email"), 'anita@alpha.test');
    if (phone != null) await tester.enterText(formField(_phoneLabel), phone);
    await tapOn(tester, button('Save'));
  }

  group('operator invitation sharing', () {
    testWidgets('with a mobile number: WhatsApp opens that chat with the message', (
      tester,
    ) async {
      final app = await openInvitations(tester, FakeBackend(Persona.superAdmin));
      await invite(tester, phone: '9876543210');

      final body =
          app.requestsTo('onboarding/invitations', 'POST').single.body as Map;
      expect(body['phone'], '9876543210');
      expect(find.text(_link), findsOneWidget);
      expect(
        find.text(
          'Whoever has this link can set the password. Share it only with the owner.',
        ),
        findsOneWidget,
      );

      await tapOn(tester, find.byKey(const Key('invite-whatsapp')));
      expect(
        opened.single.toString(),
        'https://wa.me/919876543210?text=$_encodedMessage',
      );
    });

    testWidgets('without a number: WhatsApp opens and the admin picks the chat', (
      tester,
    ) async {
      await openInvitations(tester, FakeBackend(Persona.superAdmin));
      await invite(tester);
      expect(
        find.text(
          "No mobile number saved: WhatsApp opens and you choose the owner's chat.",
        ),
        findsOneWidget,
      );
      await tapOn(tester, find.byKey(const Key('invite-whatsapp')));
      expect(opened.single.toString(), 'https://wa.me/?text=$_encodedMessage');
    });

    testWidgets('Copy link puts the link on the clipboard', (tester) async {
      await openInvitations(tester, FakeBackend(Persona.superAdmin));
      await invite(tester);
      await tapOn(tester, find.byKey(const Key('invite-copy')));
      expect(clipboard, _link);
      expect(find.text('Link copied'), findsOneWidget);
    });

    testWidgets('Email opens the admin email app, addressed, with subject and message', (
      tester,
    ) async {
      await openInvitations(tester, FakeBackend(Persona.superAdmin));
      await invite(tester);
      await tapOn(tester, find.byKey(const Key('invite-email')));
      expect(
        opened.single.toString(),
        'mailto:anita@alpha.test'
        '?subject=Your%20Abra%20Travels%20invitation%20for%20Alpha%20Lines'
        '&body=$_encodedMessage',
      );
    });

    testWidgets('when WhatsApp cannot open, the message is copied instead', (
      tester,
    ) async {
      opens = false;
      await openInvitations(tester, FakeBackend(Persona.superAdmin));
      await invite(tester);
      await tapOn(tester, find.byKey(const Key('invite-whatsapp')));
      expect(clipboard, Uri.decodeComponent(_encodedMessage));
      expect(
        find.text(
          'WhatsApp could not open. The message is copied: paste it into a chat.',
        ),
        findsOneWidget,
      );
    });

    testWidgets('a wrong mobile number is refused before anything is sent', (
      tester,
    ) async {
      final app = await openInvitations(tester, FakeBackend(Persona.superAdmin));
      await invite(tester, phone: '12345');
      expect(find.text('Enter a valid mobile number.'), findsOneWidget);
      expect(app.requestsTo('onboarding/invitations', 'POST'), isEmpty);
    });

    testWidgets('Share link on a row makes a fresh link and shows it to share', (
      tester,
    ) async {
      final backend = FakeBackend(Persona.superAdmin);
      final invitation = backend.add('invitations', <String, Object?>{
        'companyName': 'Alpha Lines',
        'ownerName': 'Anita Rao',
        'email': 'anita@alpha.test',
        'phone': '+919876543210',
        'status': 'PENDING',
        'expired': false,
        'emailStatus': 'SENT',
        'expiresAt': '2026-10-14T10:00:00.000Z',
        'createdAt': '2026-10-07T10:00:00.000Z',
      });
      backend.overrides['POST onboarding/invitations/${invitation['id']}/resend'] =
          (_) => FakeResponse.ok(<String, Object?>{
            ...invitation,
            'inviteUrl': _link,
          });
      final app = await openInvitations(tester, backend);

      await tapOn(tester, find.byTooltip('Share link'));
      expect(find.text('Make a new link to share?'), findsOneWidget);
      await tapOn(tester, find.widgetWithText(FilledButton, 'Make new link'));
      expect(
        app
            .requestsTo(
              'onboarding/invitations/${invitation['id']}/resend',
              'POST',
            )
            .length,
        1,
      );
      expect(find.text(_link), findsOneWidget);
      await tapOn(tester, find.byKey(const Key('invite-whatsapp')));
      expect(
        opened.single.toString(),
        'https://wa.me/919876543210?text=$_encodedMessage',
      );
    });
  });
}
