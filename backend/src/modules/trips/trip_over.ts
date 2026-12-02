import { type Connection, type Types } from 'mongoose';

/*
 * When a passenger's journey is over. The departure time alone says nothing: a bus on the road
 * (or one running late) is still the passenger's current trip, so it stays under Upcoming with
 * tracking, and cannot be rated yet.
 */

const RUNNING = ['BOARDING', 'DEPARTED', 'IN_TRANSIT', 'DELAYED'];
/** A driver who never presses "End trip" must not leave the trip running for ever. */
export const FORGOTTEN_TRIP_AFTER_MS = 48 * 3_600_000;

export interface EndingTrip {
  status: string;
  departureAt?: Date | undefined;
  arrivalAt?: Date | undefined;
  delayMinutes?: number | undefined;
}

export function isTripOver(trip: EndingTrip, now: Date): boolean {
  if (trip.status === 'ARRIVED' || trip.status === 'CANCELLED') return true;
  const due = trip.arrivalAt ?? trip.departureAt;
  if (!due) return false;
  const expected = new Date(due).getTime() + (trip.delayMinutes ?? 0) * 60_000;
  const grace = RUNNING.includes(trip.status) ? FORGOTTEN_TRIP_AFTER_MS : 0;
  return expected + grace <= now.getTime();
}

/** Which of these trips are over. A trip that is no longer stored counts as over. */
export async function overTripIds(connection: Connection, ids: Types.ObjectId[], now: Date): Promise<Types.ObjectId[]> {
  if (ids.length === 0) return [];
  const trips = await connection
    .collection<EndingTrip & { _id: Types.ObjectId }>('trips')
    .find({ _id: { $in: ids } }, { projection: { status: 1, departureAt: 1, arrivalAt: 1, delayMinutes: 1 } })
    .toArray();
  return ids.filter((id) => {
    const trip = trips.find((t) => t._id.equals(id));
    return !trip || isTripOver(trip, now);
  });
}
