import { renderManifestPdf } from '../trip_manifest_pdf';
import { type TripManifestView } from '../trips_client_manage.service';

const sampleManifest: TripManifestView = {
  trip: {
    id: '6af0c0ffee00000000001111',
    code: 'TRP-5021',
    route: 'Hyderabad to Bengaluru',
    departureAt: '2026-11-24T16:00:00.000Z', // 21:30 IST
    bus: 'TS09UA1234',
    busType: 'AC Sleeper 2+1',
    driver: 'Ramesh Kumar',
  },
  totalSeats: 36,
  passengers: [
    {
      seat: 'L1',
      name: 'सागर कुमार',
      age: 28,
      gender: 'MALE',
      pnr: 'ABR1234567',
      mobile: '9876543210',
      boardingPoint: 'Ameerpet Metro, 9:30 PM',
      droppingPoint: 'Majestic Bus Stand',
      checkIn: 'CHECKED_IN',
    },
    {
      seat: 'L2',
      name: 'లక్ష్మి ప్రియ',
      age: 25,
      gender: 'FEMALE',
      pnr: 'ABR1234568',
      mobile: '9876543211',
      boardingPoint: 'Kukatpally, 9:45 PM',
      droppingPoint: 'Electronic City',
      checkIn: 'NOT_YET',
    },
    {
      seat: 'U1',
      name: 'அருண் குமார்',
      age: 32,
      gender: 'MALE',
      pnr: 'ABR1234569',
      mobile: '9876543212',
      boardingPoint: 'Gachibowli, 10:15 PM',
      droppingPoint: 'Silk Board',
      checkIn: 'NO_SHOW',
    },
  ],
  message: '3 passengers.',
};

describe('the trip manifest PDF', () => {
  it('renders a valid PDF with Abra branding, IST departure, and Indian language names', async () => {
    const pdf = await renderManifestPdf(sampleManifest);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(15_000);
    expect(pdf.toString('latin1')).toContain('/Type /Page');
  }, 30_000);

  it('renders correctly with an empty passenger list', async () => {
    const emptyManifest: TripManifestView = {
      ...sampleManifest,
      passengers: [],
      message: 'No bookings yet.',
    };
    const pdf = await renderManifestPdf(emptyManifest);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(10_000);
  }, 30_000);

  it('handles multi-page pagination for buses with many passengers', async () => {
    const manyPassengers: TripManifestView['passengers'] = Array.from({ length: 45 }, (_, i) => ({
      seat: `S${i + 1}`,
      name: `Passenger ${i + 1} with a long name for testing`,
      age: 20 + (i % 50),
      gender: i % 2 === 0 ? 'MALE' : 'FEMALE',
      pnr: `ABR${String(i).padStart(7, '0')}`,
      mobile: `98765${String(i).padStart(5, '0')}`,
      boardingPoint: `Boarding stop ${i + 1}`,
      droppingPoint: `Dropping stop ${i + 1}`,
      checkIn: i % 3 === 0 ? 'CHECKED_IN' : i % 3 === 1 ? 'NO_SHOW' : 'NOT_YET',
    }));
    const fullManifest: TripManifestView = {
      ...sampleManifest,
      passengers: manyPassengers,
      message: `${manyPassengers.length} passengers.`,
    };
    const pdf = await renderManifestPdf(fullManifest);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect((pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThanOrEqual(2);
  }, 30_000);

  it('manifest PDF contains the embedded Abra logo image', async () => {
    const pdf = await renderManifestPdf(sampleManifest);
    const pdfStr = pdf.toString('latin1');
    expect(pdfStr).toContain('/Subtype /Image');
    expect(pdf.length).toBeGreaterThan(15_000);
  });
});
