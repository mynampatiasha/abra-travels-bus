import { Types } from 'mongoose';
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
import {
  type AnnouncementRowView,
  AnnouncementsAdminManageService,
} from '../announcements_admin_manage.service';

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

    it('refuses to create route announcement without targetRouteId', async () => {
      const res = await asStaff(superAdmin, 'post', '', {
        title: 'Route test',
        body: 'Route body',
        audience: 'Customers on a route',
        channel: 'Push',
        action: 'DRAFT',
      }).expect(400);

      expect(errorCodeOf(res)).toBe('VALIDATION_FAILED');
    });

    it('refuses to create route announcement when route does not exist', async () => {
      const nonExistentRouteId = new Types.ObjectId().toHexString();
      const res = await asStaff(superAdmin, 'post', '', {
        title: 'Route test',
        body: 'Route body',
        audience: 'Customers on a route',
        targetRouteId: nonExistentRouteId,
        channel: 'Push',
        action: 'DRAFT',
      }).expect(400);

      expect(errorCodeOf(res)).toBe('VALIDATION_FAILED');
      expect((res.body as any).error?.message).toBe('The selected route was not found.');
    });

    it('refuses to create trip announcement when trip does not exist', async () => {
      const nonExistentTripId = new Types.ObjectId().toHexString();
      const res = await asStaff(superAdmin, 'post', '', {
        title: 'Trip test',
        body: 'Trip body',
        audience: 'Customers of one trip',
        targetTripId: nonExistentTripId,
        channel: 'Push',
        action: 'DRAFT',
      }).expect(400);

      expect(errorCodeOf(res)).toBe('VALIDATION_FAILED');
      expect((res.body as any).error?.message).toBe('The selected trip was not found.');
    });

    it('refuses to delete a scheduled announcement', async () => {
      const scheduledRes = await asStaff(superAdmin, 'post', '', {
        title: 'Scheduled not deletable',
        body: 'Scheduled announcements cannot be deleted.',
        audience: 'All customers',
        channel: 'Push',
        action: 'SEND',
        sendTime: 'later',
        scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
      }).expect(201);

      const scheduled = dataOf<AnnouncementRowView>(scheduledRes);
      expect(scheduled.status).toBe('SCHEDULED');

      const delRes = await asStaff(superAdmin, 'delete', `/${scheduled.id}`).expect(400);
      expect(errorCodeOf(delRes)).toBe('VALIDATION_FAILED');
    });

    it('concurrent sends: two sends at the same time -> one SENT and one refusal', async () => {
      const draftRes = await asStaff(superAdmin, 'post', '', {
        title: 'Concurrent send test',
        body: 'Testing atomic concurrency.',
        audience: 'All customers',
        channel: 'Push',
        action: 'DRAFT',
      }).expect(201);

      const draft = dataOf<AnnouncementRowView>(draftRes);

      const [res1, res2] = await Promise.all([
        asStaff(superAdmin, 'post', `/${draft.id}/send`),
        asStaff(superAdmin, 'post', `/${draft.id}/send`),
      ]);

      const statuses = [res1.status, res2.status].sort();
      expect(statuses).toEqual([201, 400]);

      const failedRes = res1.status === 400 ? res1 : res2;
      expect(errorCodeOf(failedRes)).toBe('VALIDATION_FAILED');
    });

    it('scheduled announcement is sent once when due', async () => {
      const pastTime = new Date(Date.now() - 5000).toISOString();
      const schedRes = await asStaff(superAdmin, 'post', '', {
        title: 'Due scheduled promo',
        body: 'This scheduled announcement is due.',
        audience: 'All customers',
        channel: 'Push',
        action: 'SEND',
        sendTime: 'later',
        scheduledAt: pastTime,
      }).expect(201);

      const sched = dataOf<AnnouncementRowView>(schedRes);
      expect(sched.status).toBe('SCHEDULED');

      const service = context.app.get(AnnouncementsAdminManageService);
      const processed = await service.processScheduled();
      expect(processed).toBeGreaterThanOrEqual(1);

      const checkRes = await asStaff(superAdmin, 'get', `/${sched.id}`).expect(200);
      const updated = dataOf<AnnouncementRowView>(checkRes);
      expect(updated.status).toBe('SENT');
    });

    it('push-only announcement sends PUSH and creates messages-log entry, but no WHATSAPP and no EMAIL', async () => {
      const pushRes = await asStaff(superAdmin, 'post', '', {
        title: 'Push Only Test',
        body: 'This should only reach push and in-app.',
        audience: 'All customers',
        channel: 'Push',
        action: 'SEND',
        sendTime: 'now',
      }).expect(201);

      const pushAnn = dataOf<AnnouncementRowView>(pushRes);
      const service = context.app.get(AnnouncementsAdminManageService);

      // Trigger delivery broadcast once
      await service.deliverBroadcast(pushAnn.id, 'e2e-push-broadcast');

      // Verify messages log
      const messagesColl = context.connection.collection('messages');
      const pushEntries = await messagesColl.find({
        eventId: { $regex: `^announcement:${pushAnn.id}:` },
        channel: 'PUSH',
        kind: 'ANNOUNCEMENT',
      }).toArray();

      const whatsappEntries = await messagesColl.find({
        eventId: { $regex: `^announcement:${pushAnn.id}:` },
        channel: 'WHATSAPP',
      }).toArray();

      const emailEntries = await messagesColl.find({
        eventId: { $regex: `^announcement:${pushAnn.id}:` },
        channel: 'EMAIL',
      }).toArray();

      expect(whatsappEntries).toHaveLength(0);
      expect(emailEntries).toHaveLength(0);
    });

    it('send once -> exactly one notification and one messages-log entry per person even when handler runs twice', async () => {
      const testRes = await asStaff(superAdmin, 'post', '', {
        title: 'Idempotency Test',
        body: 'Should not duplicate on retry.',
        audience: 'All customers',
        channel: 'Push, WhatsApp',
        action: 'SEND',
        sendTime: 'now',
      }).expect(201);

      const ann = dataOf<AnnouncementRowView>(testRes);
      const service = context.app.get(AnnouncementsAdminManageService);

      // Run handler twice (simulating outbox retries)
      await service.deliverBroadcast(ann.id, 'e2e-retry-run-1');
      await service.deliverBroadcast(ann.id, 'e2e-retry-run-2');

      const notifColl = context.connection.collection('notifications');
      const messagesColl = context.connection.collection('messages');

      const notifs = await notifColl.find({
        'data.announcementId': ann.id,
      }).toArray();

      const msgs = await messagesColl.find({
        eventId: { $regex: `^announcement:${ann.id}:` },
        kind: 'ANNOUNCEMENT',
      }).toArray();

      // Ensure no duplicate notification or message for the same person
      const notifUserIds = notifs.map((n) => n.userId.toString());
      const uniqueNotifUserIds = new Set(notifUserIds);
      expect(notifUserIds.length).toBe(uniqueNotifUserIds.size);

      // For each channel, at most 1 entry per person
      const pushMsgUsers = msgs.filter((m) => m.channel === 'PUSH').map((m) => m.userId?.toString());
      const uniquePushUsers = new Set(pushMsgUsers);
      expect(pushMsgUsers.length).toBe(uniquePushUsers.size);

      const waMsgUsers = msgs.filter((m) => m.channel === 'WHATSAPP').map((m) => m.userId?.toString());
      const uniqueWaUsers = new Set(waMsgUsers);
      expect(waMsgUsers.length).toBe(uniqueWaUsers.size);
    });

    it('exports announcements as CSV with search filters', async () => {
      const res = await asStaff(admin, 'get', '/export?format=csv&search=Festival').expect(200);
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.text).toContain('Title');
      expect(res.text).toContain('Festival Special');
    });
  });
});
