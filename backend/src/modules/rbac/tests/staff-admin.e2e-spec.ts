import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  uniqueEmail,
} from '../../authentication/tests/auth-e2e.harness';
import { seedAndSignIn } from './rbac-e2e.harness';

describe('Staff admin manage e2e', () => {
  let context: AuthTestContext;
  let superAdminTokens: { accessToken: string };
  let superAdminId: string;

  beforeAll(async () => {
    context = await createAuthTestApp();
    const superAdmin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    superAdminTokens = superAdmin.tokens;
    superAdminId = superAdmin.id;
  }, 60_000);

  afterAll(async () => {
    await context.close();
  }, 60_000);

  const api = () => client(context);

  describe('GET /api/v1/admin/staff', () => {
    it('requires authentication', async () => {
      await api().get('/api/v1/admin/staff').expect(401);
    });

    it('returns staff list for super admin', async () => {
      const res = await api()
        .get('/api/v1/admin/staff')
        .set(...bearer(superAdminTokens))
        .expect(200);

      const data = dataOf<Array<{ id: string; email: string; role: string }>>(res);
      expect(Array.isArray(data)).toBe(true);
      expect(data.some((u) => u.id === superAdminId)).toBe(true);
    });
  });

  describe('POST /api/v1/admin/staff (create with password)', () => {
    const staffEmail = uniqueEmail();
    const staffPhone = `+9198${String(Date.now()).slice(-8)}`;
    const password = 'Kx7#mQ2!vR9p';
    let staffId: string;

    it('creates an active staff member with the password given, and sends no email', async () => {
      const res = await api()
        .post('/api/v1/admin/staff')
        .set(...bearer(superAdminTokens))
        .send({
          name: 'Priya Sharma',
          email: staffEmail,
          phone: staffPhone.slice(3),
          role: 'SUPPORT',
          password,
          mustChangePassword: true,
        })
        .expect(201);

      const staff = dataOf<Record<string, unknown>>(res);
      expect(staff.email).toBe(staffEmail);
      expect(staff.phone).toBe(staffPhone);
      expect(staff.status).toBe('ACTIVE');
      expect(JSON.stringify(staff)).not.toContain(password);
      expect(staff).not.toHaveProperty('inviteUrl');
      staffId = staff.id as string;

      const stored = await context.connection.collection('users').findOne({ email: staffEmail });
      expect(stored?.passwordHash).toBeTruthy();
      expect(stored?.passwordHash).not.toBe(password);
      expect(stored?.mustChangePassword).toBe(true);
      expect(JSON.stringify(stored)).not.toContain(password);

      const emailed = await context.connection
        .collection('messages')
        .find({ address: staffEmail })
        .toArray();
      expect(emailed).toHaveLength(0);
    });

    it('the person signs in with that password and is asked to change it', async () => {
      const login = await api()
        .post('/api/v1/auth/login')
        .send({ identifier: staffEmail, password, device: { clientType: 'WEB', deviceName: 'e2e' } })
        .expect(200);
      const tokens = dataOf<{ accessToken: string }>(login);
      const me = await api().get('/api/v1/me').set(...bearer(tokens)).expect(200);
      expect(dataOf<{ user: { mustChangePassword: boolean } }>(me).user.mustChangePassword).toBe(true);
    });

    it('refuses an email or phone number that already has an account', async () => {
      const base = { name: 'Another Person', role: 'ADMIN', password: 'Zq4$wL8!nT2b' };
      await api()
        .post('/api/v1/admin/staff')
        .set(...bearer(superAdminTokens))
        .send({ ...base, email: staffEmail, phone: `+9197${String(Date.now()).slice(-8)}` })
        .expect(409);
      await api()
        .post('/api/v1/admin/staff')
        .set(...bearer(superAdminTokens))
        .send({ ...base, email: uniqueEmail(), phone: staffPhone })
        .expect(409);
    });

    it('refuses a short password or a missing phone number', async () => {
      await api()
        .post('/api/v1/admin/staff')
        .set(...bearer(superAdminTokens))
        .send({ name: 'Short Pw', email: uniqueEmail(), phone: '9876501234', role: 'SUPPORT', password: 'short' })
        .expect(400);
      await api()
        .post('/api/v1/admin/staff')
        .set(...bearer(superAdminTokens))
        .send({ name: 'No Phone', email: uniqueEmail(), role: 'SUPPORT', password: 'Zq4$wL8!nT2b' })
        .expect(400);
    });

    it('refuses to inspect invalid token', async () => {
      await api()
        .post('/api/v1/staff-invitations/inspect')
        .send({ token: 'invalid-non-existent-token' })
        .expect(404);
    });

    it('updates staff member details', async () => {
      const res = await api()
        .patch(`/api/v1/admin/staff/${staffId}`)
        .set(...bearer(superAdminTokens))
        .send({
          name: 'Priya Sharma Updated',
          role: 'ADMIN',
        })
        .expect(200);

      const updated = dataOf<{ name: string; role: string }>(res);
      expect(updated.name).toBe('Priya Sharma Updated');
      expect(updated.role).toBe('ADMIN');
    });

    it('refuses when admin attempts to change own role', async () => {
      await api()
        .patch(`/api/v1/admin/staff/${superAdminId}`)
        .set(...bearer(superAdminTokens))
        .send({ role: 'SUPPORT' })
        .expect(403);
    });

    it('deactivates staff member', async () => {
      const res = await api()
        .post(`/api/v1/admin/staff/${staffId}/deactivate`)
        .set(...bearer(superAdminTokens))
        .send({ reason: 'Left company' })
        .expect(200);

      const staff = dataOf<{ status: string }>(res);
      expect(staff.status).toBe('DEACTIVATED');
    });

    it('refuses to deactivate own account', async () => {
      await api()
        .post(`/api/v1/admin/staff/${superAdminId}/deactivate`)
        .set(...bearer(superAdminTokens))
        .send({})
        .expect(403);
    });

    it('activates staff member again', async () => {
      const res = await api()
        .post(`/api/v1/admin/staff/${staffId}/activate`)
        .set(...bearer(superAdminTokens))
        .send({})
        .expect(200);

      const staff = dataOf<{ status: string }>(res);
      expect(staff.status).toBe('ACTIVE');
    });
  });
});
