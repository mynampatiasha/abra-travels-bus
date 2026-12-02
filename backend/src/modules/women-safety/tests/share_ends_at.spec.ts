import { shareEndsAt } from '../trip_sharing_core.service';

describe('how long a family link works', () => {
  const now = new Date('2026-12-01T04:45:00Z');
  const hours = (n: number) => new Date(now.getTime() + n * 3_600_000);

  it('lasts four hours past the arrival, delay included', () => {
    expect(shareEndsAt({ arrivalAt: hours(2) }, now)).toEqual(hours(6));
    expect(shareEndsAt({ arrivalAt: hours(2), delayMinutes: 60 }, now)).toEqual(hours(7));
  });

  it('is never already over for a very late bus', () => {
    expect(shareEndsAt({ arrivalAt: hours(-9) }, now)).toEqual(hours(4));
  });

  it('lasts a day when the trip has no arrival time', () => {
    expect(shareEndsAt({}, now)).toEqual(hours(24));
  });
});
