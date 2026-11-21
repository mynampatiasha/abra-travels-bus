/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument -- e2e reads untyped JSON answers */
import { Types } from 'mongoose';
import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  type Tokens,
} from '../../authentication/tests/auth-e2e.harness';
import { seedAndSignIn, type SeededUser } from './rbac-e2e.harness';

type Caller = SeededUser & { tokens: Tokens };
const API = '/api/v1';

/** Phase 7B: Staff and roles, Sessions tab (master plan D.35): every signed-in staff device. */
describe('Staff sessions e2e (D.35)', () => {
  let context: AuthTestContext;
  let admin: Caller;
  let support: Caller;
  let customer: Caller;

  beforeAll(async () => {
    context = await createAuthTestApp();
    admin = await seedAndSignIn(context, { roleKeys: ['ADMIN'] });
    support = await seedAndSignIn(context, { roleKeys: ['SUPPORT'], userType: 'STAFF' });
    customer = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });
  }, 120_000);

  afterAll(async () => {
    await context.connection.dropDatabase();
    await context.close();
  }, 60_000);

  const get = (path: string, who: Caller) =>
    client(context)
      .get(`${API}${path}`)
      .set(...bearer(who.tokens));
  const del = (path: string, who: Caller) =>
    client(context)
      .delete(`${API}${path}`)
      .set(...bearer(who.tokens));

  it('lists staff sessions only (no customer devices), with person, device, IP and time', async () => {
    const rows = dataOf<any[]>(await get('/admin/staff/sessions', admin).expect(200));
    const ids = rows.map((r) => r.userId);
    expect(ids).toEqual(expect.arrayContaining([admin.id, support.id]));
    expect(ids).not.toContain(customer.id);
    expect(rows[0]).toEqual(
      expect.objectContaining({
        id: expect.any(String),
        person: expect.any(String),
        device: expect.any(String),
        ip: expect.any(String),
        signedInAt: expect.any(String),
      }),
    );
  });

  it('signs one staff device out, audited; that device can no longer refresh', async () => {
    const rows = dataOf<any[]>(await get('/admin/staff/sessions', admin).expect(200));
    const supportSession = rows.find((r) => r.userId === support.id);
    await del(`/admin/staff/sessions/${supportSession.id}`, admin).expect(200);
    const stored = await context.connection
      .collection('auth_sessions')
      .findOne({ _id: new Types.ObjectId(supportSession.id) });
    expect(stored?.revokedAt).toBeInstanceOf(Date);
    expect(stored?.revokedReason).toBe('REVOKED_BY_ADMIN');
    expect(
      await context.connection
        .collection('audit_logs')
        .countDocuments({ action: 'staff.session.revoked' }),
    ).toBe(1);
    await client(context)
      .post(`${API}/auth/refresh`)
      .send({ refreshToken: support.tokens.refreshToken })
      .expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
    await del(`/admin/staff/sessions/${supportSession.id}`, admin).expect(404);
  });

  it('a customer device cannot be signed out here; roles without the keys are refused', async () => {
    const customerSession = await context.connection
      .collection('auth_sessions')
      .findOne({ userId: new Types.ObjectId(customer.id) });
    await del(`/admin/staff/sessions/${String(customerSession?._id)}`, admin).expect(404);
    await get('/admin/staff/sessions', support).expect((r) =>
      expect([401, 403]).toContain(r.status),
    );
    await get('/admin/staff/sessions', customer).expect(403);
  });
});
