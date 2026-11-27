import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

final AbraLocaleConfig _config = AbraLocaleConfig(
  languages: const [SupportedLanguage(Locale('en'), 'English')],
);
final MemoryTranslationSource _translations = MemoryTranslationSource({
  'en': parseArb(
    File('../shared_localization/l10n/app_en.arb').readAsStringSync(),
  ),
});

/// What the clipboard holds in a test (the platform channel is replaced).
String? clipboard;

void watchClipboard(WidgetTester tester) {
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
}

Future<void> pump(WidgetTester tester, Widget child) async {
  watchClipboard(tester);
  await tester.pumpWidget(
    MaterialApp(
      theme: AbraTheme.light(),
      supportedLocales: _config.supportedLocales,
      localizationsDelegates: [
        AbraLocalizationsDelegate(config: _config, source: _translations),
        ...GlobalMaterialLocalizations.delegates,
      ],
      home: Scaffold(body: Center(child: child)),
    ),
  );
  await tester.pumpAndSettle();
}

const _message =
    'Hello Ravi, Abra Travels has invited Sri Balaji & Sons to join: https://portal.abra.test/#/accept-invite?token=a+b/c';
const _encoded =
    'Hello%20Ravi%2C%20Abra%20Travels%20has%20invited%20Sri%20Balaji%20%26%20Sons%20to%20join%3A%20https%3A%2F%2Fportal.abra.test%2F%23%2Faccept-invite%3Ftoken%3Da%2Bb%2Fc';

void main() {
  group('AbraShareLinks', () {
    test('WhatsApp with a number opens that chat, message encoded', () {
      expect(
        AbraShareLinks.whatsApp(_message, phone: '+91 98765 43210').toString(),
        'https://wa.me/919876543210?text=$_encoded',
      );
    });

    test('WhatsApp without a number lets the person choose', () {
      expect(
        AbraShareLinks.whatsApp(_message).toString(),
        'https://wa.me/?text=$_encoded',
      );
      expect(
        AbraShareLinks.whatsApp('Hi', phone: '').toString(),
        'https://wa.me/?text=Hi',
      );
    });

    test('Indian numbers in every usual form become 91 and ten digits', () {
      for (final phone in <String>[
        '9876543210',
        '+919876543210',
        '919876543210',
        '09876543210',
        '98765-43210',
      ]) {
        expect(
          AbraShareLinks.whatsAppNumber(phone),
          '919876543210',
          reason: phone,
        );
      }
      expect(AbraShareLinks.whatsAppNumber(null), isNull);
      expect(AbraShareLinks.whatsAppNumber('123'), isNull);
    });

    test('email: subject and body encoded with %20, address kept', () {
      expect(
        AbraShareLinks.email(
          to: 'ravi@balaji.test',
          subject: 'Your invitation & link',
          body: 'Line one\nLine two',
        ).toString(),
        'mailto:ravi@balaji.test?subject=Your%20invitation%20%26%20link&body=Line%20one%0ALine%20two',
      );
      expect(
        AbraShareLinks.email(subject: 'S', body: 'B').toString(),
        'mailto:?subject=S&body=B',
      );
    });
  });

  group('AbraShareActions', () {
    late List<Uri> opened;
    setUp(() {
      opened = <Uri>[];
      AbraShare.opener = (uri) async {
        opened.add(uri);
        return true;
      };
    });

    testWidgets('Copy puts the text on the clipboard and says so', (
      tester,
    ) async {
      await pump(
        tester,
        const AbraShareActions(
          message: _message,
          copyText: 'https://portal.abra.test/x',
          copyLabel: 'Copy link',
          copiedMessage: 'Link copied',
        ),
      );
      await tester.tap(find.byKey(const Key('share-copy')));
      await tester.pump();
      expect(clipboard, 'https://portal.abra.test/x');
      expect(find.text('Link copied'), findsOneWidget);
    });

    testWidgets('WhatsApp opens the exact address, with and without a number', (
      tester,
    ) async {
      await pump(
        tester,
        const AbraShareActions(message: _message, phone: '9876543210'),
      );
      await tester.tap(find.byKey(const Key('share-whatsapp')));
      await tester.pump();
      expect(
        opened.single.toString(),
        'https://wa.me/919876543210?text=$_encoded',
      );

      opened.clear();
      await pump(tester, const AbraShareActions(message: _message));
      await tester.tap(find.byKey(const Key('share-whatsapp')));
      await tester.pump();
      expect(opened.single.toString(), 'https://wa.me/?text=$_encoded');
      expect(clipboard, isNull);
    });

    testWidgets('Email opens mailto with the subject and the message', (
      tester,
    ) async {
      await pump(
        tester,
        const AbraShareActions(
          message: 'Body & link',
          emailSubject: 'Invitation',
          emailTo: 'ravi@balaji.test',
        ),
      );
      await tester.tap(find.byKey(const Key('share-email')));
      await tester.pump();
      expect(
        opened.single.toString(),
        'mailto:ravi@balaji.test?subject=Invitation&body=Body%20%26%20link',
      );
    });

    testWidgets(
      'when WhatsApp cannot open, the message is copied and the person told',
      (tester) async {
        AbraShare.opener = (uri) async => false;
        await pump(tester, const AbraShareActions(message: _message));
        await tester.tap(find.byKey(const Key('share-whatsapp')));
        await tester.pump();
        expect(clipboard, _message);
        expect(
          find.text(
            'WhatsApp could not open. The message is copied: paste it into a chat.',
          ),
          findsOneWidget,
        );
      },
    );

    testWidgets(
      'when the opener throws or no email app opens, the body is copied',
      (tester) async {
        AbraShare.opener = (uri) async => throw StateError('no app');
        await pump(
          tester,
          const AbraShareActions(message: 'Body', emailSubject: 'S'),
        );
        await tester.tap(find.byKey(const Key('share-email')));
        await tester.pump();
        expect(clipboard, 'Body');
        expect(
          find.text(
            'No email app opened. The message is copied: paste it into an email.',
          ),
          findsOneWidget,
        );
      },
    );

    testWidgets('only the asked-for buttons show; each is 48 px and labelled', (
      tester,
    ) async {
      final semantics = tester.ensureSemantics();
      await pump(
        tester,
        const AbraShareActions(message: 'm', copyText: 'c', emailSubject: 's'),
      );
      for (final name in <String>['copy', 'whatsapp', 'email']) {
        final size = tester.getSize(find.byKey(Key('share-$name')));
        expect(size.height, greaterThanOrEqualTo(48), reason: name);
        expect(size.width, greaterThanOrEqualTo(48), reason: name);
      }
      expect(find.bySemanticsLabel('Send on WhatsApp'), findsOneWidget);
      expect(find.bySemanticsLabel('Send by email'), findsOneWidget);

      await pump(tester, const AbraShareActions(message: 'm', compact: true));
      expect(find.byKey(const Key('share-copy')), findsNothing);
      expect(find.byKey(const Key('share-email')), findsNothing);
      expect(
        tester.getSize(find.byKey(const Key('share-whatsapp'))).height,
        48,
      );
      semantics.dispose();
    });
  });
}
