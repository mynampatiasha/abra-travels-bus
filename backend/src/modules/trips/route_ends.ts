import { type Connection, type Types } from 'mongoose';

interface TripEnds {
  route?: string | null;
  originCityId?: Types.ObjectId | null;
  destinationCityId?: Types.ObjectId | null;
}

/** The names of the start and end cities of these trips, by city id. */
export async function cityNamesOf(
  connection: Connection,
  trips: readonly TripEnds[],
): Promise<Map<string, string>> {
  const ids = trips.flatMap((trip) => [trip.originCityId, trip.destinationCityId]).filter((id): id is Types.ObjectId => Boolean(id));
  if (ids.length === 0) return new Map();
  const cities = await connection
    .collection<{ _id: Types.ObjectId; name: string }>('cities')
    .find({ _id: { $in: ids } }, { projection: { name: 1 } })
    .toArray();
  return new Map(cities.map((city) => [city._id.toHexString(), city.name]));
}

/**
 * Where a trip starts and ends: its real cities. The route's name ("Bengaluru to Mysuru
 * Express") is only a fallback, for an old trip without cities.
 */
export function routeEnds(trip: TripEnds, names: ReadonlyMap<string, string>): { from: string; to: string } {
  const [nameFrom = '', nameTo = ''] = (trip.route ?? '').split(' to ').map((part) => part.trim());
  return {
    from: (trip.originCityId && names.get(trip.originCityId.toHexString())) || nameFrom,
    to: (trip.destinationCityId && names.get(trip.destinationCityId.toHexString())) || nameTo,
  };
}

/** {@link routeEnds} for one trip. */
export async function routeEndsOf(connection: Connection, trip: TripEnds): Promise<{ from: string; to: string }> {
  return routeEnds(trip, await cityNamesOf(connection, [trip]));
}
