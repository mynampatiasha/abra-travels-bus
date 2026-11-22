import { Types } from 'mongoose';
import { AssistantChatService } from '../assistant_chat.service';
import { AssistantMemory } from '../assistant_memory';
import { AssistantProviderRegistry, GroqChatClient } from '../assistant_providers';
import { AssistantToolRegistry } from '../assistant_registry';

const actor = (userId = new Types.ObjectId().toHexString()) =>
  ({ userId, userType: 'CUSTOMER' }) as never;

/** The service with the development provider, a limiter that counts per key and a turn count. */
function build(values: Record<string, string>, turnsToday = 0) {
  const hits = new Map<string, number>();
  const limits: Array<{ key: string; limit: number }> = [];
  const rateLimiter = {
    key: (...parts: string[]) => parts.join(':'),
    hit: (key: string, limit: number) => {
      limits.push({ key, limit });
      const count = (hits.get(key) ?? 0) + 1;
      hits.set(key, count);
      return Promise.resolve({ allowed: count <= limit, count, retryAfterSeconds: 7 });
    },
  };
  const counted: unknown[] = [];
  const turns = {
    create: () => Promise.resolve({ _id: new Types.ObjectId() }),
    countDocuments: (filter: unknown) => {
      counted.push(filter);
      return Promise.resolve(turnsToday);
    },
  };
  const service = new AssistantChatService(
    turns as never,
    {} as never,
    {
      effective: () =>
        Promise.resolve({
          enabled: true,
          values: { provider: 'development', ...values },
          sources: {},
        }),
    } as never,
    {
      forActor: () => Promise.resolve({ permissions: new Set(), roleKeys: [], hasWildcard: false }),
    } as never,
    rateLimiter as never,
    new AssistantToolRegistry(),
    new GroqChatClient(),
    { findById: () => Promise.resolve(null) } as never,
    {} as never,
    new AssistantProviderRegistry(new GroqChatClient()),
    new AssistantMemory(),
  );
  return { service, limits, counted };
}

const ask = { messages: [{ role: 'user' as const, content: 'hi' }] };

describe('assistant cost and abuse limits', () => {
  it('limits each person, and each app as a whole, per minute', async () => {
    const { service, limits } = build({});
    await service.chat(actor(), ask);
    expect(limits).toHaveLength(2);
    expect(limits[0]!.key).toMatch(/^assistant:[0-9a-f]{24}$/);
    expect(limits[0]!.limit).toBe(20);
    expect(limits[1]).toEqual({ key: 'assistant:app:CUSTOMER', limit: 600 });
  });

  it('refuses cleanly once the whole app reached its minute limit', async () => {
    const { service } = build({});
    for (let i = 0; i < 600; i += 1) await service.chat(actor(), ask);
    await expect(service.chat(actor(), ask)).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      message: 'The assistant is very busy right now. Try again in a moment.',
      details: { retryAfterSeconds: 7 },
    });
  });

  it("refuses with a sentence when the day's limit set in Settings is reached", async () => {
    const reached = build({ dailyLimit: '500' }, 500);
    await expect(reached.service.chat(actor(), ask)).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      message:
        "The assistant has answered today's number of questions. It is available again tomorrow.",
    });
    expect(reached.counted).toHaveLength(1);
    const below = build({ dailyLimit: '500' }, 499);
    await expect(below.service.chat(actor(), ask)).resolves.toMatchObject({ toolsUsed: [] });
    // No limit set: nothing is counted
    const none = build({});
    await none.service.chat(actor(), ask);
    expect(none.counted).toEqual([]);
  });
});
