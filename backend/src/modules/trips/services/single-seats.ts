import { placeSeats } from '../../inventory/seat_locks_customer.service';

export interface SeatCandidate {
  _id: { toHexString(): string };
  tripId: { toHexString(): string };
  seatNumber: string;
  deck?: 'LOWER' | 'UPPER';
  seatType?: string;
  status: 'AVAILABLE' | 'BLOCKED' | 'LOCKED' | 'BOOKED';
  pricePaise: number;
  lock?: { lockId: string; holderId: unknown; expiresAt: Date } | null;
  /** Optional explicit layout coordinates when a custom seat layout set them. */
  row?: number;
  column?: number;
  isSingle?: boolean;
}

/**
 * Determines whether a trip currently has at least one bookable single seat (no neighbour on the
 * same side of the aisle in that row and deck, or explicitly flagged `isSingle`). Uses real seat
 * inventory rows and the same placement geometry as the seat map (`placeSeats`).
 */
export function hasAvailableSingleSeat(
  seats: readonly SeatCandidate[],
  berthType: string | undefined,
  now = new Date(),
): boolean {
  if (seats.length === 0) return false;

  const isFree = (seat: SeatCandidate): boolean =>
    seat.status === 'AVAILABLE' ||
    (seat.status === 'LOCKED' && (!seat.lock || seat.lock.expiresAt <= now));

  const sleeper = (berthType ?? '').toUpperCase().includes('SLEEPER');
  const aisleAfterColumn = 1;

  // Use stored row/column when every seat carries them; otherwise derive them via placeSeats().
  const hasExplicitCoords = seats.every(
    (s) => typeof s.row === 'number' && typeof s.column === 'number',
  );

  const placed = hasExplicitCoords
    ? seats.map((s) => ({
        id: s.seatNumber,
        deck: (s.deck === 'UPPER' ? 'UPPER' : 'LOWER') as 'LOWER' | 'UPPER',
        row: s.row as number,
        column: s.column as number,
        available: isFree(s),
        isSingle: s.isSingle === true,
      }))
    : (() => {
        const views = placeSeats(seats as never, berthType);
        const byNumber = new Map(seats.map((s) => [s.seatNumber, s]));
        return views.map((v) => {
          const raw = byNumber.get(v.id);
          return {
            id: v.id,
            deck: v.deck,
            row: v.row,
            column: v.column,
            available: raw ? isFree(raw) : v.status === 'AVAILABLE',
            isSingle: raw?.isSingle === true || (sleeper && v.column >= 2),
          };
        });
      })();

  // Group by (deck, row, side-of-aisle). A solo seat in a side group is a single seat.
  const sideCounts = new Map<string, number>();
  for (const seat of placed) {
    const side = seat.column <= aisleAfterColumn ? 'L' : 'R';
    const key = `${seat.deck}:${seat.row}:${side}`;
    sideCounts.set(key, (sideCounts.get(key) ?? 0) + 1);
  }

  return placed.some((seat) => {
    if (!seat.available) return false;
    if (seat.isSingle) return true;
    const side = seat.column <= aisleAfterColumn ? 'L' : 'R';
    const key = `${seat.deck}:${seat.row}:${side}`;
    return (sideCounts.get(key) ?? 0) === 1;
  });
}
