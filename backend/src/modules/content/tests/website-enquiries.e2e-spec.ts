/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return -- e2e reads untyped JSON answers */
import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  type Tokens,
} from '../../authentication/tests/auth-e2e.harness';
import { seedAndSignIn, type SeededUser } from '../../rbac/tests/rbac-e2e.harness';

type Caller = SeededUser & { tokens: Tokens };

const API = '/api/v1';

/** Phase 10: Contact us and Partner with us land in admin (master plan H.7, H.8). */
describe('Website enquiries e2e', () => {
  let context: AuthTestContext;
  let superAdmin: Caller;
  let customer: Caller;

  const get = (path: string, who?: Caller) => {
    const r = client(context).get(`${API}${path}`);
    return who ? r.set(...bearer(who.tokens)) : r;
  };
  const post = (path: string, body: object) => client(context).post(`${API}${path}`).send(body);
  const patch = (path: string, body: object, who: Caller) =>
    client(context)
      .patch(`${API}${path}`)
      .set(...bearer(who.tokens))
      .send(body);
  const json = (res: { body: unknown }) => JSON.stringify(res.body);

  beforeAll(async () => {
    context = await createAuthTestApp();
    superAdmin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    customer = await seedAndSignIn(context, { roleKeys: ['CUSTOMER'] });
  }, 120_000);

  afterAll(async () => {
    await context.connection.dropDatabase();
    await context.close();
  }, 60_000);

  describe('enquiries land in admin (H.7, H.8)', () => {
    it('contact: stored, admin notice event, plain thanks', async () => {
      const res = await post('/public/enquiries', {
        type: 'contact',
        name: 'Ravi',
        mobile: '+91 98765 43210',
        pnr: 'abrweb01',
        message: 'Boarding point question',
      }).expect(200);
      expect(dataOf<any>(res)).toEqual({
        success: true,
        message: 'Message sent. We usually reply within a few hours.',
      });
      const row = await context.connection
        .collection('website_enquiries')
        .findOne({ type: 'contact' });
      expect(row).toMatchObject({
        name: 'Ravi',
        mobile: '9876543210',
        pnr: 'ABRWEB01',
        status: 'NEW',
      });
      expect(row?.enquiryNo).toMatch(/^EQ-[0-9A-F]{8}$/);
      const event = await context.connection
        .collection('outbox_events')
        .findOne({ type: 'enquiry.received', aggregateId: String(row?._id) });
      expect(event?.payload).toMatchObject({ type: 'contact', enquiryNo: row?.enquiryNo });
    });

    it('partner: stored once per open email; the answer never says whether the email is known', async () => {
      const body = {
        type: 'partner',
        name: 'Sita',
        email: 'sita@example.com',
        mobile: '9876500000',
        companyName: 'Sita Travels',
        city: 'Guntur',
        fleetSize: 6,
      };
      const first = dataOf<any>(await post('/public/enquiries', body).expect(200));
      const again = dataOf<any>(
        await post('/public/enquiries', { ...body, companyName: 'Sita Express' }).expect(200),
      );
      expect(first).toEqual(again);
      expect(
        await context.connection
          .collection('website_enquiries')
          .countDocuments({ type: 'partner', email: 'sita@example.com' }),
      ).toBe(1);
      // An email that belongs to a signed-up user gets the same answer (no account check)
      const user = await context.connection.collection('users').findOne({});
      const known = dataOf<any>(
        await post('/public/enquiries', {
          ...body,
          email: String(user?.email ?? 'someone@example.com'),
        }).expect(200),
      );
      expect(known).toEqual(first);
    });

    it('honeypot: a bot gets the thanks and nothing is stored', async () => {
      const before = await context.connection.collection('website_enquiries').countDocuments();
      await post('/public/enquiries', {
        type: 'contact',
        name: 'Bot',
        mobile: '9876543210',
        message: 'Buy now buy now',
        website: 'http://spam.example',
      }).expect(200);
      expect(await context.connection.collection('website_enquiries').countDocuments()).toBe(
        before,
      );
    });

    it('bad input is refused in plain words', async () => {
      expect(
        json(
          await post('/public/enquiries', {
            type: 'contact',
            name: 'Ravi',
            mobile: '123',
            message: 'Hello there',
          }).expect(400),
        ),
      ).toContain('valid 10-digit mobile number');
      expect(
        json(
          await post('/public/enquiries', {
            type: 'contact',
            name: 'Ravi',
            mobile: '9876543210',
            message: 'Hi',
          }).expect(400),
        ),
      ).toContain('at least 5 characters');
      expect(
        json(
          await post('/public/enquiries', {
            type: 'partner',
            name: 'Sita',
            mobile: '9876543210',
            email: 'not-an-email',
            companyName: 'S',
            city: 'Guntur',
          }).expect(400),
        ),
      ).toContain('valid email');
      await post('/public/enquiries', { type: 'spam', name: 'Ravi', mobile: '9876543210' }).expect(
        400,
      );
    });

    it('admin lists, filters and updates enquiries with an audit row; others are refused', async () => {
      const list = await get('/admin/content/enquiries?type=partner', superAdmin).expect(200);
      const all = dataOf<any[]>(list);
      expect(all.every((r) => r.type === 'partner')).toBe(true);
      const rows = all.filter((r) => r.email === 'sita@example.com');
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ companyName: 'Sita Travels', city: 'Guntur', status: 'NEW' });
      const searched = dataOf<any[]>(
        await get('/admin/content/enquiries?search=ravi', superAdmin).expect(200),
      );
      expect(searched.map((r) => r.name)).toEqual(['Ravi']);

      const updated = dataOf<any>(
        await patch(
          `/admin/content/enquiries/${rows[0].id}`,
          { status: 'CONTACTED', note: 'Called, sending KYC link' },
          superAdmin,
        ).expect(200),
      );
      expect(updated).toMatchObject({ status: 'CONTACTED', note: 'Called, sending KYC link' });
      const audit = await context.connection
        .collection('audit_logs')
        .findOne({ action: 'website.enquiry.updated' });
      expect(audit?.before).toMatchObject({ status: 'NEW' });

      await patch(`/admin/content/enquiries/${rows[0].id}`, { status: 'DONE' }, superAdmin).expect(
        400,
      );
      await patch(
        '/admin/content/enquiries/000000000000000000000001',
        { status: 'CLOSED' },
        superAdmin,
      ).expect(404);
      await get('/admin/content/enquiries', customer).expect(403);
      await get('/admin/content/enquiries').expect(401);
    });
  });

  it('enquiries are rate limited per visitor (10 in 10 minutes from one address)', async () => {
    const visitor = client(context, '203.0.113.77');
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      const r = await visitor.post(`${API}/public/enquiries`).send({
        type: 'contact',
        name: `Visitor ${i}`,
        mobile: '9876543210',
        message: 'A question about buses',
      });
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(statuses[10]).toBe(429);
    // another visitor is not affected
    await client(context, '203.0.113.78')
      .post(`${API}/public/enquiries`)
      .send({
        type: 'contact',
        name: 'Other',
        mobile: '9876543210',
        message: 'A question about buses',
      })
      .expect(200);
  });
});
