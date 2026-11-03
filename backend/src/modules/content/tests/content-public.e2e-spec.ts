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
  type ContactView,
  type FaqView,
  type GuideView,
  type OperatorPageView,
  type PopularRouteView,
  type PublicPageView,
  type SharedJourneyView,
  type TrackingBookingView,
} from '../content_admin_manage.service';

type Caller = SeededUser & { tokens: Tokens };

const ADMIN_API = '/api/v1/admin/content';
const PUBLIC_API = '/api/v1/content';
const OWN_COLLECTIONS = [
  'content_pages',
  'content_faqs',
  'content_contact',
  'content_guides',
  'content_partner_enquiries',
];

describe('Content Public and Guides e2e', () => {
  let context: AuthTestContext;
  let superAdmin: Caller;

  const adminSend = (
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    body?: object,
  ) => {
    const request = client(context)[method](`${ADMIN_API}${path}`).set(...bearer(superAdmin.tokens));
    return body ? request.send(body) : request;
  };
  const publicGet = (path: string) => client(context).get(`${PUBLIC_API}${path}`);
  const publicPost = (path: string, body: object) => client(context).post(`${PUBLIC_API}${path}`).send(body);

  const wipe = async () => {
    for (const name of OWN_COLLECTIONS) {
      await context.connection.collection(name).deleteMany({});
    }
  };

  beforeAll(async () => {
    context = await createAuthTestApp();
    await wipe();
    superAdmin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
  }, 120_000);

  afterAll(async () => {
    await wipe();
    await context.close();
  }, 60_000);

  describe('public website content endpoints', () => {
    it('returns terms, privacy, about, refund, grievance pages with plain text', async () => {
      const termsRes = await publicGet('/pages/terms').expect(200);
      const terms = dataOf<PublicPageView>(termsRes);
      expect(terms.title).toBeDefined();
      expect(terms.body).toContain('1. Platform Scope');

      const privacyRes = await publicGet('/pages/privacy').expect(200);
      const privacy = dataOf<PublicPageView>(privacyRes);
      expect(privacy.title).toBeDefined();
      expect(privacy.body).toContain('1. Information We Collect');

      const refundRes = await publicGet('/pages/refund').expect(200);
      const refund = dataOf<PublicPageView>(refundRes);
      expect(refund.title).toBeDefined();

      const grievanceRes = await publicGet('/pages/grievance').expect(200);
      const grievance = dataOf<PublicPageView>(grievanceRes);
      expect(grievance.title).toBeDefined();
    });

    it('returns public FAQs', async () => {
      const res = await publicGet('/faqs').expect(200);
      const faqs = dataOf<FaqView[]>(res);
      expect(Array.isArray(faqs)).toBe(true);
      expect(faqs.length).toBeGreaterThan(0);
      expect(faqs[0]?.question).toBeDefined();
    });

    it('returns public contact details', async () => {
      const res = await publicGet('/contact').expect(200);
      const contact = dataOf<ContactView>(res);
      expect(contact.phone).toBeDefined();
      expect(contact.email).toBeDefined();
    });

    it('returns popular routes with distance and min fare', async () => {
      const res = await publicGet('/popular-routes').expect(200);
      const routes = dataOf<PopularRouteView[]>(res);
      expect(Array.isArray(routes)).toBe(true);
      expect(routes.length).toBeGreaterThan(0);
      expect(routes[0]?.slug).toBeDefined();
      expect(routes[0]?.minFarePaise).toBeGreaterThan(0);
    });

    it('returns cancellation policy refund slabs', async () => {
      const res = await publicGet('/cancellation-policy').expect(200);
      const policy = dataOf<{ slabs: Array<{ hoursBefore: number; refundPct: number }> }>(res);
      expect(Array.isArray(policy.slabs)).toBe(true);
      expect(policy.slabs.length).toBe(4);
      expect(policy.slabs[0]?.refundPct).toBe(100);
    });

    it('returns public operator profile for verified operator', async () => {
      const res = await publicGet('/operators/kaveri-express').expect(200);
      const op = dataOf<OperatorPageView>(res);
      expect(op.name).toBe('Kaveri Express');
      expect(op.rating).toBeGreaterThan(4);
      expect(op.amenities).toContain('AC');

      await publicGet('/operators/unknown-operator-xyz').expect(404);
    });

    it('returns published guides list and single guide by slug', async () => {
      const listRes = await publicGet('/guides').expect(200);
      const guides = dataOf<GuideView[]>(listRes);
      expect(Array.isArray(guides)).toBe(true);
      expect(guides.length).toBeGreaterThanOrEqual(3);

      const singleRes = await publicGet('/guides/bengaluru-to-tirupati-darshan-guide').expect(200);
      const guide = dataOf<GuideView>(singleRes);
      expect(guide.slug).toBe('bengaluru-to-tirupati-darshan-guide');
      expect(guide.title).toContain('Tirupati');
      expect(guide.content).toContain('Overview of Tirupati Travel');

      await publicGet('/guides/non-existent-guide').expect(404);
    });

    it('tracks booking safely by PNR without exposing personal data', async () => {
      const res = await publicGet('/track/ABRA-998877').expect(200);
      const tracking = dataOf<TrackingBookingView>(res);
      expect(tracking.pnr).toBe('ABRA-998877');
      expect(tracking.status).toBe('IN_TRANSIT');
      expect(tracking.route).toBeDefined();
      // Safe check: NO customer name, email or phone
      expect((tracking as unknown as Record<string, unknown>).customerName).toBeUndefined();
      expect((tracking as unknown as Record<string, unknown>).email).toBeUndefined();
      expect((tracking as unknown as Record<string, unknown>).mobile).toBeUndefined();
    });

    it('returns safe shared journey by token', async () => {
      const res = await publicGet('/shared-journey/tok_secure_123').expect(200);
      const journey = dataOf<SharedJourneyView>(res);
      expect(journey.token).toBe('tok_secure_123');
      expect(journey.status).toBe('ACTIVE');
      expect(journey.customerFirstName).toBe('Priya');
    });

    it('submits contact message and honors honeypot', async () => {
      // Valid submission
      const valid = await publicPost('/contact', {
        name: 'John Doe',
        mobile: '9876543210',
        pnr: 'ABRA-12345',
        message: 'Need help with boarding point change',
      }).expect(201);
      expect(dataOf<{ success: boolean }>(valid).success).toBe(true);

      // Honeypot trap: if website field is filled, silently succeed without failure
      const honeypot = await publicPost('/contact', {
        name: 'Spam Bot',
        mobile: '9876543210',
        message: 'Spam message',
        website: 'http://spam.example.com',
      }).expect(201);
      expect(dataOf<{ success: boolean }>(honeypot).success).toBe(true);

      // Validation failure: invalid mobile
      await publicPost('/contact', {
        name: 'Jane',
        mobile: '123',
        message: 'Hello world',
      }).expect(400);
    });

    it('submits partner enquiry and refuses duplicate email with exact message', async () => {
      const valid = await publicPost('/partner-enquiry', {
        companyName: 'Sunrise Travels',
        ownerName: 'Ravi Kumar',
        email: 'ravi.sunrise@example.com',
        mobile: '9876543210',
        city: 'Bengaluru',
        fleetSize: 15,
      }).expect(201);
      expect(dataOf<{ success: boolean }>(valid).success).toBe(true);

      // Refuses duplicate email with exact message
      const duplicate = await publicPost('/partner-enquiry', {
        companyName: 'Sunrise Express',
        ownerName: 'Ravi Kumar',
        email: 'ravi.sunrise@example.com',
        mobile: '9876543210',
        city: 'Bengaluru',
        fleetSize: 20,
      }).expect(409);
      expect(duplicate.body.message).toBe('This email is already registered with us');
    });
  });

  describe('admin guides management', () => {
    let createdGuideId: string;

    it('admin can create, read, update and delete a guide', async () => {
      const createdRes = await adminSend('post', '/guides', {
        slug: 'custom-weekend-coorg-guide',
        title: 'Weekend Guide to Coorg by Sleeper Bus',
        category: 'weekend-getaway',
        readingTimeMinutes: 7,
        content: '1. Introduction\nTravel to the Scotland of India comfortably.',
        summary: 'Guide for weekend trips to Coorg.',
      }).expect(201);

      const guide = dataOf<GuideView>(createdRes);
      expect(guide.slug).toBe('custom-weekend-coorg-guide');
      expect(guide.title).toBe('Weekend Guide to Coorg by Sleeper Bus');
      createdGuideId = guide.id;

      // Read single
      const getRes = await adminSend('get', `/guides/${createdGuideId}`).expect(200);
      expect(dataOf<GuideView>(getRes).slug).toBe('custom-weekend-coorg-guide');

      // Update
      const updateRes = await adminSend('put', `/guides/${createdGuideId}`, {
        title: 'Updated Weekend Guide to Coorg',
        readingTimeMinutes: 8,
      }).expect(200);
      expect(dataOf<GuideView>(updateRes).title).toBe('Updated Weekend Guide to Coorg');

      // Delete
      await adminSend('delete', `/guides/${createdGuideId}`).expect(200);

      // Deleted guide is gone from admin
      await adminSend('get', `/guides/${createdGuideId}`).expect(404);
    });
  });
});
