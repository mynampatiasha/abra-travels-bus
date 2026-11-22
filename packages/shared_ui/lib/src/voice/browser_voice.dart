import '../abra_assistant_voice.dart';
import 'browser_voice_stub.dart' if (dart.library.js_interop) 'browser_voice_web.dart' as engine;

/// The browser's own speech (Web Speech API: speech recognition for the
/// question, speech synthesis for the answer), or null when this is not a
/// browser or the browser has neither. Chrome and Edge have both; Firefox has
/// only synthesis (then the microphone stays hidden and answers can still be
/// read aloud). The microphone permission is asked by the browser when the
/// person taps the microphone, never before.
AssistantVoice? browserAssistantVoice() => engine.createBrowserVoice();
