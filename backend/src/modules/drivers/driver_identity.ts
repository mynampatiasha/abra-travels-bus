import { type Connection, Types } from 'mongoose';

/**
 * A driver signs in as a user, while an operator assigns the crew record linked to that user
 * (`operator_crew.userId`). A trip's `driverId` / `conductorId` hold the crew record's id, and
 * older trips may hold the user's own id. These are all the ids that mean "this signed-in person".
 */
export async function crewIdsOfUser(
  connection: Connection,
  userId: string | Types.ObjectId,
): Promise<Types.ObjectId[]> {
  if (!Types.ObjectId.isValid(userId)) return [];
  const userOid = new Types.ObjectId(userId);
  const crew = await connection
    .collection<{ _id: Types.ObjectId }>('operator_crew')
    .find({ userId: userOid, isDeleted: { $ne: true } } as object, { projection: { _id: 1 } })
    .toArray();
  return [userOid, ...crew.map((person) => person._id)];
}

/** True when the trip's driver or conductor is one of `ids` (from {@link crewIdsOfUser}). */
export function isCrewOfTrip(
  trip: { driverId?: Types.ObjectId | null; conductorId?: Types.ObjectId | null },
  ids: readonly Types.ObjectId[],
): boolean {
  return ids.some(
    (id) => (trip.driverId ? trip.driverId.equals(id) : false) || (trip.conductorId ? trip.conductorId.equals(id) : false),
  );
}

/** Mongo filter for trips where one of `ids` drives or conducts. */
export function crewTripFilter(ids: readonly Types.ObjectId[]): Record<string, unknown> {
  return { $or: [{ driverId: { $in: ids } }, { conductorId: { $in: ids } }] };
}

/**
 * True when the signed-in user drives or conducts the trip, through their own id or the crew
 * record an operator assigned. The crew records are read only when the user id alone does not match.
 */
export async function isUserCrewOfTrip(
  connection: Connection,
  trip: { driverId?: Types.ObjectId | null; conductorId?: Types.ObjectId | null },
  userId: string | Types.ObjectId,
): Promise<boolean> {
  if (!Types.ObjectId.isValid(userId)) return false;
  if (isCrewOfTrip(trip, [new Types.ObjectId(userId)])) return true;
  if (!trip.driverId && !trip.conductorId) return false;
  return isCrewOfTrip(trip, await crewIdsOfUser(connection, userId));
}
