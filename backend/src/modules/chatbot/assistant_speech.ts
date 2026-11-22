import { Injectable } from '@nestjs/common';
import { ApiException } from '../../common/errors/api-exception';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { IntegrationSettingsStore } from '../system-settings/integrations_admin_manage.service';
import { LANGUAGES } from './assistant_chat.service';

/*
 * Speech on the server, for an app whose phone or browser has no recogniser or voice: speech to
 * text for a spoken question and text to speech for an answer, behind a provider interface. It is
 * off unless the administrator picks a speech provider in Settings > Integrations > AI assistant
 * ("speechProvider"); no provider is built in yet (a key and a provider are owner steps). The
 * audio is handled for this one request in memory and never stored or logged; only the
 * recognised text goes on, through the same chat as a typed question (the app sends it).
 */

export interface SpeechProvider {
  /** The value of the "speechProvider" setting. */
  readonly key: string;
  transcribe(input: {
    audio: Buffer;
    mimeType: string;
    locale: string;
    apiKey?: string;
  }): Promise<string>;
  synthesize(input: {
    text: string;
    locale: string;
    apiKey?: string;
  }): Promise<{ audio: Buffer; mimeType: string }>;
}

export const SPEECH_AUDIO_TYPES = [
  'audio/webm',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'audio/mp4',
] as const;
/** About 45 seconds of compressed speech, inside the 1 MB request limit once base64-encoded. */
export const MAX_SPEECH_BYTES = 700_000;
const SPEECH_PER_MINUTE = 20;

const LOCALES: Readonly<Record<string, string>> = {
  en: 'en-IN',
  hi: 'hi-IN',
  te: 'te-IN',
  kn: 'kn-IN',
  ta: 'ta-IN',
  ml: 'ml-IN',
  mr: 'mr-IN',
  bn: 'bn-IN',
};

@Injectable()
export class AssistantSpeechService {
  private readonly providers = new Map<string, SpeechProvider>();

  constructor(
    private readonly settings: IntegrationSettingsStore,
    private readonly rateLimiter: RateLimiterService,
  ) {}

  /** A speech provider for the administrator to choose (added with its own integration). */
  register(provider: SpeechProvider): void {
    this.providers.set(provider.key, provider);
  }

  private async provider(
    actor: AuthenticatedUserActor,
  ): Promise<{ provider: SpeechProvider; apiKey?: string }> {
    const effective = await this.settings.effective('assistant');
    const key = effective.values.speechProvider;
    const provider = key && key !== 'none' ? this.providers.get(key) : undefined;
    if (!effective.enabled || !provider) {
      throw new ApiException(
        'SERVICE_UNAVAILABLE',
        'Speech on the server is not set up. Use the voice of your phone or browser, or type.',
      );
    }
    // The same per-person limit as questions
    const limit = await this.rateLimiter.hit(
      this.rateLimiter.key('assistant', 'speech', actor.userId),
      SPEECH_PER_MINUTE,
      60,
    );
    if (!limit.allowed) {
      throw new ApiException(
        'RATE_LIMITED',
        'You are speaking too fast. Wait a moment and try again.',
        {
          retryAfterSeconds: limit.retryAfterSeconds,
        },
      );
    }
    return {
      provider,
      ...(effective.values.speechApiKey ? { apiKey: effective.values.speechApiKey } : {}),
    };
  }

  localeOf(language: string | undefined): string {
    return LOCALES[language && LANGUAGES[language] ? language : 'en'] ?? 'en-IN';
  }

  async transcribe(
    actor: AuthenticatedUserActor,
    input: { audioBase64: string; mimeType: string; language?: string | undefined },
  ): Promise<{ text: string }> {
    const audio = Buffer.from(input.audioBase64, 'base64');
    if (audio.length === 0 || audio.length > MAX_SPEECH_BYTES)
      throw new ApiException(
        'VALIDATION_FAILED',
        'The recording is empty or too long (about 45 seconds at most).',
      );
    const { provider, apiKey } = await this.provider(actor);
    let text: string;
    try {
      text = await provider.transcribe({
        audio,
        mimeType: input.mimeType,
        locale: this.localeOf(input.language),
        ...(apiKey ? { apiKey } : {}),
      });
    } catch {
      throw new ApiException(
        'SERVICE_UNAVAILABLE',
        'The speech service could not understand it. Please try again or type.',
      );
    } finally {
      audio.fill(0); // nothing of the recording stays in memory longer than needed
    }
    return { text: text.trim().slice(0, 2000) };
  }

  async synthesize(
    actor: AuthenticatedUserActor,
    input: { text: string; language?: string | undefined },
  ): Promise<{ audioBase64: string; mimeType: string }> {
    const { provider, apiKey } = await this.provider(actor);
    try {
      const spoken = await provider.synthesize({
        text: input.text.slice(0, 2000),
        locale: this.localeOf(input.language),
        ...(apiKey ? { apiKey } : {}),
      });
      return { audioBase64: spoken.audio.toString('base64'), mimeType: spoken.mimeType };
    } catch {
      throw new ApiException(
        'SERVICE_UNAVAILABLE',
        'The speech service could not read it aloud. Please try again.',
      );
    }
  }
}
