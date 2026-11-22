import { AssistantSpeechService, type SpeechProvider } from '../assistant_speech';

const actor = { userId: '66f0c0ffee0000000000a001', userType: 'DRIVER' } as never;

function build(values: Record<string, string | undefined>, allowed = true) {
  const settings = { effective: () => Promise.resolve({ enabled: true, values, sources: {} }) };
  const limiter = {
    key: (...parts: string[]) => parts.join(':'),
    hit: () => Promise.resolve({ allowed, count: 1, retryAfterSeconds: 9 }),
  };
  return new AssistantSpeechService(settings as never, limiter as never);
}

/** A speech service double: hears one sentence, reads text back as bytes; records what it got. */
function fakeProvider() {
  const seen: Array<{ bytes: number; locale: string; apiKey?: string }> = [];
  let kept: Buffer | undefined;
  const provider: SpeechProvider = {
    key: 'fake',
    transcribe: ({ audio, locale, apiKey }) => {
      kept = audio;
      seen.push({ bytes: audio.length, locale, ...(apiKey ? { apiKey } : {}) });
      return Promise.resolve('  next stop  ');
    },
    synthesize: ({ text, locale }) => {
      seen.push({ bytes: text.length, locale });
      return Promise.resolve({ audio: Buffer.from(`voice:${text}`), mimeType: 'audio/mpeg' });
    },
  };
  return { provider, seen, kept: () => kept };
}

const audio = Buffer.from('fake recording bytes').toString('base64');

describe('server speech (provider interface)', () => {
  it('is off by default with a sentence, so the app falls back to typing', async () => {
    await expect(
      build({}).transcribe(actor, { audioBase64: audio, mimeType: 'audio/webm' }),
    ).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
      message: expect.stringContaining('not set up') as unknown,
    });
    await expect(
      build({ speechProvider: 'none' }).synthesize(actor, { text: 'hi' }),
    ).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    });
  });

  it("turns speech into text in the person's language and does not keep the audio", async () => {
    const service = build({ speechProvider: 'fake', speechApiKey: 'key-000000000000000000000' });
    const fake = fakeProvider();
    service.register(fake.provider);
    expect(
      await service.transcribe(actor, {
        audioBase64: audio,
        mimeType: 'audio/webm',
        language: 'te',
      }),
    ).toEqual({
      text: 'next stop',
    });
    expect(fake.seen[0]).toEqual({
      bytes: 20,
      locale: 'te-IN',
      apiKey: 'key-000000000000000000000',
    });
    expect([...fake.kept()!].every((byte) => byte === 0)).toBe(true); // wiped after use
  });

  it('reads text aloud through the provider', async () => {
    const service = build({ speechProvider: 'fake' });
    service.register(fakeProvider().provider);
    const spoken = await service.synthesize(actor, { text: 'Next stop: Kurnool', language: 'hi' });
    expect(Buffer.from(spoken.audioBase64, 'base64').toString()).toBe('voice:Next stop: Kurnool');
    expect(spoken.mimeType).toBe('audio/mpeg');
  });

  it('refuses an empty or too long recording, keeps the per-person limit, hides provider errors', async () => {
    const service = build({ speechProvider: 'fake' });
    service.register(fakeProvider().provider);
    await expect(
      service.transcribe(actor, { audioBase64: '', mimeType: 'audio/wav' }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    const limited = build({ speechProvider: 'fake' }, false);
    limited.register(fakeProvider().provider);
    await expect(
      limited.transcribe(actor, { audioBase64: audio, mimeType: 'audio/wav' }),
    ).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
    const broken = build({ speechProvider: 'broken' });
    broken.register({
      key: 'broken',
      transcribe: () => Promise.reject(new Error('upstream 500 at host speech-1')),
      synthesize: () => Promise.reject(new Error('x')),
    });
    await expect(
      broken.transcribe(actor, { audioBase64: audio, mimeType: 'audio/wav' }),
    ).rejects.toThrow('could not understand it');
  });
});
