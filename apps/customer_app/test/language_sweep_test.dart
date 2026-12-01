// Opens every customer screen in each of the 8 languages on a small phone and
// reads what is actually on screen. For each screen it records:
//  * crashes and layout overflows (text that does not fit),
//  * English words left on screen while an Indian language is chosen,
//  * message keys shown instead of text (for example "navHome").
// A report is written to build/language_sweep/report.json.
import 'dart:convert';
import 'dart:io';

import 'package:customer_app/routing/customer_router.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_localization/shared_localization.dart';

import 'support/test_app.dart';

const languages = ['en', 'hi', 'te', 'kn', 'ta', 'ml', 'mr', 'bn'];

Map<String, String> _arb(String path) =>
    parseArb(File(path).readAsStringSync());

final Map<String, Map<String, String>> _messages = {
  for (final tag in languages)
    tag: {
      ..._arb('../../packages/shared_localization/l10n/app_$tag.arb'),
      ..._arb('l10n/customer_$tag.arb'),
    },
};

final MemoryTranslationSource allLanguages = MemoryTranslationSource(_messages);

/// Every message key, to spot a key shown in place of its text.
final Set<String> _keys = _messages['en']!.keys.toSet();

/// Signed-in screens. Booking ids come from FakeTripsRepository.
const signedInScreens = <String>[
  '/home',
  '/my-trips',
  '/support',
  '/support/contact',
  '/profile',
  '/profile/edit',
  '/profile/notifications',
  '/profile/messages',
  '/language',
  '/notifications',
  '/offers',
  '/account-delete',
  '/terms',
  '/privacy',
  '/about',
  '/search',
  '/search/city?field=from',
  '/search/city?field=to',
  '/search/results?from=Hyderabad&to=Vijayawada&date=2026-12-05',
  '/trip/trip-1',
  '/trip/trip-1/seats',
  '/trip/trip-1/points',
  '/trip/trip-1/passengers',
  '/trip/trip-1/review',
  '/trip/trip-1/payment',
  '/trip/trip-1/hold-expired',
  '/my-trips/bk-1',
  '/my-trips/bk-2',
  '/my-trips/bk-3',
  '/my-trips/bk-4',
  '/my-trips/bk-5',
  '/my-trips/bk-1/cancel',
  '/my-trips/bk-1/track',
  '/my-trips/bk-1/safety',
  '/my-trips/bk-1/share',
  '/my-trips/bk-1/refund',
  '/my-trips/bk-1/rate',
  '/ticket/bk-1',
  '/booking/bk-1/confirmed',
  '/no/such/page',
];

const signedOutScreens = <String>['/login', '/home', '/support', '/profile'];

/// Text that is the same in every language: brands, payment names, codes,
/// units and formats.
final RegExp _allowedLatin = RegExp(
  r'^(Abra|Travels|AC|UPI|GPay|PhonePe|Paytm|BHIM|CVV|SBI|HDFC|ICICI|Axis|'
  r'Kotak|Amazon|Pay|Wallet|PNR|SOS|WhatsApp|SMS|Wi|Fi|CCTV|GST|GSTIN|Visa|'
  r'Mastercard|RuPay|OTP|AI|km|MM|YY|PDF|Razorpay|English|Google|ID|QR|'
  r'Non|AM|PM|hrs?|min)$',
);

/// What a screen shows: visible texts, field labels and hints, tooltips.
List<String> visibleTexts(WidgetTester tester) {
  final out = <String>{};
  void add(String? s) {
    if (s != null && s.trim().isNotEmpty) out.add(s.trim());
  }

  for (final e in find.byType(Text, skipOffstage: true).evaluate()) {
    final w = e.widget as Text;
    add(w.data ?? w.textSpan?.toPlainText());
  }
  for (final e in find.byType(RichText, skipOffstage: true).evaluate()) {
    add((e.widget as RichText).text.toPlainText());
  }
  for (final e in find.byType(InputDecorator, skipOffstage: true).evaluate()) {
    final d = (e.widget as InputDecorator).decoration;
    add(d.labelText);
    add(d.hintText);
    add(d.helperText);
    add(d.errorText);
  }
  for (final e in find.byType(Tooltip, skipOffstage: true).evaluate()) {
    add((e.widget as Tooltip).message);
  }
  return out.toList()..sort();
}

/// English words left in [text]; empty when it is fine.
List<String> latinWords(String text) {
  final words = RegExp(r'[A-Za-z][A-Za-z]+').allMatches(text).map((m) => m[0]!);
  return words.where((w) => !_allowedLatin.hasMatch(w)).toList();
}

class ScreenResult {
  ScreenResult(this.language, this.screen);
  final String language;
  final String screen;
  final List<String> problems = [];
  final List<String> english = [];
  final List<String> keysShown = [];
  List<String> texts = [];

  Map<String, Object?> toJson() => {
    'language': language,
    'screen': screen,
    'problems': problems,
    'englishLeft': english,
    'keysShown': keysShown,
    'texts': texts,
  };
}

Future<void> openScreen(WidgetTester tester, String location) async {
  final router = ProviderScope.containerOf(
    tester.element(find.byType(MaterialApp)),
  ).read(customerRouterProvider);
  router.go(location);
  // Real async work (fake HTTP) needs real time; animations need pumps.
  for (var i = 0; i < 6; i++) {
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 20)),
    );
    await tester.pump(const Duration(milliseconds: 200));
  }
}

ScreenResult inspect(WidgetTester tester, String language, String screen) {
  final r = ScreenResult(language, screen);
  Object? error;
  while ((error = tester.takeException()) != null) {
    r.problems.add(error.toString().split('\n').first);
  }
  r.texts = visibleTexts(tester);
  for (final t in r.texts) {
    if (_keys.contains(t)) r.keysShown.add(t);
    if (language != 'en' && latinWords(t).isNotEmpty) r.english.add(t);
  }
  return r;
}

final List<ScreenResult> results = [];

void main() {
  tearDownAll(() {
    final dir = Directory('build/language_sweep')..createSync(recursive: true);
    File('${dir.path}/report.json').writeAsStringSync(
      const JsonEncoder.withIndent(
        '  ',
      ).convert(results.map((r) => r.toJson()).toList()),
    );
  });

  for (final language in languages) {
    for (final signedIn in [true, false]) {
      final screens = signedIn ? signedInScreens : signedOutScreens;
      testWidgets(
        '[$language] ${signedIn ? 'signed in' : 'guest'}: every screen',
        (tester) async {
          final app = TestApp(
            stored: signedIn ? storedSession : const <String, String>{},
            translations: allLanguages,
            deviceLocales: [Locale(language)],
          );
          await app.pump(tester, size: const Size(360, 740));
          await app.dependencies.localeController.selectLocale(
            Locale(language),
          );
          await tester.pumpAndSettle();
          for (final screen in screens) {
            await openScreen(tester, screen);
            results.add(
              inspect(tester, language, signedIn ? screen : 'guest $screen'),
            );
          }
          // Leave no timers running.
          await openScreen(tester, '/home');
          await tester.pump(const Duration(seconds: 10));
          tester.takeException();
        },
      );
    }
  }

  group('switching language while the app runs', () {
    testWidgets(
      'each choice changes the screen at once and survives a restart',
      (tester) async {
        final app = TestApp(stored: storedSession, translations: allLanguages);
        await app.pump(tester, size: const Size(360, 740));
        String nav(String tag) => _messages[tag]!['navProfile']!;
        String title(String tag) => _messages[tag]!['languageTitle']!;

        expect(find.text(nav('en')), findsWidgets);
        // Through the real Language screen, one language after another.
        for (final tag in [...languages.skip(1), 'en']) {
          await openScreen(tester, '/language');
          final name = {
            'en': 'English',
            'hi': 'हिन्दी',
            'te': 'తెలుగు',
            'kn': 'ಕನ್ನಡ',
            'ta': 'தமிழ்',
            'ml': 'മലയാളം',
            'mr': 'मराठी',
            'bn': 'বাংলা',
          }[tag]!;
          await tester.scrollUntilVisible(find.text(name), 100);
          // Built just below the screen is not on it: bring it fully into view.
          await tester.ensureVisible(find.text(name));
          await tester.pumpAndSettle();
          await tester.tap(find.text(name));
          await tester.pumpAndSettle();
          expect(
            find.text(title(tag)),
            findsWidgets,
            reason: 'Language screen in $tag',
          );
          await openScreen(tester, '/home');
          expect(
            find.text(nav(tag)),
            findsWidgets,
            reason: 'bottom bar in $tag',
          );
          expect(app.dependencies.localeController.languageTag, tag);
        }

        // Choose Telugu, then start the app again with the same device settings.
        await app.dependencies.localeController.selectLocale(
          const Locale('te'),
        );
        await tester.pumpAndSettle();
        await openScreen(tester, '/home');
        await tester.pump(const Duration(seconds: 10));
        final restarted = TestApp(
          stored: storedSession,
          translations: allLanguages,
          devicePreferences: app.preferences,
        );
        await restarted.pump(tester, size: const Size(360, 740));
        expect(restarted.dependencies.localeController.languageTag, 'te');
        expect(find.text(nav('te')), findsWidgets);
        await tester.pump(const Duration(seconds: 10));
      },
    );

    testWidgets('the server is told the chosen language', (tester) async {
      final app = TestApp(stored: storedSession, translations: allLanguages);
      await app.pump(tester, size: const Size(360, 740));
      await app.dependencies.localeController.selectLocale(const Locale('kn'));
      await tester.pumpAndSettle();
      await openScreen(tester, '/my-trips');
      await openScreen(tester, '/support');
      final last = app.adapter.requests.last;
      expect(last.header('Accept-Language'), startsWith('kn'));
      await openScreen(tester, '/home');
      await tester.pump(const Duration(seconds: 10));
    });
  });
}
