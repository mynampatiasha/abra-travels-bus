import { isTripOver } from '../trip_over';

describe('isTripOver', () => {
  const arrivalAt = new Date('2026-12-01T00:43:00Z');
  const later = (hours: number) => new Date(arrivalAt.getTime() + hours * 3_600_000);

  it('a bus on the road is not over, however late', () => {
    for (const status of ['BOARDING', 'DEPARTED', 'IN_TRANSIT', 'DELAYED']) {
      expect(isTripOver({ status, arrivalAt }, later(11))).toBe(false);
    }
  });

  it('a trip the driver never ended is over after two days', () => {
    expect(isTripOver({ status: 'IN_TRANSIT', arrivalAt }, later(49))).toBe(true);
  });

  it('arrived and cancelled trips are over at once', () => {
    expect(isTripOver({ status: 'ARRIVED', arrivalAt }, later(-10))).toBe(true);
    expect(isTripOver({ status: 'CANCELLED', arrivalAt }, later(-10))).toBe(true);
  });

  it('a trip that never moved is over once its arrival time, with the delay, has passed', () => {
    expect(isTripOver({ status: 'SCHEDULED', arrivalAt }, later(-1))).toBe(false);
    expect(isTripOver({ status: 'SCHEDULED', arrivalAt }, later(1))).toBe(true);
    expect(isTripOver({ status: 'SCHEDULED', arrivalAt, delayMinutes: 90 }, later(1))).toBe(false);
  });
});
