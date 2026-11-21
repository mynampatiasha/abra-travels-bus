import { Types } from 'mongoose';
import { currentAuthenticatedActor } from '../../../common/decorators/current-actor.decorator';
import { PlatformStaffGuard } from '../platform_staff.guard';
import { computeDriverSnapshot, parsePeriodDates } from '../driver_reports_snapshot';

const chain = (rows: unknown[]) => ({
  sort: () => ({ lean: () => ({ exec: () => Promise.resolve(rows) }) }),
  lean: () => ({ exec: () => Promise.resolve(rows) }),
});

jest.mock('../../../common/decorators/current-actor.decorator', () => ({ currentAuthenticatedActor: jest.fn() }));

describe('computeDriverSnapshot', () => {
  const tripA = new Types.ObjectId();
  const tripB = new Types.ObjectId();
  const operatorId = new Types.ObjectId();
  const driverId = new Types.ObjectId();

  const build = (opts: { odometer?: boolean } = {}) => {
    const trips = [
      { _id: tripA, status: 'ARRIVED', departureAt: new Date('2026-11-09T05:00:00Z'), durationMinutes: 480, delayMinutes: 0, route: 'A to B' },
      { _id: tripB, status: 'ARRIVED', departureAt: new Date('2026-11-09T15:00:00Z'), durationMinutes: 300, delayMinutes: 30, route: 'B to A' },
    ];
    const bookings = [
      { tripId: tripA, status: 'COMPLETED', passengers: [{ status: 'ACTIVE' }, { status: 'CANCELLED' }, { status: 'ACTIVE' }] },
      { tripId: tripB, status: 'COMPLETED', passengers: [{ status: 'ACTIVE' }] },
    ];
    const checks = opts.odometer
      ? [
          { tripId: tripA, kind: 'PRE', odometer: 1000, result: 'PASSED' },
          { tripId: tripA, kind: 'END', odometer: 1400, result: 'PASSED' },
        ]
      : [];
    const aggregate = jest.fn().mockReturnValue({ toArray: () => Promise.resolve([{ _id: tripA, n: 2 }]) });
    const countDocuments = jest.fn().mockResolvedValue(1);
    const tripsModel: any = {
      find: jest.fn().mockReturnValue(chain(trips)),
      db: { collection: jest.fn().mockImplementation((name: string) => (name === 'check_in_records' ? { aggregate } : { countDocuments })) },
    };
    const bookingsModel: any = { find: jest.fn().mockReturnValue(chain(bookings)) };
    const tripChecksModel: any = { find: jest.fn().mockReturnValue(chain(checks)) };
    return { tripsModel, bookingsModel, tripChecksModel, aggregate, countDocuments };
  };

  const run = (m: ReturnType<typeof build>) =>
    computeDriverSnapshot({
      operatorId, driverId, driverName: 'Ravi', isWeekly: false, period: '2026-11-09',
      tripsModel: m.tripsModel, bookingsModel: m.bookingsModel, tripChecksModel: m.tripChecksModel,
    });

  it('counts only live passengers, real no-shows and real SOS alerts', async () => {
    const m = build();
    const snap = await run(m);
    expect(snap.totals.pax).toBe(3);
    expect(snap.totals.bookings).toBe(2);
    expect(snap.totals.noshow).toBe(2);
    expect(snap.totals.sos).toBe(1);
    expect(snap.totals.delays).toBe(1);
    expect(snap.totals.delayMin).toBe(30);
    // only live bookings are read
    expect(m.bookingsModel.find.mock.calls[0][0].status).toEqual({ $in: ['CONFIRMED', 'PARTIALLY_CANCELLED', 'COMPLETED'] });
  });

  it('never invents a distance: no odometer means 0 km, with an odometer the difference', async () => {
    expect((await run(build())).totals.km).toBe(0);
    expect((await run(build({ odometer: true }))).totals.km).toBe(400);
  });

  it('works out the day or week of a period in UTC', () => {
    const day = parsePeriodDates('2026-11-09', false);
    expect(day.end.getTime() - day.start.getTime()).toBe(86_400_000);
    const week = parsePeriodDates('2026-11-09', true);
    expect(week.end.getTime() - week.start.getTime()).toBe(7 * 86_400_000);
  });
});

describe('PlatformStaffGuard', () => {
  it('lets Abra staff in and refuses operator staff', () => {
    const actor = currentAuthenticatedActor as jest.Mock;
    const guard = new PlatformStaffGuard();
    actor.mockReturnValueOnce({ userType: 'STAFF' });
    expect(guard.canActivate()).toBe(true);
    actor.mockReturnValueOnce({ userType: 'OPERATOR_STAFF' });
    expect(() => guard.canActivate()).toThrow('This is only for Abra staff.');
  });
});
