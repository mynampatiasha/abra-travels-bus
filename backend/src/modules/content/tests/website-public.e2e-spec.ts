/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return -- e2e reads untyped JSON answers */
import { Types } from 'mongoose';
import {
  type AuthTestContext,
  client,
  createAuthTestApp,
  dataOf,
} from '../../authentication/tests/auth-e2e.harness';

const API = '/api/v1';

/**
 * Phase 10, public website (master plan Appendix H). Every answer must come from real records:
 * with an empty database the endpoints answer empty lists or 404, never sample data.
 */
describe('Public website e2e (Appendix H)', () => {
  let context: AuthTestContext;

  const operatorId = new Types.ObjectId();
  const otherOperatorId = new Types.ObjectId();
  const vijayawada = new Types.ObjectId();
  const guntur = new Types.ObjectId();
  const routeA = new Types.ObjectId();
  const routeB = new Types.ObjectId();
  const tripSoon = new Types.ObjectId();
  const tripLater = new Types.ObjectId();
  const bookingId = new Types.ObjectId();

  const get = (path: string) => client(context).get(`${API}${path}`);
  const post = (path: string, body: object) => client(context).post(`${API}${path}`).send(body);
  const json = (res: { body: unknown }) => JSON.stringify(res.body);

  const trip = (
    id: Types.ObjectId,
    routeId: Types.ObjectId,
    hoursAhead: number,
    farePaise: number,
  ) => ({
    _id: id,
    operatorId,
    routeId,
    status: 'SCHEDULED',
    route: 'Vijayawada to Guntur',
    departureAt: new Date(Date.now() + hoursAhead * 3_600_000),
    startingFarePaise: farePaise,
    bus: {
      name: 'Coach',
      registrationNumber: 'AP 16 WB 0001',
      busTypeKey: 'AC_SEATER',
      busTypeName: 'AC Seater',
    },
  });

  beforeAll(async () => {
    context = await createAuthTestApp();
  }, 120_000);

  afterAll(async () => {
    await context.connection.dropDatabase();
    await context.close();
  }, 60_000);

  describe('with an empty database nothing is invented', () => {
    it('popular routes, FAQs, guides, operators are empty; pages, a route and an operator are 404', async () => {
      expect(dataOf<unknown[]>(await get('/popular-routes').expect(200))).toEqual([]);
      expect(dataOf<unknown[]>(await get('/content/faqs').expect(200))).toEqual([]);
      expect(dataOf<unknown[]>(await get('/content/guides').expect(200))).toEqual([]);
      expect(dataOf<unknown[]>(await get('/content/operators').expect(200))).toEqual([]);
      for (const key of ['terms', 'privacy', 'about', 'refund', 'grievance'])
        await get(`/content/pages/${key}`).expect(404);
      await get('/popular-routes/bengaluru-to-hyderabad').expect(404);
      await get('/content/operators/kaveri-express').expect(404);
      await get('/content/guides/bengaluru-to-tirupati-darshan-guide').expect(404);
      expect(
        dataOf<{ slabs: unknown[] }>(await get('/content/cancellation-policy').expect(200)).slabs,
      ).toEqual([]);
    });

    it('contact details are empty until admin saves them (no made-up phone, email or address)', async () => {
      const contact = dataOf<Record<string, unknown>>(await get('/content/contact').expect(200));
      expect(contact).toMatchObject({
        configured: false,
        phone: '',
        whatsapp: '',
        email: '',
        address: '',
        hours: '',
        emergency: '',
      });
    });

    it('the old fake endpoints are gone', async () => {
      await get('/content/track/ABRA-12345').expect(404);
      await get('/content/shared-journey/any-token').expect(404);
      await get('/content/popular-routes').expect(404);
      await post('/content/contact', {
        name: 'X',
        mobile: '9876543210',
        message: 'Hello there',
      }).expect(404);
      await post('/content/partner-enquiry', { companyName: 'X' }).expect(404);
    });

    it('nothing was written to popular_routes at start-up', async () => {
      expect(await context.connection.collection('popular_routes').countDocuments()).toBe(0);
    });
  });

  describe('with real records', () => {
    beforeAll(async () => {
      const db = context.connection;
      await db.collection('cities').insertMany([
        {
          _id: vijayawada,
          name: 'Vijayawada',
          slug: 'vijayawada',
          state: 'Andhra Pradesh',
          active: true,
        },
        { _id: guntur, name: 'Guntur', slug: 'guntur', state: 'Andhra Pradesh', active: true },
      ]);
      await db.collection('operators').insertMany([
        {
          _id: operatorId,
          displayName: 'Krishna Coaches',
          companyName: 'Krishna Coaches Pvt',
          status: 'ACTIVE',
        },
        { _id: otherOperatorId, displayName: 'Pending Lines', status: 'PENDING' },
      ]);
      await db.collection('buses').insertMany([
        {
          operatorId,
          registrationNumber: 'AP 16 WB 0001',
          status: 'ACTIVE',
          amenities: ['WIFI', 'CHARGING'],
        },
        {
          operatorId,
          registrationNumber: 'AP 16 WB 0002',
          status: 'ACTIVE',
          amenities: ['CHARGING', 'WATER'],
        },
        { operatorId, registrationNumber: 'AP 16 WB 0003', status: 'INACTIVE', amenities: ['TV'] },
      ]);
      await db.collection('routes').insertMany([
        {
          _id: routeA,
          operatorId,
          originCityId: vijayawada,
          destinationCityId: guntur,
          status: 'ACTIVE',
          distanceKm: 36,
          estimatedDurationMinutes: 75,
        },
        {
          _id: routeB,
          operatorId,
          originCityId: vijayawada,
          destinationCityId: guntur,
          status: 'ACTIVE',
          distanceKm: 40,
          estimatedDurationMinutes: 60,
        },
        {
          operatorId,
          originCityId: guntur,
          destinationCityId: vijayawada,
          status: 'INACTIVE',
          distanceKm: 36,
          estimatedDurationMinutes: 70,
        },
      ]);
      await db.collection('trips').insertMany([
        trip(tripSoon, routeA, 5, 25_000),
        trip(tripLater, routeB, 48, 21_000),
        { ...trip(new Types.ObjectId(), routeA, 24 * 9, 9_000) }, // beyond 7 days: not counted
        { ...trip(new Types.ObjectId(), routeA, 6, 8_000), status: 'CANCELLED' }, // not bookable: not counted
      ]);
      await db.collection('bookings').insertOne({
        _id: bookingId,
        pnr: 'ABRWEB01',
        tripId: tripSoon,
        operatorId,
        status: 'CONFIRMED',
        contact: { mobile: '+91 98765 43210', email: 'c@example.com' },
      });
      await db.collection('refund_slabs').insertMany([
        { hoursBefore: 4, refundPct: 50 },
        { hoursBefore: 24, refundPct: 90 },
        { hoursBefore: 0, refundPct: 0, deletedAt: new Date() },
      ]);
    });

    it('popular routes are counted from active routes and bookable trips of the next 7 days', async () => {
      const list = dataOf<any[]>(await get('/popular-routes').expect(200));
      expect(list).toEqual([
        {
          slug: 'vijayawada-to-guntur',
          name: 'Vijayawada to Guntur',
          origin: 'Vijayawada',
          destination: 'Guntur',
          originCityId: vijayawada.toHexString(),
          destinationCityId: guntur.toHexString(),
          distanceKm: 36,
          durationHours: 1,
          busesThisWeek: 2,
          minFarePaise: 21_000,
        },
      ]);
      const one = dataOf<any>(await get('/popular-routes/vijayawada-to-guntur').expect(200));
      expect(one.busesThisWeek).toBe(2);
      await get('/popular-routes/guntur-to-vijayawada').expect(404); // only an inactive route
    });

    it('admin curation picks and orders the list, and skips a pair with no active route', async () => {
      await context.connection.collection('popular_routes').insertMany([
        {
          slug: 'guntur-to-vijayawada',
          origin: 'Guntur',
          destination: 'Vijayawada',
          active: true,
          priority: 0,
        },
        {
          slug: 'vijayawada-to-guntur',
          origin: 'Vijayawada',
          destination: 'Guntur',
          active: true,
          priority: 1,
        },
      ]);
      const list = dataOf<any[]>(await get('/popular-routes').expect(200));
      expect(list.map((r) => r.slug)).toEqual(['vijayawada-to-guntur']);
      await context.connection.collection('popular_routes').deleteMany({});
    });

    it('operator list and page show only active operators with counted buses, routes and amenities', async () => {
      expect(dataOf<any[]>(await get('/content/operators').expect(200))).toEqual([
        { name: 'Krishna Coaches', slug: 'krishna-coaches' },
      ]);
      const page = dataOf<any>(await get('/content/operators/krishna-coaches').expect(200));
      expect(page).toEqual({
        id: operatorId.toHexString(),
        name: 'Krishna Coaches',
        slug: 'krishna-coaches',
        fleetSize: 2,
        routesServed: 2,
        amenities: ['CHARGING', 'WATER', 'WIFI'],
      });
      expect(json(await get('/content/operators/krishna-coaches'))).not.toMatch(/rating|review/);
      await get('/content/operators/pending-lines').expect(404);
    });

    it('the refund table is the live refund slabs, biggest first, deleted ones left out', async () => {
      const policy = dataOf<{ slabs: unknown[] }>(
        await get('/content/cancellation-policy').expect(200),
      );
      expect(policy.slabs).toEqual([
        { hoursBefore: 24, refundPct: 90 },
        { hoursBefore: 4, refundPct: 50 },
      ]);
    });

    describe('Track my bus: PNR and phone (H.5)', () => {
      it('the right PNR and phone show the trip, without names, seats, fares or the phone', async () => {
        const res = await post('/public/track', { pnr: 'abrweb01', phone: '9876543210' }).expect(
          200,
        );
        const view = dataOf<any>(res);
        expect(view).toMatchObject({
          found: true,
          pnr: 'ABRWEB01',
          route: { from: 'Vijayawada', to: 'Guntur' },
          operator: 'Krishna Coaches',
          busType: 'AC Seater',
          status: 'SCHEDULED',
          isLive: false,
        });
        expect(view.latitude).toBeUndefined(); // no GPS point yet: no position, nothing made up
        expect(json(res)).not.toMatch(
          /9876543210|c@example\.com|Paise|"seats?"|passengers|contact/i,
        );
      });

      it('a wrong phone gets exactly the same answer as an unknown PNR', async () => {
        const wrong = dataOf<any>(
          await post('/public/track', { pnr: 'ABRWEB01', phone: '9000000000' }).expect(200),
        );
        const unknown = dataOf<any>(
          await post('/public/track', { pnr: 'NOPE0001', phone: '9876543210' }).expect(200),
        );
        expect(wrong).toEqual(unknown);
        expect(wrong).toEqual({
          found: false,
          message: 'We could not find a trip for this PNR and phone number.',
        });
      });

      it('shows the last real GPS point once the driver app sent one', async () => {
        await context.connection.collection('live_tracking').insertOne({
          tripId: tripSoon,
          latitude: 16.51,
          longitude: 80.63,
          recordedAt: new Date(Date.now() - 60_000),
          etaMinutes: 40,
        });
        const view = dataOf<any>(
          await post('/public/track', { pnr: 'ABRWEB01', phone: '98765 43210' }).expect(200),
        );
        expect(view).toMatchObject({
          found: true,
          latitude: 16.51,
          longitude: 80.63,
          isLive: true,
          etaMinutes: 40,
        });
        expect(view.lastSeenSecondsAgo).toBeGreaterThanOrEqual(59);
      });

      it('bad input answers in plain words', async () => {
        const res = await post('/public/track', { pnr: 'ABRWEB01' }).expect(400);
        expect(json(res)).toContain('Enter the phone number used for the booking.');
        expect(
          json(await post('/public/track', { pnr: 'ABRWEB01', phone: '12' }).expect(400)),
        ).toContain('Enter the phone number used for the booking.');
      });
    });

    it('the shared journey page reads the real Phase 5 share (unknown token: ended)', async () => {
      const view = dataOf<any>(await get('/public/share/not-a-real-token').expect(200));
      expect(view.active).toBe(false);
    });
  });
});
