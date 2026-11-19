import { vi } from 'vitest';

/**
 * Test double for the public API (tests only). It answers like the real NestJS endpoints: the
 * `{ data }` envelope, 404 for unknown records, and the field shapes of the backend views. Tests
 * that want the "nothing published yet" case call installFakeApi({ empty: true }).
 */
export interface FakeApiOptions {
  empty?: boolean;
}

export interface FakeApiCall {
  method: string;
  path: string;
  body: unknown;
}

const CITIES = [
  { id: '64b000000000000000000001', name: 'Vijayawada', state: 'Andhra Pradesh', slug: 'vijayawada' },
  { id: '64b000000000000000000002', name: 'Guntur', state: 'Andhra Pradesh', slug: 'guntur' },
];

const ROUTE = {
  slug: 'vijayawada-to-guntur',
  name: 'Vijayawada to Guntur',
  origin: 'Vijayawada',
  destination: 'Guntur',
  distanceKm: 35,
  durationHours: 1,
  busesThisWeek: 4,
  minFarePaise: 23_100,
};

const TRIP = {
  id: '64c000000000000000000001',
  code: 'TRP-1001',
  operator: { id: '64d000000000000000000001', name: 'Test Travels' },
  bus: { name: 'Coach 1', typeKey: 'AC_SEATER', typeName: 'AC Seater', isAc: true, berthType: 'SEATER', amenities: [] },
  origin: { id: CITIES[0]!.id, name: 'Vijayawada' },
  destination: { id: CITIES[1]!.id, name: 'Guntur' },
  travelDate: '2026-11-20',
  timezone: 'Asia/Kolkata',
  departureAt: '2026-11-20T04:30:00.000Z',
  arrivalAt: '2026-11-20T05:30:00.000Z',
  durationMinutes: 60,
  fare: { startingPaise: 23_100, currency: 'INR' },
  seats: { total: 40, available: 30, isSoldOut: false },
  boardingPoints: [{ id: 'p1', name: 'Benz Circle', time: '10:00' }],
  droppingPoints: [{ id: 'p2', name: 'Guntur Bus Stand', time: '11:00' }],
};

const GUIDE = {
  id: '64e000000000000000000001',
  slug: 'first-trip-guide',
  title: 'Your first bus trip with Abra',
  subtitle: 'What to carry',
  category: 'travel-tips',
  readingTimeMinutes: 3,
  publishedAt: '2026-11-01T00:00:00.000Z',
  author: 'Abra team',
  summary: 'Short tips.',
  content: 'Carry a photo ID.',
  relatedRouteSlugs: ['vijayawada-to-guntur'],
};

export const FAKE = { CITIES, ROUTE, TRIP, GUIDE };

export function installFakeApi(options: FakeApiOptions = {}): FakeApiCall[] {
  const calls: FakeApiCall[] = [];
  const ok = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const missing = () => new Response(JSON.stringify({ error: { code: 'RESOURCE_NOT_FOUND', message: 'Not found' } }), { status: 404 });
  const bad = (message: string) =>
    new Response(JSON.stringify({ error: { code: 'VALIDATION_FAILED', message: 'Request validation failed', details: { issues: [{ message }] } } }), { status: 400 });

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api\/v1/, '');
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, path: path + url.search, body });
      const e = options.empty === true;

      if (method === 'POST' && path === '/public/enquiries') {
        if (!/^\d{10}$/.test(String(body?.mobile ?? '').replace(/\D/g, '').slice(-10))) return bad('Please enter a valid 10-digit mobile number.');
        return ok({ success: true, message: body?.type === 'partner' ? 'Thank you. Our team will contact you within 2 working days.' : 'Message sent. We usually reply within a few hours.' });
      }
      if (method === 'POST' && path === '/public/track') {
        if (body?.pnr === 'PNR12345' && body?.phone === '9876543210') {
          return ok({ found: true, pnr: 'PNR12345', route: { from: 'Vijayawada', to: 'Guntur' }, operator: 'Test Travels', busType: 'AC Seater', status: 'IN_TRANSIT', departureAt: TRIP.departureAt, latitude: 16.5, longitude: 80.6, lastSeenSecondsAgo: 30, isLive: true });
        }
        return ok({ found: false, message: 'We could not find a trip for this PNR and phone number.' });
      }
      if (path === '/cities') {
        const q = (url.searchParams.get('query') ?? '').toLowerCase();
        return ok(e ? [] : CITIES.filter((c) => !q || c.name.toLowerCase().startsWith(q)));
      }
      if (path === '/popular-routes') return ok(e ? [] : [ROUTE]);
      if (path === `/popular-routes/${ROUTE.slug}`) return e ? missing() : ok(ROUTE);
      if (path.startsWith('/popular-routes/')) return missing();
      if (path === '/trips/search') return ok(e ? [] : [TRIP]);
      if (path === '/content/operators') return ok(e ? [] : [{ name: 'Test Travels', slug: 'test-travels' }]);
      if (path === '/content/operators/test-travels') {
        return e ? missing() : ok({ id: TRIP.operator.id, name: 'Test Travels', slug: 'test-travels', fleetSize: 3, routesServed: 2, amenities: ['WIFI'] });
      }
      if (path.startsWith('/content/operators/')) return missing();
      if (path === '/offers') return ok(e ? [] : [{ code: 'WELCOME50', title: 'Rs 50 off', description: 'On your first trip', validTill: '2026-12-31', terms: ['One per customer'] }]);
      if (path === '/banners') return ok([]);
      if (path === '/content/faqs') {
        return ok(e ? [] : [{ id: 'f1', question: 'How do I cancel?', answer: 'Open My trips.', category: 'Bookings', order: 1, status: 'PUBLISHED', updatedAt: null }]);
      }
      if (path === '/content/contact') {
        return ok(e ? { configured: false, phone: '', whatsapp: '', email: '', address: '', hours: '', emergency: '', updatedAt: null } : { configured: true, phone: '040 1111 2222', whatsapp: '', email: 'help@example.com', address: '', hours: '9 to 6', emergency: '', updatedAt: null });
      }
      if (path.startsWith('/content/pages/')) {
        const key = path.split('/').pop();
        return e ? missing() : ok({ key, title: `Page ${key}`, body: 'First paragraph.\n\nSecond paragraph.', updatedAt: null });
      }
      if (path === '/content/guides') return ok(e ? [] : [GUIDE]);
      if (path === `/content/guides/${GUIDE.slug}`) return e ? missing() : ok(GUIDE);
      if (path.startsWith('/content/guides/')) return missing();
      if (path.startsWith('/public/share/')) {
        return ok(path.endsWith('/live-token') ? { active: true, route: { from: 'Vijayawada', to: 'Guntur' }, status: 'IN_TRANSIT', busRegistration: 'AP 16 AB 1234', latitude: 16.5, longitude: 80.6, isLive: true } : { active: false, message: 'This trip sharing link has expired or was revoked.' });
      }
      return missing();
    }),
  );
  return calls;
}
