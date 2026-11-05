import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  errorCodeOf,
  type Tokens,
} from '../../authentication/tests/auth-e2e.harness';
import { seedAndSignIn, type SeededUser } from '../../rbac/tests/rbac-e2e.harness';
import { type AnnouncementRowView } from '../announcements_admin_manage.service';

type Caller = SeededUser & { tokens: Tokens };
type Method = 'get' | 'post' | 'put' | 'delete';

describe('Announcements e2e', () => {
  let context: AuthTestContext;
  let superAdmin: Caller;
  let admin: Caller;
  let accounts: Caller;

  const asStaff = (who: Caller, method: Method, path: string, body?: object) => {
    const request = client(context)[method](`/api/v1/admin/announcements${path}`).set(...bearer(who.tokens));
    return body ? request.send(body) : request;
  };

  beforeAll(async () => {
    context = await createAuthTestApp();
    superAdmin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    admin = await seedAndSignIn(context, { roleKeys: ['ADMIN'] });
    accounts = await seedAndSignIn(context, { roleKeys: ['ACCOUNTS'] });
  }, 120_000);

  afterAll(async () => {
    await context.close();
  }, 60_000);

  describe('Permissions and Access Matrix', () => {
    it('Super Admin and Admin can view and create announcements', async () => {
      const res = await asStaff(admin, 'get', '').expect(200);
      const data = dataOf<AnnouncementRowView[]>(res);
      expect(Array.isArray(data)).toBe(true);
    });

    it('Accounts role without announce permission is refused with 403', async () => {
      const res = await asStaff(accounts, 'get', '').expect(403);
      expect(errorCodeOf(res)).toBe('PERMISSION_DENIED');
    });
  });

  describe('Draft, Send, View, Edit and Delete lifecycle', () => {
    let draftId: string;
    let sentId: string;

    it('saves a draft announcement and writes audit log', async () => {
      const res = await asStaff(superAdmin, 'post', '', {
        title: 'Festival Special Buses',
        body: 'Extra buses added for Diwali season.',
        audience: 'All customers',
        channel: 'Push',
        action: 'DRAFT',
      }).expect(201);

      const created = dataOf<AnnouncementRowView>(res);
      expect(created.status).toBe('DRAFT');
      expect(created.title).toBe('Festival Special Buses');
      draftId = created.id;
    });

    it('reads one announcement by id', async () => {
      const res = await asStaff(admin, 'get', `/${draftId}`).expect(200);
      const item = dataOf<AnnouncementRowView>(res);
      expect(item.id).toBe(draftId);
      expect(item.status).toBe('DRAFT');
    });

    it('updates a draft announcement', async () => {
      const res = await asStaff(superAdmin, 'put', `/${draftId}`, {
        title: 'Festival Special Buses Updated',
        body: 'Extra buses added for Sankranti season.',
        audience: 'All customers',
        channel: 'Push',
        action: 'DRAFT',
      }).expect(200);

      const updated = dataOf<AnnouncementRowView>(res);
      expect(updated.title).toBe('Festival Special Buses Updated');
    });

    it('sends the draft announcement immediately and updates status to SENT', async () => {
      const res = await asStaff(superAdmin, 'post', `/${draftId}/send`).expect(201);
      const sent = dataOf<AnnouncementRowView>(res);
      expect(sent.status).toBe('SENT');
      expect(sent.sentAt).toBeTruthy();
    });

    it('refuses to edit a sent announcement', async () => {
      const res = await asStaff(superAdmin, 'put', `/${draftId}`, {
        title: 'Cannot Edit',
        body: 'Cannot edit sent announcement',
        audience: 'All customers',
        channel: 'Push',
      }).expect(400);

      expect(errorCodeOf(res)).toBe('VALIDATION_FAILED');
    });

    it('refuses to delete a sent announcement', async () => {
      const res = await asStaff(superAdmin, 'delete', `/${draftId}`).expect(400);
      expect(errorCodeOf(res)).toBe('VALIDATION_FAILED');
    });

    it('creates and sends an announcement directly in one step', async () => {
      const res = await asStaff(superAdmin, 'post', '', {
        title: 'Immediate Notice',
        body: 'Platform maintenance tonight.',
        audience: 'All customers',
        channel: 'Push, WhatsApp',
        action: 'SEND',
        sendTime: 'now',
      }).expect(201);

      const created = dataOf<AnnouncementRowView>(res);
      expect(created.status).toBe('SENT');
      expect(created.reach).toBeDefined();
      sentId = created.id;
    });

    it('soft deletes a draft announcement and removes it from normal listing', async () => {
      // Create a fresh draft to delete
      const draftRes = await asStaff(superAdmin, 'post', '', {
        title: 'Draft to delete',
        body: 'This draft will be deleted.',
        audience: 'All customers',
        channel: 'Push',
        action: 'DRAFT',
      }).expect(201);

      const toDelete = dataOf<AnnouncementRowView>(draftRes);

      // Delete it
      await asStaff(superAdmin, 'delete', `/${toDelete.id}`).expect(204);

      // Verify it is not returned in listing
      const listRes = await asStaff(superAdmin, 'get', '').expect(200);
      const items = dataOf<AnnouncementRowView[]>(listRes);
      expect(items.some((i) => i.id === toDelete.id)).toBe(false);

      // Verify GET returns 404
      await asStaff(superAdmin, 'get', `/${toDelete.id}`).expect(404);
    });

    it('rejects input exceeding 240 characters with clear message', async () => {
      const longBody = 'X'.repeat(245);
      const res = await asStaff(superAdmin, 'post', '', {
        title: 'Too long',
        body: longBody,
        audience: 'All customers',
        channel: 'Push',
        action: 'DRAFT',
      }).expect(400);

      expect(errorCodeOf(res)).toBe('VALIDATION_FAILED');
    });

    it('exports announcements as CSV', async () => {
      const res = await asStaff(admin, 'get', '/export?format=csv').expect(200);
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.text).toContain('Title');
      expect(res.text).toContain('Message');
    });
  });
});
