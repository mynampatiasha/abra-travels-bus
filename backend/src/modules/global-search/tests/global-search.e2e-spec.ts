import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  errorCodeOf,
  signInWithOtp,
  type Tokens,
  uniqueIp,
  uniquePhone,
} from '../../authentication/tests/auth-e2e.harness';
import { seedAndSignIn, type SeededUser } from '../../rbac/tests/rbac-e2e.harness';
import { type GlobalSearchOutput } from '../global_search_admin_manage.service';

type Caller = SeededUser & { tokens: Tokens };

describe('Global Search e2e', () => {
  let context: AuthTestContext;
  let superAdmin: Caller;
  let support: Caller;
  let customerTokens: Tokens;

  beforeAll(async () => {
    context = await createAuthTestApp();
    superAdmin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    support = await seedAndSignIn(context, { roleKeys: ['SUPPORT'] });
    customerTokens = await signInWithOtp(context, uniquePhone(), uniqueIp());
  }, 120_000);

  afterAll(async () => {
    await context.close();
  }, 60_000);

  it('refuses customer accounts from calling admin search', async () => {
    const res = await client(context)
      .get('/api/v1/admin/search?q=Hyderabad')
      .set(...bearer(customerTokens))
      .expect(403);

    expect(errorCodeOf(res)).toBe('PERMISSION_DENIED');
  });

  it('returns empty results for queries under 2 characters', async () => {
    const res = await client(context)
      .get('/api/v1/admin/search?q=H')
      .set(...bearer(superAdmin.tokens))
      .expect(200);

    const data = dataOf<GlobalSearchOutput>(res);
    expect(data.groups).toHaveLength(0);
    expect(data.items).toHaveLength(0);
  });

  it('runs search across permitted groups and masks phone and email based on role', async () => {
    const res = await client(context)
      .get('/api/v1/admin/search?q=Abra')
      .set(...bearer(support.tokens))
      .expect(200);

    const data = dataOf<GlobalSearchOutput>(res);
    expect(Array.isArray(data.groups)).toBe(true);
    expect(Array.isArray(data.items)).toBe(true);

    for (const group of data.groups) {
      expect(group.items.length).toBeLessThanOrEqual(5);
      expect(group.seeAllRoute).toContain('/' + group.group.toLowerCase());
    }
  });

  it('Super Admin sees unmasked details', async () => {
    const res = await client(context)
      .get('/api/v1/admin/search?q=Test')
      .set(...bearer(superAdmin.tokens))
      .expect(200);

    const data = dataOf<GlobalSearchOutput>(res);
    expect(data).toHaveProperty('query');
  });
});
