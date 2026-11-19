import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClient } from '../lib/data/api/api-client';
import { FAKE, installFakeApi, type FakeApiCall } from './fake-api';

describe('ApiClient: real data only, nothing invented', () => {
  let calls: FakeApiCall[];
  afterEach(() => vi.unstubAllGlobals());

  describe('with data in the API', () => {
    beforeEach(() => {
      calls = installFakeApi();
    });

    it('returns the API data with the backend field shapes', async () => {
      const api = new ApiClient();
      expect(await api.cities()).toEqual(FAKE.CITIES);
      expect(await api.popularRoutes()).toEqual([FAKE.ROUTE]);
      expect((await api.offers())[0]?.code).toBe('WELCOME50');
      expect((await api.faqs())[0]?.question).toBe('How do I cancel?');
      expect((await api.contact()).phone).toBe('040 1111 2222');
      expect((await api.guides())[0]?.slug).toBe(FAKE.GUIDE.slug);
      expect(await api.guide('no-such-guide')).toBeNull();
      expect(await api.operators()).toEqual([{ name: 'Test Travels', slug: 'test-travels' }]);
    });

    it('search resolves city names to ids and calls /trips/search with them', async () => {
      const trips = await new ApiClient().searchTrips('Vijayawada', 'guntur', '2026-11-20');
      expect(trips).toHaveLength(1);
      const search = calls.find((c) => c.path.startsWith('/trips/search'));
      expect(search?.path).toContain(`from=${FAKE.CITIES[0]!.id}`);
      expect(search?.path).toContain(`to=${FAKE.CITIES[1]!.id}`);
      expect(await new ApiClient().searchTrips('Atlantis', 'Guntur', '2026-11-20')).toEqual([]);
    });

    it('route page: numbers from /popular-routes/:slug, stops and operators from real trips, factual FAQs', async () => {
      const page = await new ApiClient().routePage('vijayawada', 'guntur');
      expect(page).toMatchObject({ busesThisWeek: 4, lowestFarePaise: 23_100, operators: ['Test Travels'], operatorCount: 1 });
      expect(page?.boardingPoints.map((p) => p.name)).toEqual(['Benz Circle']);
      expect(page?.faqs.map((f) => f.answer).join(' ')).toContain('4 buses');
      expect(await new ApiClient().routePage('nowhere', 'else')).toBeNull();
    });

    it('track sends the PNR and the phone to POST /public/track', async () => {
      const found = await new ApiClient().trackBooking('PNR12345', '9876543210');
      expect(found).toMatchObject({ found: true, isLive: true, latitude: 16.5 });
      expect(calls.find((c) => c.path === '/public/track')?.body).toEqual({ pnr: 'PNR12345', phone: '9876543210' });
      const wrong = await new ApiClient().trackBooking('PNR12345', '9000000000');
      expect(wrong.found).toBe(false);
    });

    it('contact and partner forms post to /public/enquiries with their type; a refusal returns the server message', async () => {
      const api = new ApiClient();
      const sent = await api.sendContactMessage({ name: 'Ravi', mobile: '9876543210', message: 'Bus was late today' });
      expect(sent.success).toBe(true);
      const partner = await api.sendPartnerEnquiry({ companyName: 'Ravi Travels', ownerName: 'Ravi', email: 'r@example.com', mobile: '9876543210', city: 'Guntur', fleetSize: 3 });
      expect(partner.success).toBe(true);
      const posts = calls.filter((c) => c.path === '/public/enquiries').map((c) => c.body as Record<string, unknown>);
      expect(posts[0]).toMatchObject({ type: 'contact', name: 'Ravi' });
      expect(posts[1]).toMatchObject({ type: 'partner', name: 'Ravi', companyName: 'Ravi Travels' });
      const refused = await api.sendContactMessage({ name: 'Ravi', mobile: '12', message: 'Hello there' });
      expect(refused).toEqual({ success: false, message: 'Please enter a valid 10-digit mobile number.' });
    });
  });

  describe('with nothing published yet', () => {
    beforeEach(() => {
      installFakeApi({ empty: true });
    });

    it('returns empty lists and null, never sample data', async () => {
      const api = new ApiClient();
      expect(await api.cities()).toEqual([]);
      expect(await api.popularRoutes()).toEqual([]);
      expect(await api.offers()).toEqual([]);
      expect(await api.faqs()).toEqual([]);
      expect(await api.guides()).toEqual([]);
      expect(await api.operators()).toEqual([]);
      expect(await api.contentPage('terms')).toBeNull();
      expect(await api.operatorPage('test-travels')).toBeNull();
      expect(await api.routePage('vijayawada', 'guntur')).toBeNull();
      expect(await api.contact()).toMatchObject({ configured: false, phone: '', email: '' });
    });

    it('when the API cannot be reached, lists are empty and forms report the problem', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
      const api = new ApiClient();
      expect(await api.popularRoutes()).toEqual([]);
      const res = await api.sendContactMessage({ name: 'Ravi', mobile: '9876543210', message: 'Hello there' });
      expect(res.success).toBe(false);
      expect((await api.trackBooking('PNR12345', '9876543210')).found).toBe(false);
    });
  });
});
