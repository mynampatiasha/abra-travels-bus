import { newDriverRuleId } from '../driver_ids';

describe('newDriverRuleId', () => {
  it('never collides when many ids are made in the same millisecond', () => {
    const ids = new Set<string>();
    for (const prefix of ['c', 'r', 'q'] as const) {
      for (let i = 0; i < 20000; i++) ids.add(newDriverRuleId(prefix));
    }
    expect(ids.size).toBe(60000);
  });

  it('keeps the c / r / q prefix and a URL-safe shape', () => {
    expect(newDriverRuleId('c')).toMatch(/^c[0-9a-f]{16}$/);
    expect(newDriverRuleId('r')).toMatch(/^r[0-9a-f]{16}$/);
    expect(newDriverRuleId('q')).toMatch(/^q[0-9a-f]{16}$/);
  });
});
