import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
} from '../../authentication/tests/auth-e2e.harness';
import { seedAndSignIn, type SeededUser } from '../../rbac/tests/rbac-e2e.harness';
import { type Tokens } from '../../authentication/tests/auth-e2e.harness';

/*
 * "Speak replies" is remembered per person on the server (assistant_preferences), so it follows
 * the person to every phone, browser and app. Null until chosen (the app keeps its default).
 */

const API = '/api/v1';

describe('Assistant preferences e2e (abra_assistant_preferences_test)', () => {
  let context: AuthTestContext;
  type Who = SeededUser & { tokens: Tokens };
  let anna: Who;
  let driver: Who;

  const get = async (who: Who) =>
    dataOf<{ speakReplies: boolean | null }>(
      await client(context).get(`${API}/assistant/preferences`).set(...bearer(who.tokens)).expect(200),
    );
  const put = (who: Who, body: unknown) =>
    client(context).put(`${API}/assistant/preferences`).set(...bearer(who.tokens)).send(body as object);

  beforeAll(async () => {
    context = await createAuthTestApp({
      MONGODB_URI: 'mongodb://localhost:27017/abra_assistant_preferences_test?directConnection=true',
    });
    anna = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'], userType: 'CUSTOMER' });
    driver = await seedAndSignIn(context, { roleKeys: ['DRIVER'], userType: 'DRIVER' });
  }, 180_000);

  afterAll(async () => {
    await context?.connection.collection('assistant_preferences').deleteMany({});
    await context?.close();
  }, 60_000);

  it('is null until the person chooses', async () => {
    expect(await get(anna)).toEqual({ speakReplies: null });
  });

  it('remembers the choice for that person only, and a change replaces it', async () => {
    expect(dataOf(await put(anna, { speakReplies: true }).expect(200))).toEqual({ speakReplies: true });
    expect(await get(anna)).toEqual({ speakReplies: true });
    expect(await get(driver)).toEqual({ speakReplies: null });

    await put(driver, { speakReplies: false }).expect(200);
    expect(await get(driver)).toEqual({ speakReplies: false });
    await put(anna, { speakReplies: false }).expect(200);
    expect(await get(anna)).toEqual({ speakReplies: false });
    // One row per person, however often it is saved
    expect(await context.connection.collection('assistant_preferences').countDocuments({})).toBe(2);
  });

  it('refuses a wrong value and a request without sign-in', async () => {
    await put(anna, { speakReplies: 'yes' }).expect(400);
    await put(anna, {}).expect(400);
    await client(context).get(`${API}/assistant/preferences`).expect(401);
    expect(await get(anna)).toEqual({ speakReplies: false });
  });
});
