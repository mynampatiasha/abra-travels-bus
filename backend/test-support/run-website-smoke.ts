/**
 * Phase 10 live smoke: boots the real backend (test harness, throwaway database) on port 4610 with
 * a small set of real-shaped records, so the built public website can be run against it
 * (NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4610). Stays up until killed.
 *
 * MONGODB_URI=mongodb://localhost:27017/abra_website_smoke_test?directConnection=true \
 *   node --experimental-vm-modules -r ts-node/register test-support/run-website-smoke.ts
 */
import { Types } from 'mongoose';
import { createAuthTestApp } from '../src/modules/authentication/tests/auth-e2e.harness';
import { seedCity, seedOperator, seedTrip, travelDateIn } from '../src/modules/trips/tests/discovery-e2e.fixture';

async function main(): Promise<void> {
  const context = await createAuthTestApp({
    MONGODB_URI: process.env.MONGODB_URI ?? 'mongodb://localhost:27017/abra_website_smoke_test?directConnection=true',
    CORS_ALLOWED_ORIGINS: 'http://127.0.0.1:5611,http://localhost:5611,http://localhost:3005,http://127.0.0.1:3005',
  });
  const db = context.connection;
  const vij = await seedCity(context, 'Vijayawada', { slug: 'vijayawada', isPopular: true, sortOrder: 1 });
  const gnt = await seedCity(context, 'Guntur', { slug: 'guntur', isPopular: true, sortOrder: 2 });
  const operatorId = await seedOperator(context, 'Krishna Coaches Pvt', 'ACTIVE', 'Krishna Coaches');
  const routeId = new Types.ObjectId();
  await db.collection('routes').insertOne({ _id: routeId, operatorId, originCityId: vij, destinationCityId: gnt, status: 'ACTIVE', distanceKm: 36, estimatedDurationMinutes: 75 });
  await db.collection('buses').insertOne({ operatorId, registrationNumber: 'AP16SMOKE1', status: 'ACTIVE', amenities: ['WIFI', 'CHARGING'] });
  for (const [day, time, fare] of [[0, '22:30', 26_000], [1, '06:15', 24_000], [1, '18:00', 25_500]] as const) {
    const tripId = await seedTrip(context, { operatorId, originCityId: vij, destinationCityId: gnt, travelDate: travelDateIn(day), departure: time, durationMinutes: 75, farePaise: fare });
    await db.collection('trips').updateOne({ _id: tripId }, { $set: { routeId, route: 'Vijayawada to Guntur' } });
    if (day === 1 && time === '06:15') {
      await db.collection('bookings').insertOne({ pnr: 'ABRSMOKE1', tripId, operatorId, status: 'CONFIRMED', contact: { mobile: '9876543210', email: 'smoke@example.com' } });
    }
  }
  const actor = new Types.ObjectId();
  await db.collection('content_pages').insertOne({ key: 'terms', title: 'Terms and conditions', body: 'Smoke test terms.\n\n<script>alert(1)</script> stays plain text.', status: 'PUBLISHED', updatedBy: actor });
  await db.collection('content_faqs').insertOne({ question: 'How do I cancel a ticket?', answer: 'Open My trips in the app.', category: 'Bookings', order: 1, status: 'PUBLISHED', deletedAt: null });
  await db.collection('content_contact').insertOne({ phone: '040 1111 2222', email: 'help@example.com', address: '', hours: '9 am to 6 pm', updatedBy: actor });
  await db.collection('refund_slabs').insertMany([{ hoursBefore: 24, refundPct: 90 }, { hoursBefore: 4, refundPct: 50 }]);

  await context.app.listen(4610, '127.0.0.1');
  console.log('website smoke backend listening on http://127.0.0.1:4610');
}

void main();
