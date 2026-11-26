import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

final AbraLocaleConfig config = AbraLocaleConfig(
  languages: const [SupportedLanguage(Locale('en'), 'English')],
);

final MemoryTranslationSource translations = MemoryTranslationSource({
  'en': parseArb(
    File('../shared_localization/l10n/app_en.arb').readAsStringSync(),
  ),
});

Future<void> pumpScreen(
  WidgetTester tester,
  Widget child, {
  Size size = const Size(400, 800),
  bool reduceMotion = false,
  double textScale = 1,
  bool settle = true,
}) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = size;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(
    MaterialApp(
      theme: AbraTheme.light(),
      locale: const Locale('en'),
      supportedLocales: config.supportedLocales,
      localizationsDelegates: [
        AbraLocalizationsDelegate(config: config, source: translations),
        ...GlobalMaterialLocalizations.delegates,
      ],
      builder: (context, child) => MediaQuery(
        data: MediaQuery.of(context).copyWith(
          disableAnimations: reduceMotion,
          textScaler: TextScaler.linear(textScale),
        ),
        child: child!,
      ),
      home: child,
    ),
  );
  if (settle) await tester.pumpAndSettle();
}

const steps = <AbraTourStep>[
  AbraTourStep(
    icon: Icons.search,
    accent: AbraTourAccents.sky,
    title: 'First step',
    tagline: 'First tagline',
    description: 'First description.',
    points: <String>['Point 1a', 'Point 1b', 'Point 1c'],
  ),
  AbraTourStep(
    icon: Icons.event_seat,
    accent: AbraTourAccents.mint,
    title: 'Second step',
    tagline: 'Second tagline',
    description: 'Second description.',
    points: <String>['Point 2a', 'Point 2b', 'Point 2c'],
  ),
  AbraTourStep(
    icon: Icons.near_me,
    accent: AbraTourAccents.amber,
    title: 'Third step',
    tagline: 'Third tagline',
    description: 'Third description.',
    points: <String>['Point 3a', 'Point 3b', 'Point 3c'],
  ),
];

class Calls {
  int signIn = 0;
  int skip = 0;
  int browse = 0;
}

AbraWelcomeFlow flow(Calls calls, {bool withSkip = true, bool browse = false}) =>
    AbraWelcomeFlow(
      appName: 'Abra Travels',
      caption: 'Test app',
      headline: const <String>['Line one', 'Line two', 'Line three'],
      supporting: 'One supporting line.',
      steps: steps,
      onSignIn: () => calls.signIn++,
      onSkip: withSkip ? () => calls.skip++ : null,
      browseLabel: browse ? 'Look around first' : null,
      onBrowse: browse ? () => calls.browse++ : null,
    );

void main() {
  group('welcome page', () {
    testWidgets('shows the headline, the line and the two buttons', (
      tester,
    ) async {
      final calls = Calls();
      await pumpScreen(tester, flow(calls));

      expect(find.text('Line one\nLine two\nLine three'), findsOneWidget);
      expect(find.text('One supporting line.'), findsOneWidget);
      expect(find.text('Take the tour'), findsOneWidget);
      expect(find.text('Sign in'), findsOneWidget);
      // The phone layout has no list of steps.
      expect(find.text('What you can do'), findsNothing);

      await tester.tap(find.text('Sign in'));
      expect(calls.signIn, 1);
    });

    testWidgets('is in two columns on a wide screen, and each step listed '
        'there opens the tour at that step', (tester) async {
      final calls = Calls();
      await pumpScreen(tester, flow(calls), size: const Size(1280, 800));

      expect(find.text('What you can do'), findsOneWidget);
      expect(find.text('Second step'), findsOneWidget);
      await tester.tap(find.text('Second step'));
      await tester.pumpAndSettle();
      expect(find.text('Step 2 of 3'), findsOneWidget);
      expect(find.text('Second description.'), findsOneWidget);
    });

    testWidgets('offers the optional third action only when given', (
      tester,
    ) async {
      final calls = Calls();
      await pumpScreen(tester, flow(calls, browse: true));
      await tester.tap(find.text('Look around first'));
      expect(calls.browse, 1);
    });
  });

  group('tour', () {
    testWidgets('Next and Back move between the steps; Back on the first '
        'step returns to the welcome page', (tester) async {
      final calls = Calls();
      await pumpScreen(tester, flow(calls));

      await tester.tap(find.text('Take the tour'));
      await tester.pumpAndSettle();
      expect(find.text('Step 1 of 3'), findsOneWidget);
      expect(find.text('First step'), findsOneWidget);
      expect(find.text('First tagline'), findsOneWidget);
      for (final point in ['Point 1a', 'Point 1b', 'Point 1c']) {
        expect(find.text(point), findsOneWidget);
      }

      await tester.tap(find.text('Next'));
      await tester.pumpAndSettle();
      expect(find.text('Step 2 of 3'), findsOneWidget);
      expect(find.text('Second step'), findsOneWidget);
      expect(find.text('First step'), findsNothing);

      await tester.tap(find.text('Back'));
      await tester.pumpAndSettle();
      expect(find.text('First step'), findsOneWidget);

      await tester.tap(find.text('Back'));
      await tester.pumpAndSettle();
      expect(find.text('Take the tour'), findsOneWidget);
      expect(calls.signIn, 0);
    });

    testWidgets('the last step signs in', (tester) async {
      final calls = Calls();
      await pumpScreen(tester, flow(calls));
      await tester.tap(find.text('Take the tour'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Next'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Next'));
      await tester.pumpAndSettle();

      expect(find.text('Third step'), findsOneWidget);
      expect(find.text('Next'), findsNothing);
      await tester.tap(find.text('Sign in'));
      expect(calls.signIn, 1);
    });

    testWidgets('Skip calls the app; without its own Skip it signs in', (
      tester,
    ) async {
      final calls = Calls();
      await pumpScreen(tester, flow(calls));
      await tester.tap(find.text('Take the tour'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Skip'));
      expect(calls.skip, 1);
      expect(calls.signIn, 0);

      final other = Calls();
      await pumpScreen(tester, const SizedBox());
      await pumpScreen(tester, flow(other, withSkip: false));
      await tester.tap(find.text('Take the tour'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Skip'));
      expect(other.signIn, 1);
    });

    testWidgets('screen readers hear which step is shown', (tester) async {
      final semantics = tester.ensureSemantics();
      await pumpScreen(tester, flow(Calls()));
      await tester.tap(find.text('Take the tour'));
      await tester.pumpAndSettle();
      expect(
        find.bySemanticsLabel('Step 1 of 3'),
        findsOneWidget,
      );
      semantics.dispose();
    });
  });

  group('accessibility', () {
    testWidgets('buttons are at least 48 pixels and labelled', (tester) async {
      final semantics = tester.ensureSemantics();
      await pumpScreen(tester, flow(Calls()));
      await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
      await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
      await tester.tap(find.text('Take the tour'));
      await tester.pumpAndSettle();
      await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
      await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
      semantics.dispose();
    });

    testWidgets('large text fits small phones and wide screens', (
      tester,
    ) async {
      for (final size in const [Size(320, 568), Size(1366, 768)]) {
        await pumpScreen(tester, const SizedBox());
        await pumpScreen(tester, flow(Calls()), size: size, textScale: 2);
        expect(tester.takeException(), isNull, reason: 'welcome at $size');
        await tester.ensureVisible(find.text('Take the tour'));
        await tester.tap(find.text('Take the tour'));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull, reason: 'tour at $size');
      }
    });

    testWidgets('with reduced motion nothing moves: the page and each step '
        'are complete on the first frame', (tester) async {
      await pumpScreen(tester, flow(Calls()), reduceMotion: true);
      expect(find.text('Take the tour'), findsOneWidget);

      await tester.tap(find.text('Take the tour'));
      // One frame shows the step; nothing is left to animate after it.
      expect(await tester.pumpAndSettle(), lessThanOrEqualTo(2));
      expect(find.text('First step'), findsOneWidget);
      expect(find.text('Take the tour'), findsNothing);

      // With motion, the same change animates over many frames.
      await pumpScreen(tester, const SizedBox());
      await pumpScreen(tester, flow(Calls()));
      await tester.tap(find.text('Take the tour'));
      expect(await tester.pumpAndSettle(), greaterThan(2));
    });
  });

  group('welcome back', () {
    const stats = <AbraWelcomeStat>[
      AbraWelcomeStat(label: 'Trips today', value: 3, icon: Icons.route),
      AbraWelcomeStat(label: 'Passengers', value: 1250, icon: Icons.people),
    ];

    testWidgets('greets the person by name and shows their numbers, then '
        'closes by itself', (tester) async {
      var done = 0;
      await pumpScreen(
        tester,
        AbraWelcomeBackSplash(
          name: 'Ravi',
          loadStats: (_) async => stats,
          onDone: () => done++,
        ),
        settle: false,
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 500));

      expect(find.text('Welcome back, Ravi'), findsOneWidget);
      expect(find.text('3'), findsOneWidget);
      expect(find.text('Trips today'), findsOneWidget);
      // Numbers are written for the language: 1,250.
      expect(find.text('1,250'), findsOneWidget);
      expect(done, 0);

      await tester.pump(AbraWelcomeBackSplash.defaultDuration);
      expect(done, 1);
    });

    testWidgets('a number that cannot be read is left out', (tester) async {
      await pumpScreen(
        tester,
        AbraWelcomeBackSplash(
          name: '',
          loadStats: (_) async => throw StateError('offline'),
          onDone: () {},
        ),
      );
      expect(find.text('Welcome back'), findsOneWidget);
      expect(find.text('Here is where things stand'), findsNothing);
      expect(find.byIcon(Icons.route), findsNothing);
    });

    testWidgets('shows at most three numbers', (tester) async {
      await pumpScreen(
        tester,
        AbraWelcomeBackSplash(
          loadStats: (_) async => <AbraWelcomeStat>[
            for (var i = 1; i <= 5; i++)
              AbraWelcomeStat(label: 'Number $i', value: i, icon: Icons.star),
          ],
          onDone: () {},
        ),
      );
      expect(find.byIcon(Icons.star), findsNWidgets(3));
      expect(find.text('Number 4'), findsNothing);
    });

    testWidgets('Continue closes it at once', (tester) async {
      var done = 0;
      await pumpScreen(
        tester,
        AbraWelcomeBackSplash(loadStats: (_) async => stats, onDone: () => done++),
        settle: false,
      );
      await tester.pump();
      await tester.tap(find.text('Continue'));
      expect(done, 1);
      await tester.pumpAndSettle();
      // Never twice, even when its time then runs out.
      expect(done, 1);
    });

    testWidgets('the host lays it over the app while asked, then removes it',
        (tester) async {
      final controller = AbraWelcomeBackController();
      addTearDown(controller.dispose);
      await pumpScreen(
        tester,
        AbraWelcomeBackHost(
          controller: controller,
          child: const Scaffold(body: Text('The app')),
        ),
      );
      expect(find.text('Welcome back, Ravi'), findsNothing);

      controller.show(name: 'Ravi', loadStats: (_) async => stats);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 500));
      expect(controller.isShowing, isTrue);
      expect(find.text('Welcome back, Ravi'), findsOneWidget);
      expect(find.text('Passengers'), findsOneWidget);

      await tester.pumpAndSettle();
      expect(controller.isShowing, isFalse);
      expect(find.text('Welcome back, Ravi'), findsNothing);
      expect(find.text('The app'), findsOneWidget);
    });
  });
}
