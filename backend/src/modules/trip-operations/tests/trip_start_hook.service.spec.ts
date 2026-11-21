import { Types } from 'mongoose';
import { TripStartHookService } from '../trip_start_hook.service';

const lean = (value: unknown) => ({ lean: () => ({ exec: () => Promise.resolve(value) }) });
const item = (id: string, level: 'BLOCK' | 'WARN', extra: object = {}) => ({
  id, label: `Item ${id}`, type: 'yesno', bad: 'No', level, scope: 'ALL', active: true, ...extra,
});

describe('TripStartHookService', () => {
  const tripId = new Types.ObjectId().toHexString();
  let trips: any;
  let checks: any;
  let rules: any;
  let defaults: any;
  let service: TripStartHookService;

  const setup = (opts: { pre?: any[]; check?: any; trip?: any | null }) => {
    trips = { findById: () => lean(opts.trip === undefined ? { operatorId: new Types.ObjectId() } : opts.trip) };
    checks = { findOne: () => ({ sort: () => lean(opts.check ?? null) }) };
    rules = { findOne: () => lean(null) };
    defaults = { findOne: () => lean(opts.pre ? { pre: opts.pre } : null) };
    service = new TripStartHookService(trips, checks, rules, defaults);
  };

  it('allows when no tripId is given or the trip does not exist', async () => {
    setup({});
    expect((await service.canStartTrip('', 'd')).allowed).toBe(true);
    setup({ trip: null });
    expect((await service.canStartTrip(tripId, 'd')).allowed).toBe(true);
  });

  it('allows without a check when the operator has no blocking item', async () => {
    setup({ pre: [item('clean', 'WARN')] });
    expect((await service.canStartTrip(tripId, 'd')).allowed).toBe(true);
  });

  it('refuses with a plain reason when there are blocking items and no check was sent', async () => {
    setup({ pre: [item('tyres', 'BLOCK')] });
    const res = await service.canStartTrip(tripId, 'd');
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain('Before you start');
  });

  it('refuses when a blocking item failed and names it', async () => {
    setup({
      pre: [item('tyres', 'BLOCK')],
      check: { result: 'WARNINGS', items: [{ id: 'tyres', label: 'Tyres checked', level: 'BLOCK', state: 'FAIL' }] },
    });
    const res = await service.canStartTrip(tripId, 'd');
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain('Tyres checked');
  });

  it('refuses when an active blocking item is missing from the sent check (unanswered)', async () => {
    setup({
      pre: [item('tyres', 'BLOCK'), item('brakes', 'BLOCK')],
      check: { result: 'PASSED', items: [{ id: 'tyres', label: 'Tyres', level: 'BLOCK', state: 'PASS' }] },
    });
    const res = await service.canStartTrip(tripId, 'd');
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain('Item brakes');
  });

  it('allows when all blocking items passed, warnings do not block', async () => {
    setup({
      pre: [item('tyres', 'BLOCK'), item('clean', 'WARN')],
      check: {
        result: 'WARNINGS',
        items: [
          { id: 'tyres', label: 'Tyres', level: 'BLOCK', state: 'PASS' },
          { id: 'clean', label: 'Clean', level: 'WARN', state: 'FAIL' },
        ],
      },
    });
    expect((await service.canStartTrip(tripId, 'd')).allowed).toBe(true);
  });

  it('allows a failed blocking item that has an override with a reason', async () => {
    setup({
      pre: [item('tyres', 'BLOCK')],
      check: {
        result: 'OVERRIDDEN',
        items: [{ id: 'tyres', label: 'Tyres', level: 'BLOCK', state: 'FAIL' }],
        override: { reason: 'Topped up at the garage' },
      },
    });
    expect((await service.canStartTrip(tripId, 'd')).allowed).toBe(true);
  });

  it('does not accept OVERRIDDEN without a written reason', async () => {
    setup({
      pre: [item('tyres', 'BLOCK')],
      check: { result: 'OVERRIDDEN', items: [{ id: 'tyres', label: 'Tyres', level: 'BLOCK', state: 'FAIL' }], override: { reason: '  ' } },
    });
    expect((await service.canStartTrip(tripId, 'd')).allowed).toBe(false);
  });
});
