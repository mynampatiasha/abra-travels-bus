import { type Response } from 'supertest';
import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  seedPasswordUser,
  type Tokens,
} from './auth-e2e.harness';

/**
 * Every web app keeps its own sign-in. Cookies ignore the port, so on one host the admin app
 * (localhost:5001) and the bus owner portal (localhost:5000) see each other's cookies; each app's
 * refresh cookie is therefore named after the X-Abra-App header the app sends.
 */
describe('Authentication e2e: one sign-in per app (web cookies)', () => {
  let context: AuthTestContext;

  beforeAll(async () => {
    context = await createAuthTestApp();
  }, 60_000);

  afterAll(async () => {
    await context?.close();
  }, 60_000);

  /** name=value of the Set-Cookie for [name], or undefined. */
  function cookieOf(response: Response, name: string): string | undefined {
    const all = ([] as string[]).concat(response.headers['set-cookie'] ?? []);
    return all.find((line) => line.startsWith(`${name}=`))?.split(';')[0];
  }

  async function signIn(app: string, user: { email: string; password: string }) {
    const response = await client(context)
      .post('/api/v1/auth/login')
      .set('X-Abra-Client', 'web')
      .set('X-Abra-App', app)
      .send({ identifier: user.email, password: user.password, device: { clientType: 'WEB' } })
      .expect(200);
    return response;
  }

  /** What a browser tab of [app] does on reload: refresh with every cookie of the host. */
  function refresh(app: string, cookies: string[]) {
    return client(context)
      .post('/api/v1/auth/refresh')
      .set('X-Abra-Client', 'web')
      .set('X-Abra-App', app)
      .set('Cookie', cookies.join('; '));
  }

  async function userTypeOf(tokens: Tokens): Promise<string> {
    const me = await client(context)
      .get('/api/v1/me')
      .set(...bearer(tokens))
      .expect(200);
    return dataOf<{ user: { userType: string } }>(me).user.userType;
  }

  it('signing into the admin app does not sign the portal in; each app refreshes its own', async () => {
    const admin = await seedPasswordUser(context, { userType: 'STAFF' });
    const owner = await seedPasswordUser(context, { userType: 'OPERATOR_STAFF' });

    const adminSignIn = await signIn('admin', admin);
    const adminCookie = cookieOf(adminSignIn, 'abra_refresh_token_admin');
    expect(adminCookie).toBeDefined();
    expect(cookieOf(adminSignIn, 'abra_refresh_token_operator')).toBeUndefined();
    const setCookie = String(adminSignIn.headers['set-cookie']);
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Strict/);
    expect(setCookie).toMatch(/Path=\/api\/v1\/auth/);
    expect(dataOf<Tokens>(adminSignIn).refreshToken).toBe('');

    // The portal, opened in the same browser, finds no sign-in of its own: it asks for one
    const portalBefore = await refresh('operator', [adminCookie!]);
    expect(portalBefore.status).toBe(401);
    // ...and the admin sign-in is untouched by that refusal
    expect(cookieOf(portalBefore, 'abra_refresh_token_admin')).toBeUndefined();

    const ownerSignIn = await signIn('operator', owner);
    const ownerCookie = cookieOf(ownerSignIn, 'abra_refresh_token_operator')!;
    expect(ownerCookie).toBeDefined();
    expect(cookieOf(ownerSignIn, 'abra_refresh_token_admin')).toBeUndefined();

    // Both tabs reload with every cookie of the host; each gets its own account back
    const adminRefreshed = await refresh('admin', [adminCookie!, ownerCookie]).expect(200);
    expect(await userTypeOf(dataOf<Tokens>(adminRefreshed))).toBe('STAFF');
    const ownerRefreshed = await refresh('operator', [adminCookie!, ownerCookie]).expect(200);
    expect(await userTypeOf(dataOf<Tokens>(ownerRefreshed))).toBe('OPERATOR_STAFF');
    expect(cookieOf(adminRefreshed, 'abra_refresh_token_admin')).not.toBe(adminCookie);
  });

  it('signing out of one app leaves the other app signed in', async () => {
    const admin = await seedPasswordUser(context, { userType: 'STAFF' });
    const owner = await seedPasswordUser(context, { userType: 'OPERATOR_STAFF' });
    const adminCookie = cookieOf(await signIn('admin', admin), 'abra_refresh_token_admin')!;
    const ownerCookie = cookieOf(await signIn('operator', owner), 'abra_refresh_token_operator')!;

    const signedOut = await client(context)
      .post('/api/v1/auth/logout')
      .set('X-Abra-Client', 'web')
      .set('X-Abra-App', 'operator')
      .set('Cookie', `${adminCookie}; ${ownerCookie}`)
      .expect(200);
    // Only the portal's cookie is cleared
    expect(String(signedOut.headers['set-cookie'])).toMatch(/abra_refresh_token_operator=;/);
    expect(String(signedOut.headers['set-cookie'])).not.toMatch(/abra_refresh_token_admin=/);

    expect((await refresh('operator', [adminCookie, ownerCookie])).status).toBe(401);
    const adminStill = await refresh('admin', [adminCookie, ownerCookie]).expect(200);
    expect(await userTypeOf(dataOf<Tokens>(adminStill))).toBe('STAFF');
  });

  it('the same person can be signed into two apps with two separate sessions', async () => {
    const driver = await seedPasswordUser(context, { userType: 'DRIVER' });
    const one = cookieOf(await signIn('driver', driver), 'abra_refresh_token_driver')!;
    const two = cookieOf(await signIn('customer', driver), 'abra_refresh_token_customer')!;
    const first = await refresh('driver', [one, two]).expect(200);
    const second = await refresh('customer', [one, two]).expect(200);
    expect(dataOf<Tokens>(first).sessionId).not.toBe(dataOf<Tokens>(second).sessionId);
  });

  it('an unknown app name falls back to the shared cookie of older builds, never to another app', async () => {
    const admin = await seedPasswordUser(context, { userType: 'STAFF' });
    const adminCookie = cookieOf(await signIn('admin', admin), 'abra_refresh_token_admin')!;
    expect((await refresh('somethingelse', [adminCookie])).status).toBe(401);
    // Without the anti-CSRF header the cookie still counts for nothing
    const noHeader = await client(context)
      .post('/api/v1/auth/refresh')
      .set('X-Abra-App', 'admin')
      .set('Cookie', adminCookie);
    expect(noHeader.status).toBe(401);
  });
});
