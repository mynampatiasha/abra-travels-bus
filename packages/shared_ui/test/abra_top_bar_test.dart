import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

final AbraLocaleConfig _config = AbraLocaleConfig(
  languages: const [
    SupportedLanguage(Locale('en'), 'English'),
    SupportedLanguage(Locale('hi'), 'हिन्दी'),
  ],
);

final MemoryTranslationSource _translations = MemoryTranslationSource({
  'en': parseArb(
    File('../shared_localization/l10n/app_en.arb').readAsStringSync(),
  ),
  'hi': parseArb(
    File('../shared_localization/l10n/app_hi.arb').readAsStringSync(),
  ),
});

AbraLocalizationsDelegate get _delegate =>
    AbraLocalizationsDelegate(config: _config, source: _translations);

Future<void> _pumpBar(
  WidgetTester tester,
  Widget appBar, {
  Locale locale = const Locale('en'),
}) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = const Size(400, 800);
  addTearDown(tester.view.reset);
  await tester.pumpWidget(
    MaterialApp(
      theme: AbraTheme.light(),
      locale: locale,
      supportedLocales: _config.supportedLocales,
      localizationsDelegates: [
        _delegate,
        ...GlobalMaterialLocalizations.delegates,
      ],
      home: Scaffold(
        appBar: appBar as PreferredSizeWidget,
        body: const SizedBox.expand(),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  group('AbraTopBar', () {
    testWidgets('shows title exactly once and subtitle when provided', (
      tester,
    ) async {
      await _pumpBar(
        tester,
        const AbraTopBar(
          title: 'My Bookings',
          subtitle: 'Active tickets',
        ),
      );

      expect(find.text('My Bookings'), findsOneWidget);
      expect(find.text('Active tickets'), findsOneWidget);

      final text = tester.widget<Text>(find.text('My Bookings'));
      expect(text.style?.color, AbraColors.white);
      expect(text.style?.fontSize, 20);
      expect(text.style?.fontWeight, FontWeight.w600);
    });

    testWidgets('title shown only once without subtitle', (tester) async {
      await _pumpBar(
        tester,
        const AbraTopBar(
          title: 'Payment Details',
        ),
      );

      expect(find.text('Payment Details'), findsOneWidget);
    });

    testWidgets('refresh icon shown only when onRefresh is given and tap calls it', (
      tester,
    ) async {
      var refreshed = false;
      await _pumpBar(
        tester,
        AbraTopBar(
          title: 'Trips',
          onRefresh: () => refreshed = true,
        ),
      );

      final refreshIcon = find.byIcon(Icons.refresh);
      expect(refreshIcon, findsOneWidget);

      final iconWidget = tester.widget<Icon>(refreshIcon);
      expect(iconWidget.size, 22);
      expect(iconWidget.color, AbraColors.white);

      final iconButton = tester.widget<IconButton>(find.byType(IconButton));
      expect(iconButton.tooltip, 'Refresh');

      await tester.tap(refreshIcon);
      expect(refreshed, isTrue);
    });

    testWidgets('no refresh icon when onRefresh is null', (tester) async {
      await _pumpBar(
        tester,
        const AbraTopBar(
          title: 'Settings',
        ),
      );

      expect(find.byIcon(Icons.refresh), findsNothing);
    });

    testWidgets('translates refresh tooltip in active locale', (tester) async {
      await _pumpBar(
        tester,
        AbraTopBar(
          title: 'यात्राएं',
          onRefresh: () {},
        ),
        locale: const Locale('hi'),
      );

      final iconButton = tester.widget<IconButton>(find.byType(IconButton));
      expect(iconButton.tooltip, 'रीफ़्रेश करें');
    });

    testWidgets('renders custom actions alongside onRefresh', (tester) async {
      await _pumpBar(
        tester,
        AbraTopBar(
          title: 'Notifications',
          actions: const [
            Icon(Icons.filter_list, key: Key('filter-action')),
          ],
          onRefresh: () {},
        ),
      );

      expect(find.byKey(const Key('filter-action')), findsOneWidget);
      expect(find.byIcon(Icons.refresh), findsOneWidget);
    });
  });

  group('AbraHomeTopBar', () {
    testWidgets('renders app name in bold white and logo in rounded box', (
      tester,
    ) async {
      await _pumpBar(
        tester,
        const AbraHomeTopBar(
          appName: 'Abra Fleet',
          actions: [
            Icon(Icons.notifications_outlined, key: Key('bell')),
          ],
        ),
      );

      expect(find.text('Abra Fleet'), findsOneWidget);
      final text = tester.widget<Text>(find.text('Abra Fleet'));
      expect(text.style?.color, AbraColors.white);
      expect(text.style?.fontWeight, FontWeight.bold);

      expect(find.byKey(const Key('bell')), findsOneWidget);
      expect(find.byType(Image), findsOneWidget);

      final image = tester.widget<Image>(find.byType(Image));
      expect(image.image, isA<AssetImage>());
      final assetImage = image.image as AssetImage;
      expect(assetImage.assetName, AbraLogo.assetName);
      expect(assetImage.package, 'shared_ui');
    });

    testWidgets('custom logo widget can be supplied', (tester) async {
      await _pumpBar(
        tester,
        const AbraHomeTopBar(
          appName: 'Abra Driver',
          logo: Icon(Icons.airport_shuttle, key: Key('custom-logo')),
        ),
      );

      expect(find.byKey(const Key('custom-logo')), findsOneWidget);
      expect(find.text('Abra Driver'), findsOneWidget);
    });
  });
}
