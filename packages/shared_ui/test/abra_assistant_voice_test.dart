import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_ui/shared_ui.dart';

import 'abra_assistant_test.dart' show ScriptedBackend;
import 'fake_voice.dart';

Future<void> pumpVoice(
  WidgetTester tester,
  ScriptedBackend backend,
  FakeVoice voice, {
  bool speakReplies = false,
  bool sendAtOnce = false,
  String language = 'hi',
  ValueChanged<bool>? onSpeak,
}) async {
  await tester.pumpWidget(
    MaterialApp(
      home: Scaffold(
        body: AbraAssistantPanel(
          backend: backend,
          language: language,
          voice: voice,
          speakReplies: speakReplies,
          sendVoiceAtOnce: sendAtOnce,
          onSpeakRepliesChanged: onSpeak,
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('the microphone puts what was heard in the box to check; Send uses the same pipeline', (tester) async {
    final backend = ScriptedBackend();
    final voice = FakeVoice(hearings: <VoiceHearing>[const VoiceHearing.heard('मेरी बस कहाँ है?')]);
    await pumpVoice(tester, backend, voice);
    final mic = tester.getSize(find.byKey(const Key('assistant-mic')));
    expect(mic.width, greaterThanOrEqualTo(56)); // large
    await tester.tap(find.byKey(const Key('assistant-mic')));
    await tester.pumpAndSettle();
    expect(voice.locales, <String>['hi-IN']); // the person's language
    expect(find.text('Heard: मेरी बस कहाँ है?'), findsOneWidget);
    expect(backend.calls, isEmpty); // not sent before the person sees it
    await tester.enterText(find.byKey(const Key('assistant-input')), 'मेरी बस कहाँ है? PNR ABR1234567');
    await tester.tap(find.byTooltip('Send'));
    await tester.pumpAndSettle();
    expect(backend.calls, <String>['ask:मेरी बस कहाँ है? PNR ABR1234567:hi']);
    expect(voice.spoken, isEmpty); // "Speak replies" is off by default
  });

  testWidgets('a problem (microphone not allowed, no recogniser) is said plainly', (tester) async {
    final voice = FakeVoice(
      hearings: <VoiceHearing>[const VoiceHearing.problem('Allow the microphone in Settings to speak your question.')],
    );
    await pumpVoice(tester, ScriptedBackend(), voice);
    await tester.tap(find.byKey(const Key('assistant-mic')));
    await tester.pumpAndSettle();
    expect(find.text('Allow the microphone in Settings to speak your question.'), findsOneWidget);
  });

  testWidgets('"Speak replies" reads answers and proposals aloud; the speaker button reads one', (tester) async {
    final backend = ScriptedBackend()
      ..answer = (_) => const AssistantReply(
        text: 'I can cancel seat 1.',
        turnId: 't9',
        proposals: <AssistantProposal>[AssistantProposal(id: 'p1', description: 'Cancel seat 1 of ABR1234567')],
      );
    final voice = FakeVoice();
    final remembered = <bool>[];
    await pumpVoice(tester, backend, voice, language: 'te', onSpeak: remembered.add);
    await tester.tap(find.byKey(const Key('assistant-speak-replies')));
    await tester.pumpAndSettle();
    expect(remembered, <bool>[true]);
    await tester.enterText(find.byKey(const Key('assistant-input')), 'cancel seat 1');
    await tester.tap(find.byTooltip('Send'));
    await tester.pumpAndSettle();
    expect(voice.spoken.single, 'I can cancel seat 1. Cancel seat 1 of ABR1234567. Nothing changes until you confirm.');
    expect(voice.locales.last, 'te-IN');
    // Read aloud is not Confirm: nothing was confirmed
    expect(backend.calls.where((c) => c.startsWith('confirm')), isEmpty);
    await tester.tap(find.byTooltip('Read aloud'));
    await tester.pumpAndSettle();
    expect(voice.spoken, hasLength(2));
  });

  testWidgets('a spoken "confirm" never makes the change: the on-screen Confirm does', (tester) async {
    final backend = ScriptedBackend()
      ..answer = (_) => const AssistantReply(
        text: 'Please confirm.',
        proposals: <AssistantProposal>[AssistantProposal(id: 'p1', description: 'Report a 30-minute delay')],
      );
    final voice = FakeVoice(
      hearings: <VoiceHearing>[const VoiceHearing.heard('report 30 min delay, traffic'), const VoiceHearing.heard('confirm')],
    );
    await pumpVoice(tester, backend, voice, sendAtOnce: true, language: 'en');
    await tester.tap(find.byKey(const Key('assistant-mic')));
    await tester.pumpAndSettle();
    expect(backend.calls, <String>['ask:report 30 min delay, traffic:en']); // the driver app sends at once
    await tester.tap(find.byKey(const Key('assistant-mic')));
    await tester.pumpAndSettle();
    expect(find.text('To make the change, tap Confirm on the screen.'), findsOneWidget);
    expect(backend.calls.where((c) => c.startsWith('confirm')), isEmpty);
    await tester.tap(find.text('Confirm'));
    await tester.pumpAndSettle();
    expect(backend.calls.last, 'confirm:p1');
  });

  testWidgets('hands-free: listens, the answer is spoken, then it listens again until stopped', (tester) async {
    final backend = ScriptedBackend();
    final voice = FakeVoice(
      hearings: <VoiceHearing>[const VoiceHearing.heard('next stop'), const VoiceHearing.heard('who has not checked in')],
    );
    await pumpVoice(tester, backend, voice, language: 'en');
    await tester.tap(find.byKey(const Key('assistant-hands-free')));
    await tester.pumpAndSettle();
    expect(backend.calls, <String>['ask:next stop:en', 'ask:who has not checked in:en']);
    expect(voice.spoken, <String>['Answer to next stop', 'Answer to who has not checked in']);
    // The third listen heard nothing: hands-free stopped by itself
    expect(find.text('Nothing was heard.'), findsOneWidget);
  });

  testWidgets('words of danger, typed or spoken in any of the 8 languages, show the SOS line at once', (tester) async {
    final backend = ScriptedBackend();
    await pumpVoice(tester, backend, FakeVoice(), language: 'te');
    expect(find.byKey(const Key('assistant-emergency')), findsNothing);
    await tester.enterText(find.byKey(const Key('assistant-input')), 'దయచేసి సహాయం చేయండి');
    await tester.pump();
    expect(find.byKey(const Key('assistant-emergency')), findsOneWidget);
    expect(find.textContaining('SOS button'), findsOneWidget);
    expect(backend.calls, isEmpty); // nothing is raised or sent by itself
    for (final phrase in <String>['help me please', 'मुझे बचाओ', 'ಸಹಾಯ ಬೇಕು', 'உதவி', 'എന്നെ രക്ഷിക്കൂ', 'मला वाचवा', 'আমাকে বাঁচাও']) {
      expect(looksLikeEmergency(phrase), isTrue, reason: phrase);
    }
    expect(looksLikeEmergency('where is my bus'), isFalse);
  });

  testWidgets('without a speech engine there are no voice buttons', (tester) async {
    await pumpVoice(tester, ScriptedBackend(), FakeVoice(canListen: false, canSpeak: false));
    expect(find.byKey(const Key('assistant-mic')), findsNothing);
    expect(find.byKey(const Key('assistant-speak-replies')), findsNothing);
  });

  test('speech locales of the 8 languages', () {
    expect(speechLocaleOf('kn'), 'kn-IN');
    expect(speechLocaleOf('bn_IN'), 'bn-IN');
    expect(speechLocaleOf(null), 'en-IN');
  });
}
