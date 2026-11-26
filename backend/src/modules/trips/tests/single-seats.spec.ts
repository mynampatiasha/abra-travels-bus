import { Types } from 'mongoose';
import { hasAvailableSingleSeat, type SeatCandidate } from '../services/single-seats';

const tripId = new Types.ObjectId();

const seat = (
  seatNumber: string,
  overrides: Partial<SeatCandidate> = {},
): SeatCandidate => ({
  _id: new Types.ObjectId(),
  tripId,
  seatNumber,
  deck: 'LOWER',
  seatType: 'SEATER',
  status: 'AVAILABLE',
  pricePaise: 50_000,
  ...overrides,
});

describe('hasAvailableSingleSeat', () => {
  it('returns false when inventory is empty', () => {
    expect(hasAvailableSingleSeat([], 'SLEEPER')).toBe(false);
  });

  it('returns false for a standard 2+2 seater layout where every seat has a partner', () => {
    const seats = ['1', '2', '3', '4', '5', '6', '7', '8'].map((n) =>
      seat(n, { seatType: 'SEATER' }),
    );
    expect(hasAvailableSingleSeat(seats, 'SEATER')).toBe(false);
  });

  it('returns true for a 2+1 sleeper layout when a solo berth is available', () => {
    // 6 sleeper seats on lower deck -> rows of 3: columns 0,1 paired; column 2 is solo ('3', '6')
    const seats = ['1', '2', '3', '4', '5', '6'].map((n) =>
      seat(n, {
        seatType: 'SLEEPER',
        status: n === '3' ? 'BOOKED' : 'AVAILABLE',
      }),
    );
    // Seat 6 is still available
    expect(hasAvailableSingleSeat(seats, 'SLEEPER')).toBe(true);
  });

  it('returns false for a 2+1 sleeper layout when all solo berths are booked/blocked', () => {
    const seats = ['1', '2', '3', '4', '5', '6'].map((n) =>
      seat(n, {
        seatType: 'SLEEPER',
        status: n === '3' || n === '6' ? 'BOOKED' : 'AVAILABLE',
      }),
    );
    expect(hasAvailableSingleSeat(seats, 'SLEEPER')).toBe(false);
  });

  it('treats an expired lock on a solo seat as available', () => {
    const now = new Date('2026-11-26T10:00:00Z');
    const seats = ['1', '2', '3'].map((n) =>
      seat(n, {
        seatType: 'SLEEPER',
        status: n === '3' ? 'LOCKED' : 'BOOKED',
        lock:
          n === '3'
            ? {
                lockId: 'l1',
                holderId: new Types.ObjectId(),
                expiresAt: new Date('2026-11-26T09:59:00Z'),
              }
            : null,
      }),
    );
    expect(hasAvailableSingleSeat(seats, 'SLEEPER', now)).toBe(true);
  });

  it('uses explicit row/column coordinates and isSingle flag when stored on seats', () => {
    const seats = [
      seat('A1', { row: 0, column: 0, status: 'AVAILABLE' }),
      seat('A2', { row: 0, column: 1, status: 'AVAILABLE' }),
      seat('A3', { row: 0, column: 2, isSingle: true, status: 'AVAILABLE' }),
    ];
    expect(hasAvailableSingleSeat(seats, 'MIXED')).toBe(true);
    seats[2]!.status = 'BOOKED';
    expect(hasAvailableSingleSeat(seats, 'MIXED')).toBe(false);
  });
});
